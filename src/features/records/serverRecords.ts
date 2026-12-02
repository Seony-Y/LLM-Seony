import { Capacitor } from '@capacitor/core'
import { env } from '../../shared/config/env'
import type { RemoteRecords, RemoteRow } from './sync'

const TIMEOUT = 15_000
const CHAT_TIMEOUT = 30_000
const PRECISE_TIMEOUT = 10_000

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** 웹은 앱을 내려준 서버를 그대로 쓰고, 폰 앱은 빌드할 때 정한 주소를 쓴다. */
export const serverConfigured = !Capacitor.isNativePlatform() || env.serverUrl !== ''

export class ServerError extends Error {
  readonly status: number

  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

async function call(
  accessKey: string,
  path: string,
  body?: unknown,
  timeout = TIMEOUT,
): Promise<Response> {
  const base = Capacitor.isNativePlatform() ? env.serverUrl : ''
  let response: Response
  try {
    response = await fetch(`${base}/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${accessKey}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    })
  } catch {
    throw new ServerError('서버에 연결하지 못했습니다. 연결되면 다시 보낼게요.')
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ServerError(detail?.error ?? '서버에서 처리하지 못했습니다.', response.status)
  }
  return response
}

async function readJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T
  } catch {
    throw new ServerError('서버 응답을 읽지 못했습니다. 서버 주소를 확인해 주세요.')
  }
}

export interface Account {
  id: string
  email: string
  /** 비밀번호로 로그인할 수 있는지. 구글로만 가입하면 false. */
  password: boolean
  /** 구글 계정이 이어져 있는지. */
  google: boolean
}

export interface Session extends Account {
  token: string
  /** 가입하거나 복구했을 때 새로 받은 복구 코드. 이때 한 번만 보여준다. */
  recovery?: string
}

export interface Credentials {
  email: string
  password: string
  /** 계정 이전의 비밀 키. 맞으면 그때까지의 기록을 이어받는다. */
  claim?: string
  /** 비밀번호를 잊었을 때 쓰는 복구 코드. */
  code?: string
}

export async function postAuth(path: 'login' | 'signup' | 'recover', credentials: Credentials): Promise<Session> {
  return readJson<Session>(await call('', `auth/${path}`, credentials))
}

/** 구글이 준 ID 토큰으로 로그인한다. 처음이면 가입한다. */
export async function postGoogle(credential: string): Promise<Session> {
  return readJson<Session>(await call('', 'auth/google', { credential }))
}

/** 로그인한 계정에 구글 계정을 잇는다. */
/** 세션을 훔친 사람이 잇지 못하게 비밀번호도 함께 확인한다. */
export async function postLinkGoogle(token: string, credential: string, password: string): Promise<Account> {
  return readJson<Account>(await call(token, 'auth/google/link', { credential, password }))
}

export async function postRecovery(token: string, password: string): Promise<string> {
  const { recovery } = await readJson<{ recovery: string }>(await call(token, 'auth/recovery', { password }))
  return recovery
}

export async function fetchAccount(token: string): Promise<Account> {
  const account = await readJson<Partial<Account> | null>(await call(token, 'server'))
  if (!account?.id) throw new ServerError('서버 DB가 준비되지 않았습니다.')
  return account as Account
}

export async function postAccount(
  token: string,
  path: 'logout' | 'password' | 'delete',
  body: object = {},
): Promise<void> {
  await call(token, `auth/${path}`, body)
}

export function serverRecords(accessKey: string): RemoteRecords {
  return {
    async push(rows) {
      const response = await call(accessKey, 'records', rows)
      // 예전 서버는 내용 없이 204로 답한다.
      if (response.status === 204) return
      return (await readJson<{ rejected?: RemoteRow[] }>(response)).rejected ?? []
    },
    async pull(afterSeq) {
      return readJson<RemoteRow[]>(await call(accessKey, `records?after=${afterSeq}`))
    },
  }
}

export interface Travel {
  /** 카카오에서 찾은 장소 이름. */
  place: string
  minutes: number
}

export interface Coords {
  latitude: number
  longitude: number
}

/** 장소 검색 후보. */
export interface PlaceOption extends Coords {
  name: string
  address: string
  /** 카카오맵의 가게 페이지. 예전 서버는 주지 않는다. */
  url?: string
}

/** at은 검색에서 고른 장소의 좌표. 없으면 서버가 이름으로 찾는다. */
export async function postTravel(accessKey: string, from: Coords, to: string, at?: Coords): Promise<Travel> {
  return readJson<Travel>(await call(accessKey, 'travel', { from, to, at }))
}

/** near가 있으면 가까운 곳부터. */
/** around면 near 둘레 3km 안에서 가까운 순으로 찾는다. */
export async function searchPlaces(
  accessKey: string,
  query: string,
  near?: Coords,
  around = false,
): Promise<PlaceOption[]> {
  return readJson<PlaceOption[]>(await call(accessKey, 'places', { query, near, around }))
}

/** precise는 매번 같은 답이 필요할 때. */
export async function postChat(
  accessKey: string,
  messages: ChatMessage[],
  precise = false,
): Promise<string> {
  const path = precise ? 'chat?precise=1' : 'chat'
  const { text } = await readJson<{ text: string }>(await call(accessKey, path, messages, precise ? PRECISE_TIMEOUT : CHAT_TIMEOUT))
  return text
}
