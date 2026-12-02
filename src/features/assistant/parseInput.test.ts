import { expect, test } from 'vitest'
import { isSpoken, parseInput, parseShared } from './parseInput'
import { localDate } from './speech'

// 2026-11-24는 화요일
const now = new Date(2026, 10, 24, 10, 0)

test.each([
  ['내일 3시 치과', '2026-11-25 15:00 치과'],
  ['내일 3시 병원 예약 등록해줘', '2026-11-25 15:00 병원 예약'],
  ['오늘 저녁 7시 반에 민수랑 밥', '2026-11-24 19:30 민수랑 밥'],
  ['금요일 오후 2시 검토', '2026-11-27 14:00 검토'],
  ['월요일 9시 회의', '2026-11-30 9:00 회의'],
  ['다음 주 화요일 10시 30분 회의', '2026-12-01 10:30 회의'],
  ['12월 5일 14:00 결혼식', '2026-12-05 14:00 결혼식'],
  ['1월 3일 오전 8시 출장', '2027-01-03 8:00 출장'],
  ['9시 운동', '2026-11-24 21:00 운동'],
  ['오늘 9시 운동', '2026-11-24 21:00 운동'],
  ['3시 커피', '2026-11-24 15:00 커피'],
  ['10시 40분 회의', '2026-11-24 10:40 회의'],
  ['5분 뒤 약 먹기', '2026-11-24 10:05 약 먹기'],
  ['5분후 회의', '2026-11-24 10:05 회의'],
  ['10분 뒤에 일정 추가', '2026-11-24 10:10 일정'],
  ['10분 뒤 회의 일정 추가해줘', '2026-11-24 10:10 회의'],
  ['일정 추가 10분 뒤 회의', '2026-11-24 10:10 회의'],
  ['한 시간 뒤 전화하기', '2026-11-24 11:00 전화하기'],
  ['1시간 30분 후 빨래 널기', '2026-11-24 11:30 빨래 널기'],
  ['두 시간 반 있다가 출발', '2026-11-24 12:30 출발'],
  ['밤 12시 마감', '2026-11-25 0:00 마감'],
  ['밤 11시 약 먹기', '2026-11-24 23:00 약 먹기'],
])('일정: %s', (input, expected) => {
  const parsed = parseInput(input, now)
  if (parsed.type !== 'event') throw new Error(`event가 아님: ${parsed.type}`)
  const { startsAt, title } = parsed
  const minute = String(startsAt.getMinutes()).padStart(2, '0')
  expect(`${localDate(startsAt)} ${startsAt.getHours()}:${minute} ${title}`).toBe(expected)
})

test.each(['엄마한테 전화해줘', '엄마한테 전화 해줘', '엄마 전화 걸어줘', '엄마에게 전화 걸어줄래?'])(
  '전화: %s',
  (input) => expect(parseInput(input, now)).toEqual({ type: 'call', recipient: '엄마' }),
)

test.each([
  ['엄마한테 늦는다고 문자', '나 오늘 좀 늦을 것 같아'],
  ['엄마에게 늦는다고 문자 보내줘', '나 오늘 좀 늦을 것 같아'],
  ['엄마한테 사랑해라고 문자 보내줘', '사랑해'],
  ['엄마한테 문자 보내줘', ''],
])('문자: %s', (input, message) =>
  expect(parseInput(input, now)).toEqual({ type: 'message', channel: 'sms', recipient: '엄마', message }),
)

test.each([
  ['빨래하기', 'todo'],
  ['영양제 먹기', 'todo'],
  ['물 마시기', 'todo'],
  ['보고서 보내야 해', 'todo'],
  ['감기', 'note'],
  ['전화기', 'note'],
  ['치과 예약', 'todo'],
  ['역 앞 국밥집 맛있었음', 'note'],
  ['3시간 걸렸음', 'note'],
  ['30분 전에 먹음', 'note'],
  ['퇴근 후 운동', 'note'],
  ['오늘 날씨 어때?', 'question'],
])('%s는 %s', (input, type) => expect(parseInput(input, now).type).toBe(type))

