import { Capacitor, registerPlugin } from '@capacitor/core'
import { env } from '../../shared/config/env'

/** 폰 앱은 기기에 로그인된 구글 계정을 고르는 창으로 받는다. 웹뷰에서는 구글 버튼이 열리지 않는다. */
const googleSignIn = registerPlugin<{ signIn(options: { clientId: string }): Promise<{ credential: string }> }>(
  'GoogleSignIn',
)

// 플러그인이 없는 예전 폰 앱에서는 버튼을 숨긴다.
export const googleConfigured =
  env.googleClientId !== '' && (!Capacitor.isNativePlatform() || Capacitor.isPluginAvailable('GoogleSignIn'))

/** 사용자가 창을 닫았을 때. 따로 알리지 않는다. */
export class GoogleCanceled extends Error {}

export async function nativeGoogleCredential(): Promise<string> {
  try {
    return (await googleSignIn.signIn({ clientId: env.googleClientId })).credential
  } catch (cause) {
    if ((cause as { code?: string }).code === 'CANCELED') throw new GoogleCanceled()
    throw new Error(cause instanceof Error && cause.message ? cause.message : '구글 로그인을 하지 못했어요.')
  }
}

interface GoogleIdentity {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void
  renderButton(element: HTMLElement, options: object): void
}

let script: Promise<GoogleIdentity> | null = null

function loadIdentity(): Promise<GoogleIdentity> {
  script ??= new Promise((resolve, reject) => {
    const element = document.createElement('script')
    element.src = 'https://accounts.google.com/gsi/client'
    element.async = true
    element.onload = () => resolve((window as unknown as { google: { accounts: { id: GoogleIdentity } } }).google.accounts.id)
    element.onerror = () => {
      script = null
      reject(new Error('구글 로그인을 불러오지 못했어요.'))
    }
    document.head.append(element)
  })
  return script
}

/** 웹은 구글이 그리는 버튼을 쓴다. 누르면 onCredential에 ID 토큰이 온다. */
export async function renderGoogleButton(element: HTMLElement, onCredential: (credential: string) => void) {
  const identity = await loadIdentity()
  identity.initialize({ client_id: env.googleClientId, callback: ({ credential }) => onCredential(credential) })
  identity.renderButton(element, {
    theme: 'outline',
    size: 'large',
    shape: 'pill',
    text: 'continue_with',
    locale: 'ko',
    width: Math.min(element.clientWidth || 320, 400),
  })
}

export const nativeGoogle = Capacitor.isNativePlatform()
