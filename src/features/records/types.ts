/** 주고받은 말 한 번. */
export interface Turn {
  id: string
  at: string
  question: string
  reply: string
}

/** on은 매월 반복하는 날. */
export interface Repeat {
  every: 'day' | 'weekday' | 'week' | 'month'
  on?: number
}

export interface RecordData {
  /** skip은 반복에서 건너뛸 날. place는 출발 알림에 쓰는 장소 이름, placeAt은 검색에서 고른 그곳의 좌표. */
  event: {
    title: string
    note: string
    place?: string
    placeAt?: { latitude: number; longitude: number }
    startsAt: string
    remind: boolean
    repeat?: Repeat
    skip?: string[]
  }
  /** dueDate는 YYYY-MM-DD. 예전 기록에는 없다. nextId는 끝내면서 만든 다음 차례. */
  todo: { title: string; doneAt: string | null; dueDate?: string; repeat?: Repeat; nextId?: string }
  note: { body: string }
  /** written은 AI가 쓴 일기일 때, 담은 마지막 대화 시각과 정해진 글. */
  diary: { date: string; body: string; written?: { until: string; rule: string } }
  talk: { turns: Turn[] }
  /** 하루 한 번 앱을 연 날. 기기마다 같은 id(visit-날짜)라 겹쳐도 하나다. */
  visit: { date: string }
  /** hiddenGifts는 얻었지만 방에서 뺀 물건. visits는 예전에 설정에 함께 남기던 출석으로, 이제는 visit 기록에 남긴다. */
  setting: {
    assistantName: string
    userName: string
    tone: Tone
    briefing: boolean
    todoReminder: boolean
    hiddenGifts?: string[]
    /** 비서 몸 색. ASSISTANT_COLORS의 id. */
    color?: string
    visits?: string[]
  }
}

export type Tone = 'warm' | 'nag'
export type Kind = keyof RecordData

interface RecordOf<K extends Kind> {
  id: string
  kind: K
  data: RecordData[K]
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  dirty: 0 | 1
}

export type AssistantRecord<K extends Kind = Kind> = { [P in K]: RecordOf<P> }[K]

export const SETTINGS_ID = 'settings'
export const defaultSettings: RecordData['setting'] = {
  assistantName: '또리',
  userName: '대장',
  tone: 'warm',
  briefing: false,
  todoReminder: true,
}
