function optional(value: string | undefined) {
  return value?.trim() ?? ''
}

export const env = {
  serverUrl: optional(import.meta.env.VITE_SERVER_URL).replace(/\/+$/, ''),
  /** 구글 로그인의 웹 클라이언트 ID. 비어 있으면 구글 로그인 버튼을 보이지 않는다. */
  googleClientId: optional(import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID),
} as const
