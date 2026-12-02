import { isSmallTalk } from './answer'
import { DAY_OFFSET, findDay, WEEKDAYS } from './days'
import { nextDate, repeatOf } from '../records/repeat'
import type { Repeat } from '../records/types'
import { localDate } from './speech'

export type ParsedInput =
  /** guessedHalf는 오전, 오후를 말하지 않아 앱이 짐작한 것. 넣기 전에 확인하게 한다. */
  | { type: 'event'; title: string; startsAt: Date; repeat?: Repeat; guessedHalf?: true }
  | { type: 'todo'; title: string; dueDate?: string; repeat?: Repeat }
  /** explicit은 기억해 달라고 시킨 것. */
  | { type: 'note'; body: string; explicit?: true }
  | { type: 'message'; channel: 'sms' | 'kakao'; recipient: string; message: string }
  | { type: 'call'; recipient: string }
  | { type: 'question'; text: string }

/** 물음표가 없어도 묻는 말. 시각이 들어 있어도 일정으로 보지 않는다. */
const ASKING_ENDING =
  /(?:뭐|뭘|무엇|어디|언제|누구|얼마|며칠|몇\s*[가-힣]{1,2})(?:이)?(?:야|지|더라|였지|였더라|예요|에요|니)$|(?:했|였|었|았|뒀|갔|샀|봤|놨)(?:지|더라|던가)$|(?:^|\s)(?:뭐|뭘|어디|언제|누구)\s.*(?:있어|있지|남았어|남았지|했어|갔어)$/
/** 앱에게 시키는 말. */
const REQUEST_ENDING = /(?:써|적어|읽어|보여|알려|찾아)\s*(?:줘|줄래|주라|봐)$/
/** 기억해 달라는 말은 떼고 내용만 남긴다. */
const REMEMBER = /^(.+?)(?:이?라고|다고)?\s*기억해\s*(?:줘|줄래|주라|둬|놔)\??$/
/** "감기", "전화기" 같은 이름씨와 섞이지 않게 움직씨만 적는다. */
const TODO_ENDING =
  /(?:하|사|가|내|찾|들르|보내|먹|마시|챙기|읽|쓰|보|받|넣|빼|주|맡기|고치|바꾸|만들|치우|버리|끄|켜|걸|씻|닦|돌리|널|옮기|올리|정리하|준비하)기$|(?:예약|해야지?|할 것)$|야\s*(?:해|돼|함|됨)$/
const HANGUL_HOURS: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4 }
/** 한글 받침 순서에서 "ㅆ"의 자리. */
const SSANG_SIOT = 20
const MAX_DELAY = 7 * 24 * 60

const REPEATS: { pattern: RegExp; every: Repeat['every']; keep: string }[] = [
  { pattern: /(?<![가-힣])(?:매일|날마다)(?:마다)?(?![가-힣])/, every: 'day', keep: '' },
  { pattern: /(?<![가-힣])평일(?:마다|에)?(?![가-힣])/, every: 'weekday', keep: '' },
  { pattern: /(?:매주|주마다)\s*([월화수목금토일]요일)(?:마다|에)?/, every: 'week', keep: '$1' },
  { pattern: /([월화수목금토일]요일)마다/, every: 'week', keep: '$1' },
  { pattern: /(?<![가-힣])매주(?![가-힣])/, every: 'week', keep: '' },
  { pattern: /(?:매월|매달|달마다)\s*(\d{1,2})일(?:마다|에)?/, every: 'month', keep: '$1일' },
  { pattern: /(?<![가-힣])(?:매월|매달)(?![가-힣])/, every: 'month', keep: '' },
]

