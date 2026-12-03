import { diaryEntry } from '../src/features/assistant/diary'
import { diaryMessages } from '../src/features/assistant/diaryText'
import { expandEvents } from '../src/features/records/repeat'
import { defaultSettings, SETTINGS_ID, type AssistantRecord } from '../src/features/records/types'

/**
 * 앱은 한국 시각으로 하루를 나눈다. Workers의 Date는 UTC로 읽으므로
 * 모든 시각을 이만큼 밀어 앱의 일기 코드가 한국 시계처럼 읽게 한다.
 */
const KOREA = 9 * 3600_000

export interface StoredRow {
  id: string
  kind: string
  data: unknown
  created_at: string
  deleted_at: string | null
}

export interface NightDiary {
  id: string
  date: string
  /** AI가 쓰지 못하면 남길 정해진 글. */
  rule: string
  /** 담은 마지막 대화 시각, 원래 시각 그대로. 대화가 없으면 빈 값. */
  until: string
  messages: { role: 'system' | 'user'; content: string }[]
}

/** 오늘 일기가 아직 없으면 쓸 거리를 모은다. 이미 있으면 기기에서 쓴 것이라 그대로 둔다. */
export function nightDiary(rows: StoredRow[], now: Date): NightDiary | null {
  const live = rows.filter(({ deleted_at, data }) => !deleted_at && !(data as { purged?: boolean }).purged)
  const records = live.map((row) => shiftRecord(row))
  const of = <K extends AssistantRecord['kind']>(kind: K) =>
    records.filter((record): record is Extract<AssistantRecord, { kind: K }> => record.kind === kind)
  const shiftedNow = new Date(now.getTime() + KOREA)

  const original = new Map<string, string>()
  const talk = of('talk')
    .flatMap(({ data }) => data.turns)
    .map((turn) => {
      original.set(turn.id, turn.at)
      return { ...turn, at: shift(turn.at) }
    })
    .sort((a, b) => a.at.localeCompare(b.at))
  const settings = { ...defaultSettings, ...of('setting').find(({ id }) => id === SETTINGS_ID)?.data }
  const state = {
    now: shiftedNow,
    settings,
    events: expandEvents(of('event'), shiftedNow),
    todos: of('todo'),
    notes: of('note'),
    weather: null,
  }
  const entry = diaryEntry(state, talk)
  const diaries = of('diary')
  if (diaries.some(({ data }) => data.date === entry.date)) return null

  const recent = diaries
    .filter(({ data }) => data.date < entry.date)
    .sort((a, b) => b.data.date.localeCompare(a.data.date))
    .map(({ data }) => data.body)
  const last = entry.turns.at(-1)
  return {
    id: `diary-${entry.date}`,
    date: entry.date,
    rule: entry.body,
    until: last ? (original.get(last.id) ?? '') : '',
    messages: diaryMessages(entry, recent),
  }
}

function shift(iso: string) {
  return new Date(Date.parse(iso) + KOREA).toISOString()
}

function shiftRecord({ id, kind, data, created_at }: StoredRow): AssistantRecord {
  const record = { id, kind, data, createdAt: shift(created_at), updatedAt: '', deletedAt: null, dirty: 0 }
  if (kind === 'event') {
    const event = data as AssistantRecord<'event'>['data']
    return { ...record, data: { ...event, startsAt: shift(event.startsAt) } } as AssistantRecord
  }
  if (kind === 'todo') {
    const todo = data as AssistantRecord<'todo'>['data']
    return { ...record, data: { ...todo, doneAt: todo.doneAt && shift(todo.doneAt) } } as AssistantRecord
  }
  // 대화 시각은 원래 시각을 기억해야 해서 nightDiary에서 민다.
  return record as AssistantRecord
}
