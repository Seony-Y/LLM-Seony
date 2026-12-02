import { expect, test } from 'vitest'
import { defaultSettings, type AssistantRecord, type Kind, type RecordData } from '../../records/types'
import type { AnswerSource } from '../answer'
import { dayLabel, persona } from './requestChat'

const now = new Date(2026, 11, 2, 18)
const at = now.toISOString()

function record<K extends Kind>(kind: K, id: string, data: RecordData[K]): AssistantRecord<K> {
  return { id, kind, data, createdAt: at, updatedAt: at, deletedAt: null, dirty: 0 } as AssistantRecord<K>
}

const event = (id: string, title: string, startsAt: Date, extra: Partial<RecordData['event']> = {}) =>
  record('event', id, { title, note: '', startsAt: startsAt.toISOString(), remind: true, ...extra })

const source: AnswerSource = {
  now,
  settings: defaultSettings,
  weather: null,
  events: [
    event('next', '팀 회식', new Date(2026, 11, 3, 19), { place: '강남역', note: '회비 3만원' }),
    event('past', '치과', new Date(2026, 10, 28, 10)),
    event('old', '건강검진', new Date(2026, 10, 1, 9)),
  ],
  todos: [
    record('todo', 'open', { title: '보고서 보내기', doneAt: null, dueDate: '2026-12-04' }),
    record('todo', 'done', { title: '택배 반품', doneAt: new Date(2026, 11, 1, 20).toISOString() }),
  ],
  notes: [record('note', 'n', { body: '매운 음식은 못 먹음' })],
  diaries: [record('diary', 'd', { date: '2026-12-01', body: '대장이 오늘 택배를 드디어 보냈다.' })],
}

test('기억, 앞으로와 지난 일정, 끝낸 일, 일기를 함께 넘긴다', () => {
  const text = persona('저녁 뭐 먹지?', source)
  expect(text).toContain('매운 음식은 못 먹음')
  expect(text).toContain('내일 12월 3일 (목) 오후 7:00 팀 회식 @강남역 - 회비 3만원')
  expect(text).toContain('보고서 보내기 (모레 12월 4일 (금)까지)')
  expect(text).toMatch(/Past events, last 7 days:\n- 11월 28일 \(토\) 오전 10:00 치과/)
  expect(text).toMatch(/Finished todos, last 7 days:\n- 어제 12월 1일 \(화\) 택배 반품/)
  // 지시는 영어로 쓰되 답은 한국어로 하게 한다.
  expect(text).toContain('Always reply in Korean')
  expect(text).toContain('2026-12-01 대장이 오늘 택배를 드디어 보냈다.')
  // 일주일보다 오래된 일정은 담지 않는다.
  expect(text).not.toContain('건강검진')
})

test('가까운 날은 오늘, 내일처럼 함께 적는다', () => {
  expect(dayLabel(new Date(2026, 11, 2, 9), now)).toMatch(/^오늘 12월 2일/)
  expect(dayLabel(new Date(2026, 11, 4), now)).toMatch(/^모레 12월 4일/)
  expect(dayLabel(new Date(2026, 11, 10), now)).toMatch(/^12월 10일/)
})