/** "매일", "매주 월요일", "매월 25일"을 떼어 읽고 첫 차례를 정한다. */
export function parseInput(input: string, now = new Date()): ParsedInput {
  const whole = parseOnce(input, now)
  const found = REPEATS.find(({ pattern }) => pattern.test(input))
  if (!found || (whole.type !== 'event' && whole.type !== 'todo')) return whole

  const rest = input
    .replace(found.pattern, found.keep)
    .replace(/(?<!월\s*)(?<!\d)(\d{1,2})일(?=\s)/, (text, day: string) => (found.every === 'month' ? monthDay(Number(day), now) : text))
    .replace(/\s+/g, ' ')
    .trim()
  const parsed = parseOnce(rest, now, true)
  if (parsed.type === 'event') {
    let { startsAt } = parsed
    if (found.every === 'weekday' && [0, 6].includes(startsAt.getDay())) startsAt = nextDate({ every: 'weekday' }, startsAt)
    // 말한 시각은 그대로 두고, 오늘 차례가 지났으면 다음 차례부터 시작한다.
    const repeat = repeatOf(found.every, startsAt)!
    while (startsAt <= now) startsAt = nextDate(repeat, startsAt)
    return { ...parsed, startsAt, repeat }
  }
  if (parsed.type !== 'todo') return whole
  let first = parsed.dueDate ? new Date(`${parsed.dueDate}T00:00`) : new Date(now)
  if (found.every === 'weekday' && [0, 6].includes(first.getDay())) first = nextDate({ every: 'weekday' }, first)
  return { ...parsed, dueDate: localDate(first), repeat: repeatOf(found.every, first) }
}

/** 이번 달에 지났거나 없는 날이면 다음에 오는 그날. */
function monthDay(day: number, now: Date) {
  const date = new Date(now.getFullYear(), now.getMonth(), 1)
  for (let tries = 0; tries < 12; tries += 1) {
    const candidate = new Date(date.getFullYear(), date.getMonth() + tries, day)
    if (candidate.getDate() === day && localDate(candidate) >= localDate(now)) {
      return `${candidate.getMonth() + 1}월 ${day}일`
    }
  }
  return `${day}일`
}

/** repeating이면 반복 일정의 시각만 읽는다. 지났는지는 parseInput이 다음 차례로 넘겨 맞춘다. */
function parseOnce(input: string, now: Date, repeating = false): ParsedInput {
  const text = input.trim().replace(/[.!~]+$/, '').trim()

  const message = text.match(
    /^(.+?)(?:한테|에게|께)\s*(?:(.+?)\s*)??(문자|메시지|메세지|카카오톡|카톡|톡)(?:를|을)?\s*(?:좀\s*)?(?:(?:보내|써|작성해|해)\s*(?:줘|줄래)?)?\??$/,
  )
  if (message && !WHEN.test(message[1])) {
    return {
      type: 'message',
      channel: message[3].endsWith('톡') ? 'kakao' : 'sms',
      recipient: message[1].trim(),
      message: toMessage(message[2] ?? ''),
    }
  }

  const call = text.match(
    /^(.+?)(?:한테|에게|께)?\s*전화(?:를)?\s*(?:좀\s*)?(?:걸어|해)\s*(?:줘|줄래)\??$/,
  )
  // "10분 뒤에 엄마한테 전화해줘"는 지금 거는 것이 아니라 그때 알려 달라는 말이라 일정으로 읽는다.
  if (call && !WHEN.test(call[1])) return { type: 'call', recipient: call[1].trim() }

  const remember = text.match(REMEMBER)
  if (remember) return { type: 'note', body: remember[1].trim(), explicit: true }

  if (isSmallTalk(text) || ASKING_ENDING.test(text)) return { type: 'question', text }
  const event = isPast(text) ? null : parseEvent(text, now, repeating)
  if (event) return event
  if (REQUEST_ENDING.test(text)) return { type: 'question', text }
  if (text.endsWith('?')) return { type: 'question', text }
  if (TODO_ENDING.test(text)) {
    const day = findDay(text, now)
    if (!day) return { type: 'todo', title: text }
    const title = text.replace(day.matched, ' ').replace(/\s+/g, ' ').trim()
    return { type: 'todo', title, dueDate: localDate(day.date) }
  }
  return { type: 'note', body: text }
}

/** 받는 사람 자리에 때를 말한 것. 그러면 지금 보내거나 거는 말이 아니다. */
// 숫자는 시각이나 날짜로 쓸 때만 본다. 받는 사람이 전화번호일 수 있다.
const WHEN = /\d\s*(?:분|시간|시|일|월)|오늘|내일|모레|글피|이따|나중에|(?:월|화|수|목|금|토|일)요일|(?:뒤|후)에?\s/

