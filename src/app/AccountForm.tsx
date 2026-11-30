import { useState, type ReactNode } from 'react'
import type { Sync } from '../features/records/useSync'

const MIN_PASSWORD = 8

interface AccountFormProps {
  sync: Sync
  className?: string
  /** 입력칸 위에 둔다. */
  children?: ReactNode
  /** 버튼 줄 끝에 붙는다. */
  extra?: ReactNode
  onSignedIn?: () => void
}

/** 이메일과 비밀번호로 로그인하거나 가입한다. */
export function AccountForm({ sync, className, children, extra, onSignedIn }: AccountFormProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const signup = mode === 'signup'

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    if (signup && password.length < MIN_PASSWORD) return setMessage(`비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요.`)
    if (signup && password !== form.get('confirm')) return setMessage('비밀번호 확인이 다릅니다.')
    setBusy(true)
    setMessage('')
    try {
      await sync.signIn(mode, email, password)
      onSignedIn?.()
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : '처리하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className={className} onSubmit={submit}>
      {children}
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
      <input
        name="password"
        type="password"
        autoComplete={signup ? 'new-password' : 'current-password'}
        placeholder={signup ? `비밀번호, ${MIN_PASSWORD}자 이상` : '비밀번호'}
        aria-label="비밀번호"
        required
      />
      {signup && (
        <input name="confirm" type="password" autoComplete="new-password" placeholder="비밀번호 확인" aria-label="비밀번호 확인" required />
      )}
      {message && <p role="alert">{message}</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>
          {signup ? '가입하기' : '로그인'}
        </button>
        <button
          type="button"
          onClick={() => {
            setMessage('')
            setMode(signup ? 'login' : 'signup')
          }}
          disabled={busy}
        >
          {signup ? '계정이 있어요' : '처음이에요'}
        </button>
        {extra}
      </div>
    </form>
  )
}