test('초가 남아 있으면 말한 시간보다 일찍 울리지 않는다', () => {
  const parsed = parseInput('1분 뒤 물', new Date(2026, 10, 24, 10, 0, 50))
  expect(parsed).toMatchObject({ startsAt: new Date(2026, 10, 24, 10, 2) })
})

test.each([
  ['엄마한테 늦는다고 카톡', '나 오늘 좀 늦을 것 같아'],
  ['엄마한테 늦는다고 카톡 보내줘', '나 오늘 좀 늦을 것 같아'],
  ['엄마에게 사랑해라고 카카오톡 해줘', '사랑해'],
  ['엄마한테 잘 도착했다고 톡해줘', '잘 도착했다'],
  ['엄마한테 카톡', ''],
])('카톡: %s', (input, message) =>
  expect(parseInput(input, now)).toEqual({ type: 'message', channel: 'kakao', recipient: '엄마', message }),
)

test('공유받은 글은 명령이나 질문으로 보지 않는다', () => {
  expect(parseShared('내일 3시에\n강남역에서 볼까?', now)).toEqual({
    type: 'event',
    title: '강남역에서 볼까',
    guessedHalf: true,
    startsAt: new Date(2026, 10, 25, 15),
  })
  expect(parseShared('엄마한테 전화해줘', now).type).toBe('note')
  expect(parseShared('밥 먹었어?', now)).toEqual({ type: 'note', body: '밥 먹었어?' })
})

test.each([
  ['내일 영양제 먹기', '영양제 먹기', '2026-11-25'],
  ['금요일까지 보고서 보내기', '보고서 보내기', '2026-11-27'],
  ['보고서 내일까지 보내기', '보고서 보내기', '2026-11-25'],
  ['12월 5일 선물 사기', '선물 사기', '2026-12-05'],
  ['월요일에 짐 옮기기', '짐 옮기기', '2026-11-30'],
])('할 날이 있는 할 일: %s', (input, title, dueDate) =>
  expect(parseInput(input, now)).toEqual({ type: 'todo', title, dueDate }),
)

test.each([
  ['주차는 B2 17번 기억해줘', '주차는 B2 17번'],
  ['민수 생일은 3월 2일이라고 기억해 둬', '민수 생일은 3월 2일'],
])('기억해 달라는 말: %s', (input, body) =>
  expect(parseInput(input, now)).toEqual({ type: 'note', body, explicit: true }),
)

test.each(['어제 11시에 잤어', '오늘 3시에 회의했어', '나 7시에 일어났어', '12시 30분에 점심 먹었는데 맛있더라', '아까 2시에 통화함'])(
  '지난 일은 일정이 아님: %s',
  (input) => expect(parseInput(input, now).type).toBe('note'),
)

test.each(['내일 3시에 회의 잡혔어', '6시에 회식 생겼어', '오늘 7시에 약속 있어', '저녁 8시에 운동하겠다', '어제 말한 회의 내일 3시로 바뀌었어'])(
  '앞으로의 일은 일정: %s',
  (input) => expect(parseInput(input, now).type).toBe('event'),
)

test.each([
  // 반복 일정은 지금 몇 시에 말했는지와 상관없이 말한 시각을 지키고, 오늘 차례가 지났으면 다음 차례부터다.
  ['매일 8시 운동', '2026-11-25 8 운동', { every: 'day' }],
  ['매일 밤 11시 일기', '2026-11-24 23 일기', { every: 'day' }],
  ['매월 24일 오전 9시 보고', '2026-12-24 9 보고', { every: 'month', on: 24 }],
  ['매주 화요일 9시 스터디', '2026-12-01 9 스터디', { every: 'week' }],
  ['평일 오전 9시 출근', '2026-11-25 9 출근', { every: 'weekday' }],
  ['매주 월요일 10시 주간 회의', '2026-11-30 10 주간 회의', { every: 'week' }],
  ['금요일마다 오후 6시 운동', '2026-11-27 18 운동', { every: 'week' }],
  ['매월 25일 오전 10시 월세 확인', '2026-11-25 10 월세 확인', { every: 'month', on: 25 }],
])('반복 일정: %s', (input, expected, repeat) => {
  const parsed = parseInput(input, now)
  if (parsed.type !== 'event') throw new Error(parsed.type)
  expect(`${localDate(parsed.startsAt)} ${parsed.startsAt.getHours()} ${parsed.title}`).toBe(expected)
  expect(parsed.repeat).toEqual(repeat)
})