/** 앞으로 올 때를 말하면 지난 일로 보지 않는다. "내일 3시로 잡혔어" */
const FUTURE = /내일|모레|글피|다음\s*(?:주|달)|이따|(?:분|시간)(?:\s*반)?\s*(?:뒤|후)|(?:잡혔|잡았|생겼|정해졌|정했|바뀌었|바꼈|옮겼|됐|되었)/
const PAST_DAY = /(?<![가-힣])(?:어제|엊그제|그제|그저께|아까|방금|어젯밤|지난)/
/** 글자에 "ㅆ" 받침이 있고 뒤에 말끝이 오면 지난 일이다. "있다", "하겠다"는 뺀다. */
const PAST_ENDING = /([가-힣])(?:어요?|다|는데|네요?|지만?|고|더라|거든|음|던|어서|으니까?|습니다|죠|나 ?봐)(?![가-힣])/g

function isPast(text: string) {
  if (FUTURE.test(text)) return false
  if (PAST_DAY.test(text)) return true
  return [...text.matchAll(PAST_ENDING)].some(
    ([, stem]) => !/[있겠]/.test(stem) && (stem.charCodeAt(0) - 0xac00) % 28 === SSANG_SIOT,
  )
}

/** 제목만 남지 않고 하던 말이 섞여 있다. "치과 가야 하는데 걱정돼" */
export function isSpoken(title: string) {
  return /\s/.test(title) && /(?:어|아|해|돼|네|데|다|지|야|봐|까|래|고|서|요|죠|든|겠)$/.test(title)
}

const SHARED_TITLE = 100

/** 다른 앱에서 받은 글은 명령으로 보지 않고, 시간이 있으면 일정으로 아니면 기억으로 제안한다. */
export function parseShared(input: string, now = new Date()): ParsedInput {
  const text = input.trim()
  const event = parseEvent(text.replace(/\s+/g, ' ').replace(/[?!.~]+$/, ''), now)
  if (event?.type === 'event') return { ...event, title: event.title.slice(0, SHARED_TITLE) }
  return { type: 'note', body: text }
}

function toMessage(quoted: string) {
  const body = quoted.trim()
  if (body === '늦는다고') return '나 오늘 좀 늦을 것 같아'
  if (/라고$/.test(body)) return body.replace(/(?:이라고|라고)$/, '')
  return body.replace(/다고$/, '다')
}

function parseEvent(text: string, now: Date, repeating = false): ParsedInput | null {
  if (text.endsWith('?')) return null
  return parseDelay(text, now) ?? parseClock(text, now, repeating)
}

/** "10분 뒤", "한 시간 반 후", "1시간 30분 이따가" */
function parseDelay(text: string, now: Date): ParsedInput | null {
  const delay = text.match(
    /(?:(\d+|[한두세네])\s*시간(?:\s*(반))?)?\s*(?:(\d+)\s*분)?\s*(?:뒤|후|있다가|이따가?)(?:에)?(?![가-힣])/,
  )
  if (!delay) return null
  const [matched, hourText, half, minuteText] = delay
  if (!hourText && !minuteText) return null
  const hours = hourText ? (HANGUL_HOURS[hourText] ?? Number(hourText)) : 0
  const minutes = hours * 60 + (half ? 30 : 0) + Number(minuteText ?? 0)
  if (minutes < 1 || minutes > MAX_DELAY) return null

  const startsAt = new Date(now.getTime() + minutes * 60_000)
  // 분 단위로 저장하므로 말한 시간보다 일찍 울리지 않게 올린다.
  if (startsAt.getSeconds() || startsAt.getMilliseconds()) {
    startsAt.setMinutes(startsAt.getMinutes() + 1, 0, 0)
  }
  return { type: 'event', title: toTitle(text.replace(matched, ' ')), startsAt }
}

