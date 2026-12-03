import { expect, test } from 'vitest'
import { nightDiary, type StoredRow } from './diary'

// Workers처럼 UTC로 읽는다.
process.env.TZ = 'UTC'

/** 한국 시각 2026-12-03 밤 10시 반. */
const NIGHT = new Date('2026-12-03T13:30:00Z')

const row = (id: string, kind: string, data: object, created_at = '2026-11-20T00:00:00Z'): StoredRow => ({
  id,
  kind,
  data,
  created_at,
  deleted_at: null,
})

test('한국 시각으로 오늘을 나눠 일기 거리를 모은다', () => {
  const night = nightDiary(
    [
      // 한국 시각으로 오늘 새벽 1시에 끝냈다.
      row('a', 'todo', { title: '빨래', doneAt: '2026-12-02T16:00:00Z' }),
      // 한국 시각으로 어제 밤 11시에 끝냈다.
      row('b', 'todo', { title: '설거지', doneAt: '2026-12-02T14:00:00Z' }),
      // 한국 시각으로 내일 0시 반이다.
      row('c', 'event', { title: '야식', note: '', startsAt: '2026-12-03T15:30:00Z', remind: false }),
      row('t', 'talk', { turns: [{ id: '1', at: '2026-12-02T15:10:00Z', question: '안녕', reply: '네' }] }),
      row('settings', 'setting', { assistantName: '또리', userName: '선이', tone: 'warm', briefing: false, todoReminder: true }),
    ],
    NIGHT,
  )
  expect(night?.id).toBe('diary-2026-12-03')
  expect(night?.rule).toContain('"빨래" 끝냈다')
  expect(night?.rule).toContain('선이의 조용한 하루.')
  expect(night?.until).toBe('2026-12-02T15:10:00Z')
  const material = night?.messages[1].content ?? ''
  expect(material).toContain('끝낸 일: 빨래\n')
  expect(material).toMatch(/내일 일정: .*야식/)
  expect(material).toContain('선이: 안녕')
})

test('오늘 일기가 이미 있으면 쓰지 않고, 지운 기록은 보지 않는다', () => {
  expect(nightDiary([row('diary-2026-12-03', 'diary', { date: '2026-12-03', body: '썼다.' })], NIGHT)).toBeNull()
  const night = nightDiary(
    [
      { ...row('diary-2026-12-03', 'diary', { purged: true }), deleted_at: '2026-12-03T00:00:00Z' },
      row('diary-2026-12-02', 'diary', { date: '2026-12-02', body: '어제 일기.' }),
      { ...row('a', 'todo', { title: '빨래', doneAt: '2026-12-03T01:00:00Z' }), deleted_at: '2026-12-03T02:00:00Z' },
    ],
    NIGHT,
  )
  expect(night?.rule).toContain('끝낸 일은 없지만')
  expect(night?.until).toBe('')
  expect(night?.messages[1].content).toContain('어제 일기.')
})
