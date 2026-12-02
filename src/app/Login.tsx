import { googleConfigured } from '../features/records/google'
import type { Sync } from '../features/records/useSync'
import { AccountForm, RecoveryCode } from './AccountForm'
import { GoogleButton } from './GoogleButton'
import { GUIDE_PATH } from './GuidePage'

/** 앱을 열면 가장 먼저 보이는 화면. 로그인해야 나머지 기능을 쓴다. */
export function Login({ sync }: { sync: Sync }) {
  return (
    <main className="welcome">
      <div className="onboarding">
        <div>
          {sync.connected ? (
            <section>
              <h2>가입했어요!</h2>
              <RecoveryCode sync={sync} />
            </section>
          ) : (
            <AccountForm sync={sync}>
              <h2>로그인해 주세요</h2>
              <p>기록은 계정마다 서버에 보관돼 다른 기기에서도 이어 써요. 처음이면 가입부터 해요.</p>
              {sync.error && <p role="alert">{sync.error}</p>}
              {sync.expired && sync.expired.unsent > 0 && (
                <p role="alert">
                  {sync.expired.email} 계정에서 아직 서버에 보내지 못한 기록이 {sync.expired.unsent}개 있어요. 같은 계정으로
                  다시 로그인하면 이어서 보내요. 다른 계정으로 로그인하면 이 기기에서 지워져요.
                </p>
              )}
              {googleConfigured && (
                <>
                  <GoogleButton onCredential={sync.signInWithGoogle} />
                  <p className="divider">또는 이메일로</p>
                </>
              )}
            </AccountForm>
          )}
        </div>
      </div>
      <a className="guide-link" href={GUIDE_PATH}>
        어떻게 쓰는지 궁금해요
      </a>
    </main>
  )
}