function parseClock(text: string, now: Date, repeating = false): ParsedInput | null {
  const time = text.match(
    /(?:(새벽|아침|오전|점심|낮|오후|저녁|밤)\s*)?(?<!\d)(\d{1,2})(?:시(?!간)(?:\s*(반)|\s*(\d{1,2})분)?|:(\d{2}))(?:에)?/,
  )
  if (!time) return null

  const [matched, period, hourText, half, minuteText, clockMinute] = time
  let hour = Number(hourText)
  const minute = half ? 30 : Number(minuteText ?? clockMinute ?? 0)
  // "13시"처럼 24시로 말한 것은 짐작할 것이 없다.
  const guessedHalf = !period && hour >= 1 && hour <= 12 ? ({ guessedHalf: true } as const) : {}
  if (hour > 23 || minute > 59) return null
  if (/오후|저녁/.test(period) && hour < 12) hour += 12
  else if (period === '밤') hour = hour === 12 ? 0 : hour >= 5 && hour < 12 ? hour + 12 : hour
  else if (/점심|낮/.test(period) && hour < 6) hour += 12
  else if (/새벽|오전|아침/.test(period) && hour === 12) hour = 0
  else if (!period && !clockMinute && hour >= 1 && hour <= 6) hour += 12

  let rest = text.replace(matched, ' ')
  const startsAt = new Date(now)
  const date = rest.match(/(\d{1,2})월\s*(\d{1,2})일/)
  const relative = rest.match(/(?<![가-힣])(오늘|내일|모레|글피)(?![가-힣])/)
  const weekday = rest.match(/(?:(이번|다음)\s*주\s*)?([월화수목금토일])요일/)
  const day = date ?? relative ?? weekday
  if (date) {
    startsAt.setMonth(Number(date[1]) - 1, Number(date[2]))
    if (startsAt.getMonth() !== Number(date[1]) - 1) return null
  } else if (relative) {
    startsAt.setDate(now.getDate() + DAY_OFFSET[relative[1]])
  } else if (weekday) {
    let offset = WEEKDAYS.indexOf(weekday[2]) - ((now.getDay() + 6) % 7)
    if (weekday[1] === '다음' || (!weekday[1] && offset < 0)) offset += 7
    startsAt.setDate(now.getDate() + offset)
  }
  if (day) rest = rest.replace(day[0], ' ')
  // "12월 2일"이 오늘이면 "오늘"이라고 말한 것과 같이 본다.
  const today = date !== null && localDate(startsAt) === localDate(now)
  // 밤 12시~4시는 다음 날 새벽을 뜻한다. 이미 자정을 넘긴 새벽에 말했으면 오늘 새벽이다.
  if (period === '밤' && hour < 5 && (day || now.getHours() >= 5)) startsAt.setDate(startsAt.getDate() + 1)
  startsAt.setHours(hour, minute, 0, 0)

  // 반복 일정은 지금 몇 시에 말했는지와 상관없이 말한 시각을 지킨다.
  if (repeating) return { type: 'event', title: toTitle(rest), startsAt, ...guessedHalf }

  // "8시"가 지났으면 같은 날 저녁 8시로 본다.
  const evening = new Date(startsAt)
  evening.setHours(hour + 12)
  if (startsAt <= now && evening > now && !period && hour < 12 && (!date || today) && !weekday) {
    startsAt.setTime(evening.getTime())
  }
  if (startsAt <= now) {
    if (!day) startsAt.setDate(startsAt.getDate() + 1)
    else if (date && !today) startsAt.setFullYear(startsAt.getFullYear() + 1)
    else if (weekday && !weekday[1]) startsAt.setDate(startsAt.getDate() + 7)
  }
  // "오늘 8시"를 밤에 말했거나 "이번 주 월요일"이 지났으면 앞으로의 일정이 아니다. 알림도 울릴 수 없다.
  if (startsAt <= now) return null

  return { type: 'event', title: toTitle(rest), startsAt, ...guessedHalf }
}

function toTitle(rest: string) {
  const title = rest
    .replace(/일정(?:을|으로)?\s*(?:등록|추가|기록|잡기|넣기)?\s*(?:(?:해|잡아|넣어)\s*(?:줘|줄래))?\s*$/, '')
    .replace(/(?:등록|추가|기록)해\s*(?:줘|줄래)\s*$|알려\s*줘\s*$/, '')
    .replace(/^\s*일정\s*(?:등록|추가)\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^에\s+/, '')
  return title || '일정'
}
