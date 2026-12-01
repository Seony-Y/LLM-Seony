import { useEffect, useRef, useState } from 'react'
import { GoogleCanceled, nativeGoogle, nativeGoogleCredential, renderGoogleButton } from '../features/records/google'

interface GoogleButtonProps {
  /** 폰 앱의 버튼 글자. 웹은 구글이 정한 글자를 쓴다. */
  label?: string
  /** 구글이 준 ID 토큰으로 할 일. 실패하면 그 메시지를 보여준다. */
  onCredential: (credential: string) => Promise<unknown>
}

export function GoogleButton({ label = '구글로 계속하기', onCredential }: GoogleButtonProps) {
  const slot = useRef<HTMLDivElement>(null)
  const latest = useRef(onCredential)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    latest.current = onCredential
  }, [onCredential])

  async function run(credential: () => Promise<string>) {
    setBusy(true)
    setMessage('')
    try {
      await latest.current(await credential())
    } catch (cause) {
      if (!(cause instanceof GoogleCanceled)) setMessage(cause instanceof Error ? cause.message : '처리하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    const element = slot.current
    if (nativeGoogle || !element) return
    renderGoogleButton(element, (credential) => void run(async () => credential)).catch((cause: Error) =>
      setMessage(cause.message),
    )
  }, [])

  return (
    <div className="google">
      {nativeGoogle ? (
        <button type="button" disabled={busy} onClick={() => void run(nativeGoogleCredential)}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
            <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.8-6C1 16.5 0 20.1 0 24s1 7.5 2.6 10.7l7.8-6z" />
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" />
          </svg>
          {label}
        </button>
      ) : (
        <div ref={slot} />
      )}
      {message && <p role="alert">{message}</p>}
    </div>
  )
}
