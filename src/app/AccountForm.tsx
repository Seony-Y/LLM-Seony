import { useState, type ReactNode } from 'react'
import type { Session } from '../features/records/serverRecords'
import type { Sync } from '../features/records/useSync'

const MIN_PASSWORD = 8

type Mode = 'login' | 'signup' | 'recover'

interface AccountFormProps {
  sync: Sync
  className?: string
  /** 입력칸 위에 둔다. */
  children?: ReactNode
  /** 버튼 줄 끝에 붙는다. */
  extra?: ReactNode
  onSignedIn?: (session: Session) => void
}

/** 이메일과 비밀번호로 로그인하거나 가입한다. 비밀번호를 잊었으면 복구 코드로 새로 정한다. */
export function AccountForm({ sync, className, children, extra, onSignedIn }: AccountFormProps) {
  const [mode, setMode] = useState<Mode>('login')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const fresh = mode !== 'login'

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    if (fresh && password.length < MIN_PASSWORD) return setMessage(`비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요.`)
    if (fresh && password !== form.get('confirm')) return setMessage('비밀번호 확인이 다릅니다.')
    setBusy(true)
    setMessage('')
    try {
      onSignedIn?.(await sync.signIn(mode, { email, password, code: String(form.get('code') ?? '') || undefined }))
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : '처리하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  function switchTo(next: Mode) {
    setMessage('')
    setMode(next)
  }

  return (
    <form className={className} onSubmit={submit}>
      {children}
      {mode === 'recover' && <p>가입할 때 받은 복구 코드로 새 비밀번호를 정해요. 코드도 없으면 관리자에게 물어보세요.</p>}
      <input
        name="email"
        type="email"
        autoCapitalize="off"
        autoComplete="email"
        autoCorrect="off"
        spellCheck={false}
        placeholder="이메일"
        aria-label="이메일"
        required
      />
      {mode === 'recover' && (
        <input
          name="code"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="복구 코드, XXXX-XXXX-XXXX-XXXX"
          aria-label="복구 코드"
          required
        />
      )}
      <input
        name="password"
        type="password"
        autoComplete={fresh ? 'new-password' : 'current-password'}
        placeholder={fresh ? `${mode === 'recover' ? '새 ' : ''}비밀번호, ${MIN_PASSWORD}자 이상` : '비밀번호'}
        aria-label={mode === 'recover' ? '새 비밀번호' : '비밀번호'}
        required
      />
      {fresh && (
        <input name="confirm" type="password" autoComplete="new-password" placeholder="비밀번호 확인" aria-label="비밀번호 확인" required />
      )}
      {message && <p role="alert">{message}</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>
          {{ login: '로그인', signup: '가입하기', recover: '새 비밀번호로 로그인' }[mode]}
        </button>
        <button type="button" onClick={() => switchTo(mode === 'login' ? 'signup' : 'login')} disabled={busy}>
          {mode === 'login' ? '처음이에요' : '로그인으로'}
        </button>
        {mode === 'login' && (
          <button type="button" onClick={() => switchTo('recover')} disabled={busy}>
            비밀번호를 잊었어요
          </button>
        )}
        {extra}
      </div>
    </form>
  )
}

/** 새로 받은 복구 코드를 적어두게 한다. 닫으면 다시 볼 수 없다. */
export function RecoveryCode({ sync }: { sync: Sync }) {
  const [copied, setCopied] = useState(false)
  if (!sync.recoveryCode) return null
  return (
    <div className="recovery">
      <p>
        비밀번호를 잊었을 때 쓸 복구 코드예요. 지금만 보여드리니 메모나 사진으로 꼭 남겨 두세요.
        <strong>{sync.recoveryCode}</strong>
      </p>
      <div className="actions">
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard
              .writeText(sync.recoveryCode)
              .then(() => setCopied(true))
              .catch(console.error)
          }
        >
          {copied ? '복사했어요' : '복사'}
        </button>
        <button className="primary" type="button" onClick={sync.dismissRecovery}>
          적어뒀어요
        </button>
      </div>
    </div>
  )
}
