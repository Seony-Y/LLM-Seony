import { useCallback, useEffect, useRef, useState } from 'react'
import { database } from './db'
import {
  fetchAccount,
  postAccount,
  postAuth,
  postGoogle,
  postLinkGoogle,
  postRecovery,
  ServerError,
  serverRecords,
  type Account,
  type Credentials,
  type Session,
} from './serverRecords'
import { countUnsent, forgetAccount, linkAccount, syncRecords } from './sync'

const DEBOUNCE = 1500
const INTERVAL = 60_000

export function useSync(pending: number) {
  // 로그인한 세션의 토큰. 서버 요청마다 쓴다.
  const [accessKey, setAccessKey] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [lastSyncedAt, setLastSyncedAt] = useState('')
  // 새로 받은 복구 코드. 저장하지 않고 사용자가 적어둘 때까지만 보여준다.
  const [recoveryCode, setRecoveryCode] = useState('')
  // 저장된 세션을 읽었는지. 그전에는 로그인했는지 모른다.
  const [ready, setReady] = useState(false)
  // 이 계정의 로그인 방법. 서버에서 받기 전에는 모른다.
  const [methods, setMethods] = useState<Pick<Account, 'password' | 'google'> | null>(null)
  // 세션이 끝난 계정과 그 계정이 아직 보내지 못한 기록 수. 다른 계정으로 로그인하면 그 기록은 지워진다.
  const [expired, setExpired] = useState<{ email: string; unsent: number } | null>(null)
  const running = useRef(false)
  // 계정 이전에 쓰던 비밀 키. 가입할 때 보내 그때까지의 기록을 이어받는다.
  const legacyKey = useRef('')

  useEffect(() => {
    void database
      .then(async (db) => {
        setLastSyncedAt(String((await db.get('meta', 'lastSyncedAt')) ?? ''))
        const key = String((await db.get('meta', 'accessKey')) ?? '')
        const saved = String((await db.get('meta', 'email')) ?? '')
        if (!saved) {
          legacyKey.current = key
          const ended = String((await db.get('meta', 'expiredEmail')) ?? '')
          if (ended) setExpired({ email: ended, unsent: await countUnsent() })
          return
        }
        setAccessKey(key)
        setEmail(saved)
      })
      .catch(console.error)
      .finally(() => setReady(true))
  }, [])

  /** 세션이 끝났을 때. 기록은 남겨 같은 계정으로 다시 로그인하면 이어 쓴다. */
  const expire = useCallback(async () => {
    const db = await database
    const ended = String((await db.get('meta', 'email')) ?? '')
    await db.delete('meta', 'accessKey')
    await db.delete('meta', 'email')
    // 로그아웃한 뒤 늦게 끝난 요청이 401을 받은 것이면 남길 계정이 없다.
    if (!ended) return
    await db.put('meta', ended, 'expiredEmail')
    setExpired({ email: ended, unsent: await countUnsent() })
    setAccessKey('')
    setEmail('')
  }, [])

  const sync = useCallback(async () => {
    if (!accessKey || running.current) return
    running.current = true
    try {
      const account = await fetchAccount(accessKey)
      setMethods({ password: account.password, google: account.google })
      await syncRecords(serverRecords(accessKey), account.id)
      // 기록을 다 쓴 시각이라, 이보다 뒤에 읽은 기록에는 받은 것이 모두 들어 있다.
      setLastSyncedAt(String((await (await database).get('meta', 'lastSyncedAt')) ?? ''))
      setError('')
    } catch (cause) {
      if (cause instanceof ServerError && cause.status === 401) await expire()
      else if (!(cause instanceof ServerError)) console.error(cause)
      setError(cause instanceof Error ? cause.message : '동기화하지 못했습니다.')
    } finally {
      running.current = false
    }
  }, [accessKey, expire])

  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(sync, DEBOUNCE)
    return () => clearTimeout(timer)
  }, [pending, sync])

  useEffect(() => {
    const first = setTimeout(sync)
    const onVisible = () => document.visibilityState === 'visible' && void sync()
    const timer = setInterval(onVisible, INTERVAL)
    addEventListener('online', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      removeEventListener('online', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [sync])

  function signIn(mode: 'login' | 'signup' | 'recover', credentials: Credentials) {
    return start(postAuth(mode, { ...credentials, claim: legacyKey.current || undefined }))
  }

  function signInWithGoogle(credential: string) {
    return start(postGoogle(credential))
  }

  async function start(request: Promise<Session>) {
    const session = await request
    await linkAccount(session.id)
    const db = await database
    await db.put('meta', session.token, 'accessKey')
    await db.put('meta', session.email, 'email')
    await db.delete('meta', 'expiredEmail')
    setExpired(null)
    // 다른 계정이면 linkAccount가 지웠으므로 다시 받기 전까지 비어 있다.
    setLastSyncedAt(String((await db.get('meta', 'lastSyncedAt')) ?? ''))
    legacyKey.current = ''
    setError('')
    setRecoveryCode(session.recovery ?? '')
    setMethods({ password: session.password, google: session.google })
    setEmail(session.email)
    setAccessKey(session.token)
    return session
  }

  async function linkGoogle(credential: string, password: string) {
    const account = await postLinkGoogle(accessKey, credential, password)
    setMethods({ password: account.password, google: account.google })
  }

  async function renewRecovery(password: string) {
    setRecoveryCode(await postRecovery(accessKey, password))
  }

  /** 기기에서 이 계정의 기록을 지운다. 올리지 못한 기록이 있는지는 부르는 쪽에서 확인한다. */
  async function signOut() {
    await postAccount(accessKey, 'logout').catch(console.error)
    await forget()
  }

  async function changePassword(current: string, next: string) {
    await postAccount(accessKey, 'password', { password: current, next })
  }

  /** 비밀번호로, 구글로만 가입했으면 구글 ID 토큰으로 본인인지 확인한다. */
  async function deleteAccount(confirm: { password: string } | { credential: string }) {
    await postAccount(accessKey, 'delete', confirm)
    await forget()
  }

  async function forget() {
    await forgetAccount()
    setRecoveryCode('')
    setMethods(null)
    setError('')
    setEmail('')
    setAccessKey('')
  }

  return {
    ready,
    connected: accessKey !== '',
    accessKey,
    email,
    error,
    lastSyncedAt,
    recoveryCode,
    dismissRecovery: () => setRecoveryCode(''),
    renewRecovery,
    methods,
    expired,
    sync,
    signIn,
    signInWithGoogle,
    linkGoogle,
    signOut,
    changePassword,
    deleteAccount,
  }
}

export type Sync = ReturnType<typeof useSync>
