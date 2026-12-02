import type { DayForecast, TodayWeather } from '../online/weather'
import { relatedNotes } from '../recall/recall'
import type { AssistantRecord, RecordData, Tone } from '../records/types'

export type Scene = 'morning' | 'rain' | 'busy' | 'night'

export interface Line {
  title: string
  body: string
}

export interface DayState {
  /** 친밀도 단계. 가까워지면 말이 편해진다. */
  bondLevel?: number
  now: Date
  settings: RecordData['setting']
  events: AssistantRecord<'event'>[]
  todos: AssistantRecord<'todo'>[]
  weather: TodayWeather | null
  notes?: AssistantRecord<'note'>[]
}

export function localDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, '0')}`
}

function isSameDay(iso: string, date: Date) {
  return localDate(new Date(iso)) === localDate(date)
}

export function formatTime(date: Date) {
  return new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(date)
}

export function eventsOn(day: Date, events: AssistantRecord<'event'>[]) {
  return events
    .filter((event) => isSameDay(event.data.startsAt, day))
    .sort((left, right) => left.data.startsAt.localeCompare(right.data.startsAt))
}

export function eventsFrom(now: Date, events: AssistantRecord<'event'>[]) {
  return events
    .filter((event) => new Date(event.data.startsAt) >= now)
    .sort((left, right) => left.data.startsAt.localeCompare(right.data.startsAt))
}

/** 끝내지 않은 일. 급한 것부터, 날짜가 없는 것은 뒤에 둔다. */
export function openTodos(todos: AssistantRecord<'todo'>[]) {
  const due = ({ data }: AssistantRecord<'todo'>) => data.dueDate ?? '9999'
  return todos
    .filter((todo) => !todo.data.doneAt)
    .sort((left, right) => due(left).localeCompare(due(right)))
}

/** 그날까지 해야 하는 일. 날짜가 없으면 언제나 남은 일로 본다. */
export function dueTodos(day: Date, todos: AssistantRecord<'todo'>[]) {
  return openTodos(todos).filter(({ data }) => !data.dueDate || data.dueDate <= localDate(day))
}

export function doneOn(day: Date, todos: AssistantRecord<'todo'>[]) {
  return todos.filter((todo) => todo.data.doneAt && isSameDay(todo.data.doneAt, day))
}

export function sceneFor({ now, events, weather }: DayState): Scene {
  const hour = now.getHours()
  if (hour >= 21 || hour < 5) return 'night'
  if (weather?.rainAt && isSameDay(weather.rainAt.toISOString(), now)) return 'rain'
  return eventsOn(now, events).length >= 4 ? 'busy' : 'morning'
}

export function greeting(state: DayState): Line {
  const { now, settings, weather } = state
  const nag = settings.tone === 'nag'
  const name = settings.userName
  const today = eventsOn(now, state.events)
  const next = today.find((event) => new Date(event.data.startsAt) > now)
  const open = dueTodos(now, state.todos).length
  const done = doneOn(now, state.todos).length
  const diaryWritten = now.getHours() >= DIARY_HOUR

  switch (sceneFor(state)) {
    case 'night':
      if (nag) {
        return {
          title: done ? '오늘은 봐줄게요.' : '오늘은 쉬었네요.',
          body: open ? `할 일 ${open}개는 내일로 넘겼어요.` : '남은 일이 없어요. 이제 자요.',
        }
      }
      return {
        title: `수고했어요, ${name}.`,
        body: done
          ? `오늘 ${done}개나 해냈어요. ${diaryWritten ? '일기 써뒀으니 보고 자요.' : '이제 좀 쉬어요.'}`
          : '푹 쉬는 것도 일이에요. 잘 자요.',
      }
    case 'rain': {
      const at = weather!.rainAt!
      const when = at <= now ? '지금 비 소식이 있어요' : `${formatTime(at)}부터 비 온대요`
      return nag
        ? { title: '우산요, 우산.', body: `${when}. 이번엔 꼭 챙겨요.` }
        : { title: `우산 챙겨요, ${name}.`, body: `${when}. 저는 벌써 펼쳤지요.` }
    }
    case 'busy':
      return nag
        ? { title: '밥은 먹고 하는 거죠?', body: `오늘 일정이 ${today.length}개나 돼요.` }
        : { title: '오늘 좀 빡빡하네요.', body: `일정이 ${today.length}개예요. 잠깐씩 쉬어요.` }
    default: {
      let title = nag ? '딴짓하고 있었죠?' : `${name}, 잘 지내고 있어요?`
      if (now.getHours() < 11) title = nag ? '이제 일어났어요?' : `${name}, 잘 잤어요?`
      if ((state.bondLevel ?? 0) >= CLOSE_LEVEL) {
        title = nag ? `${name}, 또 딴짓했지?` : `${name}, 왔어?`
        if (now.getHours() < 11) title = nag ? '이제 일어났어?' : `${name}, 잘 잤어?`
      }
      // 비는 위에서 따로 말하고, 여기서는 아침에 눈, 추위, 더위, 일교차를 챙긴다.
      const tip = now.getHours() < 11 && weather ? weatherTip(now, state.events, weather, settings.tone) : null
      const withTip = (body: string) => (tip ? `${body}\n${tip}` : body)
      if (next) {
        const time = formatTime(new Date(next.data.startsAt))
        const memory = relatedNotes(next.data.title, state.notes ?? [])[0]?.data.body
        const ending = nag ? '늦지 마요.' : '천천히 가요.'
        return {
          title,
          body: memory
            ? `다음은 ${time} ${next.data.title}. \n기억하죠? ${memory}`
            : withTip(`다음은 ${time} ${next.data.title}. ${ending}`),
        }
      }
      if (open) {
        return {
          title,
          body: withTip(
            nag ? `할 일이 ${open}개 남았어요. 하나만 해요.` : `남은 일정은 없고, 할 일이 ${open}개 있어요.`,
          ),
        }
      }
      return {
        title,
        body: withTip(nag ? '할 일이 없다고요? 수상한데요.' : '오늘은 한가해요. 떠오르는 게 있으면 맡겨요.'),
      }
    }
  }
}

export const DIARY_HOUR = 22
/** 이 단계부터 인사말이 반말이 된다. */
export const CLOSE_LEVEL = 3
const BOND_LINES: { level: number; line: Line }[] = [
  { level: 1, line: { title: '컵 생겼어요!', body: '차 한 잔 하고 갈래요?' } },
  { level: 2, line: { title: '{u} 목소리 들으니 좋네요.', body: '풍선 잘 어울리죠?' } },
  { level: 3, line: { title: '{u}, 나 친구 생겼어.', body: '버섯 위에 앉아 있는 애 보여?' } },
  { level: 4, line: { title: '{u}, 우리 꽤 오래 봤다.', body: '이 화관, {u} 생각하면서 썼어.' } },
]
const SKY_WORDS = { sun: '맑아요', moon: '맑아요', cloud: '구름이 꼈어요', snow: '눈이 와요', rain: '비가 와요' }
const SKY_NAMES = { sun: '맑음', moon: '맑음', cloud: '흐림', snow: '눈', rain: '비' }

export function weatherSummary({ place, sky, temperature }: TodayWeather, now: Date): string {
  return [place, formatTime(now), `${SKY_NAMES[sky]} ${temperature}°`].filter(Boolean).join(' · ')
}

export function weatherLine({ sky, temperature, rainAt }: TodayWeather, now: Date): Line {
  const later = rainAt && rainAt > now && sky !== 'rain'
  return {
    // 큰 글씨가 한 줄에 들어가도록 곳 이름은 날씨 줄에만 둔다.
    title: `지금 ${temperature}°, ${SKY_WORDS[sky]}.`,
    body: later ? `${formatTime(rainAt)}부터 비 온대요. 우산 챙겨요.` : '나갈 때 참고해요.',
  }
}

/** 하루의 예보. "내일은 흐려요. 2°에서 9°." */
export function forecastText({ date, sky, low, high, rainAt }: DayForecast, now: Date): string {
  const day = new Date(`${date}T00:00`)
  const today = date === localDate(now)
  const name = today
    ? '오늘'
    : new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }).format(day)
  // 소나기처럼 하루 대표 날씨에 안 잡히는 비도 알린다.
  const rain = rainAt && rainAt > now ? ` ${formatTime(rainAt)}부터 비 소식이 있어요.` : ''
  return `${name} ${SKY_WORDS[sky]}. ${low}°에서 ${high}°.${rain}`
}

export function pokeLine(settings: RecordData['setting'], turn: number, bondLevel = 0): Line {
  const lines: Line[] =
    settings.tone === 'nag'
      ? [
          { title: '간지러워요.', body: '누르지만 말고 하나라도 맡겨봐요.' },
          { title: '저도 바빠요.', body: '농담이에요. 물은 마셨어요?' },
        ]
      : [
          { title: '저 부르셨어요?', body: '오늘 뭐 먹었는지 알려줘요. 기억해 둘게요.' },
          { title: '여기 있어요.', body: '심심하면 제가 기억하는 것들 볼래요?' },
        ]
  for (const { level, line } of BOND_LINES) {
    if (bondLevel >= level) {
      const fill = (text: string) => text.replace('{u}', settings.userName)
      lines.push({ title: fill(line.title), body: fill(line.body) })
    }
  }
  return lines[turn % lines.length]
}

/** 방의 물건을 누르면 하는 말. close는 단짝부터의 반말. 새와 화관은 단짝이 돼야 생겨 반말만 있다. */
const GIFT_LINES: Record<string, { polite?: Line[]; close: Line[] }> = {
  mug: {
    polite: [
      { title: '따뜻한 차 한 잔 어때요?', body: '{u}도 잠깐 쉬어가요.' },
      { title: '후후, 아직 뜨거워요.', body: '식으면 같이 마셔요.' },
    ],
    close: [
      { title: '차 한 잔 할래?', body: '{u} 거는 덜 달게 탔어.' },
      { title: '후후, 뜨거워.', body: '천천히 마셔. 안 뺏어 먹어.' },
    ],
  },
  balloon: {
    polite: [
      { title: '둥실둥실~', body: '풍선이 {u} 쪽으로 가고 싶대요.' },
      { title: '놓치면 안 돼요!', body: '꽉 잡고 있을게요.' },
    ],
    close: [
      { title: '둥실둥실~', body: '{u} 기분도 이만큼 떴으면 좋겠다.' },
      { title: '앗, 날아갈 뻔했다.', body: '이거 {u}한테 받은 거라 꼭 잡고 있어야 해.' },
    ],
  },
  bird: {
    close: [
      { title: '짹짹!', body: '얘가 {u} 왔다고 노래해.' },
      { title: '쉿, 노래 연습 중이래.', body: '다 되면 {u}한테 제일 먼저 들려준대.' },
    ],
  },
  crown: {
    close: [
      { title: '어때, 잘 어울려?', body: '{u} 생각하면서 만든 거야.' },
      { title: '반짝반짝!', body: '오늘은 내가 새싹 왕이다.' },
    ],
  },
}

export function giftLine(gift: string, settings: RecordData['setting'], turn: number, bondLevel = 0): Line | null {
  const lines = GIFT_LINES[gift]
  if (!lines) return null
  const list = bondLevel >= CLOSE_LEVEL || !lines.polite ? lines.close : lines.polite
  const { title, body } = list[turn % list.length]
  const fill = (text: string) => text.replaceAll('{u}', settings.userName)
  return { title: fill(title), body: fill(body) }
}

export function diaryBody({ now, settings, events, todos }: DayState): string {
  const nag = settings.tone === 'nag'
  const count = eventsOn(now, events).length
  const done = doneOn(now, todos)
  const oldest = dueTodos(now, todos).sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  )[0]

  let doneLine = nag ? '끝낸 일은 없다. 나만 바빴다.' : '끝낸 일은 없지만 그런 날도 있다.'
  if (done.length) {
    const others = done.length > 1 ? ` 말고도 ${done.length - 1}개 더` : ''
    doneLine = `"${done[0].data.title}"${others} 끝냈다. ${nag ? '조금 장하다.' : '장하다.'}`
  }
  let openLine = '남은 일이 없다. 내일은 같이 놀자고 해야지.'
  if (oldest) {
    openLine = `"${oldest.data.title}", ${nag ? '또 내일로 갔다.' : '미뤘지만 모른 척해줬다.'}`
  }
  return [
    count ? `${settings.userName}의 오늘 일정은 ${count}개.` : `${settings.userName}의 조용한 하루.`,
    doneLine,
    openLine,
  ].join('\n')
}

export function briefing(
  day: Date,
  { settings, events, todos, weather }: Pick<DayState, 'settings' | 'events' | 'todos'> & {
    weather?: TodayWeather | null
  },
): Line {
  const [first, ...others] = eventsOn(day, events)
  const open = dueTodos(day, todos).length
  const parts = ['잡힌 일정은 없어요']
  if (first) {
    const time = formatTime(new Date(first.data.startsAt))
    parts[0] = `일정 ${others.length + 1}개, 첫 일정은 ${time} ${first.data.title}`
  }
  if (open) parts.push(`할 일 ${open}개`)
  const tip = weather && weatherTip(day, events, weather, settings.tone)
  return {
    title: settings.tone === 'nag' ? '일어났죠?' : `${settings.userName}, 잘 잤어요?`,
    body: [parts.join(' · '), tip].filter(Boolean).join('\n'),
  }
}

const COLD = -5
const HOT = 30
const DAILY_SWING = 10

/** 그날 예보를 일정과 엮은 한마디. 챙길 것이 없으면 null. 가장 급한 것 하나만 말한다. */
export function weatherTip(
  day: Date,
  events: AssistantRecord<'event'>[],
  weather: TodayWeather,
  tone: Tone,
): string | null {
  const forecast = weather.days?.find(({ date }) => date === localDate(day))
  if (!forecast) return null
  const { sky, low, high, rainAt } = forecast
  const ahead = eventsOn(day, events).filter(({ data }) => new Date(data.startsAt) > day)
  if (rainAt) {
    const wet = ahead.find(({ data }) => new Date(data.startsAt) >= rainAt)
    const umbrella = tone === 'nag' ? '우산 또 두고 가지 말고요.' : '우산 챙겨요.'
    const going = wet ? ` ${formatTime(new Date(wet.data.startsAt))} ${wet.data.title} 갈 때` : ''
    const when = rainAt <= day ? '오늘 비 소식이 있어요.' : `${formatTime(rainAt)}부터 비 온대요.`
    return `${when}${going} ${umbrella}`
  }
  if (sky === 'snow') {
    return ahead.length ? '눈 소식 있어요. 길이 미끄러우니 일찍 나서요.' : '눈 소식 있어요. 나갈 땐 미끄러운 길 조심해요.'
  }
  if (low <= COLD) return `${low}°까지 내려가요. ${tone === 'nag' ? '얇게 입고 나가면 혼나요.' : '단단히 입어요.'}`
  if (high >= HOT) return `낮에 ${high}°까지 올라요. 물 자주 마셔요.`
  if (high - low >= DAILY_SWING) return `${low}°에서 ${high}°, 일교차가 커요. 겉옷 챙겨요.`
  return null
}
