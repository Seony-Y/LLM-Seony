import { DIARY_HOUR, diaryBody, localDate, type DayState } from './speech'
import type { AssistantRecord, Turn } from '../records/types'

export interface DiaryEntry {
  date: string
  /** 연결이 안 될 때 쓰는 글. */
  body: string
  /** 그날의 모습과 대화. */
  state: DayState
  turns: Turn[]
}

export function diaryEntry(state: DayState, talk: Turn[]): DiaryEntry {
  const date = localDate(state.now)
  const turns = talk.filter(({ at }) => localDate(new Date(at)) === date)
  return { date, body: diaryBody(state), state, turns }
}

export function lastTurnAt({ turns }: DiaryEntry) {
  return turns.at(-1)?.at ?? ''
}

/** 앱을 열지 않아 빠진 일기를 이만큼 거슬러 채운다. 대화도 이만큼만 남는다. */
export const MISSED_DAYS = 7

/**
 * 지금 써야 할 일기. 밤 10시 이후에는 오늘 것, 그리고 앱을 열지 않아 빠진 지난 것.
 * visits는 앱을 연 날, YYYY-MM-DD.
 */
export function pendingDiaries(
  state: DayState,
  written: AssistantRecord<'diary'>[],
  talk: Turn[] = [],
  connected = false,
  visits: string[] = [],
): DiaryEntry[] {
  const entries: DiaryEntry[] = []

  for (let back = MISSED_DAYS; back >= 1; back--) {
    const end = new Date(state.now)
    end.setDate(end.getDate() - back)
    end.setHours(23, 59, 59, 999)
    const entry = diaryEntry(stateAt(end, state), talk)
    const usedByThen =
      entry.turns.length > 0 ||
      visits.includes(entry.date) ||
      [...state.events, ...state.todos, ...(state.notes ?? [])].some(
        ({ createdAt }) => Date.parse(createdAt) <= end.getTime(),
      )
    if (!usedByThen) continue
    const saved = written.find(({ data }) => data.date === entry.date)?.data
    // 대화를 담아 다시 쓰는 것은 어제 것뿐이다. 그보다 지난 날은 빠졌을 때만 채운다.
    const rewrite = back === 1 && connected && (!saved?.written || saved.written.until < lastTurnAt(entry))
    if (!saved || rewrite) entries.push(entry)
  }

  if (state.now.getHours() >= DIARY_HOUR) {
    const today = diaryEntry(state, talk)
    if (needsWriting(today, written, connected)) entries.push(today)
  }
  return entries
}

function needsWriting(entry: DiaryEntry, written: AssistantRecord<'diary'>[], connected: boolean) {
  const saved = written.find(({ data }) => data.date === entry.date)?.data
  if (!saved) return true
  if (!saved.written) return connected || saved.body !== entry.body
  return connected && (saved.written.until < lastTurnAt(entry) || saved.written.rule !== entry.body)
}

/** 그 시각에 있던 할 일만 남기고, 나중에 끝낸 것은 아직 안 끝난 것으로 되돌린다. */
function stateAt(moment: Date, state: DayState): DayState {
  const todos = state.todos
    .filter(({ createdAt }) => Date.parse(createdAt) <= moment.getTime())
    .map((todo) => {
      const { doneAt } = todo.data
      const doneLater = doneAt !== null && Date.parse(doneAt) > moment.getTime()
      return doneLater ? { ...todo, data: { ...todo.data, doneAt: null } } : todo
    })
  return { ...state, now: moment, todos }
}