test.each([
  ['매일 영양제 먹기', '영양제 먹기', '2026-11-24', { every: 'day' }],
  ['매주 금요일 보고서 보내기', '보고서 보내기', '2026-11-27', { every: 'week' }],
  ['매월 5일 월세 내기', '월세 내기', '2026-12-05', { every: 'month', on: 5 }],
])('반복 할 일: %s', (input, title, dueDate, repeat) =>
  expect(parseInput(input, now)).toEqual({ type: 'todo', title, dueDate, repeat }),
)

test('반복하는 말이라도 일정이나 할 일이 아니면 그대로 둔다', () => {
  expect(parseInput('매일 피곤하다', now).type).toBe('note')
  expect(parseInput('2시간 반 뒤 약 먹었는지 확인', now).type).toBe('event')
})

test('하던 말이 섞인 제목', () => {
  expect(['치과 가야 하는데 걱정돼', '빨래 꺼내야 돼'].every(isSpoken)).toBe(true)
  expect(['치과', '주간 회의', '영양제 먹기', '민수와 저녁', '병원 예약'].some(isSpoken)).toBe(false)
})

test.each(['10분 뒤에 엄마한테 전화해줘', '2시에 팀장님께 카톡 보내줘'])('%s는 지금 거는 말이 아니라 그때 알려줄 일정이다', (input) => {
  const parsed = parseInput(input, now)
  expect(parsed.type).toBe('event')
})

test('때를 말하지 않으면 바로 건다', () => {
  expect(parseInput('엄마한테 전화해줘', now)).toEqual({ type: 'call', recipient: '엄마' })
})

test('자정을 넘긴 새벽에 말한 "밤 3시"는 오늘 새벽 3시다', () => {
  const late = new Date(2026, 10, 25, 1, 0)
  const parsed = parseInput('밤 3시 알람', late)
  if (parsed.type !== 'event') throw new Error(parsed.type)
  expect(`${localDate(parsed.startsAt)} ${parsed.startsAt.getHours()}`).toBe('2026-11-25 3')
  // 저녁에 말한 "밤 3시"는 다음 날 새벽이다.
  const evening = parseInput('밤 3시 알람', new Date(2026, 10, 24, 22, 0))
  if (evening.type !== 'event') throw new Error(evening.type)
  expect(`${localDate(evening.startsAt)} ${evening.startsAt.getHours()}`).toBe('2026-11-25 3')
})

test.each([
  ['오늘 8시 운동', new Date(2026, 10, 24, 21, 0)],
  ['이번 주 월요일 3시 회식', new Date(2026, 10, 25, 10, 0)],
])('이미 지난 "%s"는 일정으로 넣지 않는다', (input, at) => {
  expect(parseInput(input, at).type).not.toBe('event')
})

test.each([
  ['01012345678에게 전화해줘', { type: 'call', recipient: '01012345678' }],
  ['010-1234-5678한테 문자 보내줘', { type: 'message', channel: 'sms', recipient: '010-1234-5678', message: '' }],
])('받는 사람이 전화번호여도 바로 건다: %s', (input, expected) => {
  expect(parseInput(input, now)).toEqual(expected)
})

test('오늘 날짜를 숫자로 말하면 오늘로 본다', () => {
  // now는 11월 24일 오전 10시. 지난 9시는 "오늘 9시"처럼 저녁 9시로 본다.
  const evening = parseInput('11월 24일 9시 회의', now)
  if (evening.type !== 'event') throw new Error(evening.type)
  expect(`${localDate(evening.startsAt)} ${evening.startsAt.getHours()}`).toBe('2026-11-24 21')
  const later = parseInput('11월 24일 오후 3시 회의', now)
  if (later.type !== 'event') throw new Error(later.type)
  expect(`${localDate(later.startsAt)} ${later.startsAt.getHours()}`).toBe('2026-11-24 15')
  // 이미 지난 오늘의 시각은 내년으로 넘기지 않는다.
  expect(parseInput('11월 24일 오전 9시 회의', now).type).not.toBe('event')
})
