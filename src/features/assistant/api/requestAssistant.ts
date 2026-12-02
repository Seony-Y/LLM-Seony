import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export interface LocalAiStatus {
  available: boolean
  /** 내려받은 모델이라 지워서 공간을 비울 수 있는지. */
  removable: boolean
  downloading: boolean
  /** 받은 바이트. 멈췄으면 이어 받을 수 있는 만큼. */
  received: number
  total: number
  /** 폰에 있는 모델 파일 크기. 없으면 0. 크기를 알려주지 않는 예전 앱에는 없다. */
  size?: number
  /** 모바일 데이터처럼 요금이 붙는 연결인지. */
  metered: boolean
}

interface LocalLlmPlugin {
  available(): Promise<{ available: boolean }>
  status(): Promise<LocalAiStatus>
  download(): Promise<void>
  cancelDownload(): Promise<void>
  deleteModel(): Promise<void>
  chat(options: { prompt: string }): Promise<{ text: string }>
  addListener(
    event: 'downloadProgress',
    listener: (progress: { received: number; total: number }) => void,
  ): Promise<PluginListenerHandle>
}

const localLlm = registerPlugin<LocalLlmPlugin>('LocalLlm')

/** 내려받을 수 없는 예전 앱이나 웹에서는 null. */
export async function localAiStatus(): Promise<LocalAiStatus | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    return await localLlm.status()
  } catch {
    return null
  }
}

/** 받는 동안 onProgress를 부른다. 멈추면 code가 'CANCELED'인 오류로 끝난다. */
export async function downloadLocalAi(onProgress: (received: number) => void): Promise<void> {
  const handle = await localLlm.addListener('downloadProgress', ({ received }) => onProgress(received))
  try {
    await localLlm.download()
  } finally {
    await handle.remove()
  }
}

export function cancelLocalAiDownload(): Promise<void> {
  return localLlm.cancelDownload()
}

export function deleteLocalAi(): Promise<void> {
  return localLlm.deleteModel()
}

/** 모델을 뺀 앱이나 물어볼 수 없는 예전 앱에서는 쓸 수 없는 것으로 본다. */
export async function localAiAvailable(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  try {
    return (await localLlm.available()).available
  } catch {
    return false
  }
}

interface Persona {
  assistantName: string
  userName: string
}

export async function requestAssistant(question: string, { assistantName, userName }: Persona) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('AI 대화는 아직 폰 앱에서만 할 수 있어요.')
  }
  const today = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full' }).format(new Date())
  const prompt = [
    `너는 ${userName}의 개인 비서 ${assistantName}이다. 오늘은 ${today}이다.`,
    '아래 질문 하나에만 한국어 존댓말로 두 문장 안에 답한다.',
    '앞의 대화는 무시한다. 모르면 모른다고 한다. 예약이나 검색처럼 할 수 없는 일은 못 한다고 한다.',
    `질문: ${question}`,
    // Qwen3가 생각 과정으로 토큰을 다 쓰지 않게 한다.
    '/no_think',
  ].join('\n')
  const response = await localLlm.chat({ prompt })
  const answer = response.text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').trim()
  if (!answer) throw new Error('대답을 만들지 못했어요. 다시 물어봐 주세요.')
  return answer
}
