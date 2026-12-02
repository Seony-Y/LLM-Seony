import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { localAiAvailable, requestAssistant } from '../features/assistant/api/requestAssistant'
import { requestChat } from '../features/assistant/api/requestChat'
import { requestSuggestion } from '../features/assistant/api/requestSuggestion'
import { isSpoken, parseInput, parseShared, type ParsedInput } from '../features/assistant/parseInput'
import { diaryEntry } from '../features/assistant/diary'
import { answer, chat, type Answer, type AnswerSource } from '../features/assistant/answer'
import {
  giftLine,
  greeting,
  localDate,
  pokeLine,
  sceneFor,
  weatherLine,
  weatherSummary,
  type Line,
} from '../features/assistant/speech'
import { canListen, composeMessage, dial, listen, onSharedText, shareToKakao } from '../features/device/deviceActions'
import {
  applyNotifications,
  onNotificationAction,
  registerNotificationActions,
  requestNotificationPermission,
  snooze,
} from '../features/notify/notifications'
import { toggleTodo } from '../features/records/todoStore'
import {
  currentPosition,
  getTodayWeather,
  hasWeatherPermission,
  requestWeatherPermission,
  type TodayWeather,
} from '../features/online/weather'
import { findTravel } from '../features/online/travel'
import { GIFTS, shownGifts } from '../features/bond/bond'
import { searchPlaces, type Travel } from '../features/records/serverRecords'
import { nearbyPlaces, nearbyQuery, nearbyRecord, nearbyText } from '../features/assistant/nearby'
import { saveRecord } from '../features/records/recordStore'
import { seriesId } from '../features/records/repeat'
import type { AssistantRecord } from '../features/records/types'
import { clearTalk, removeTurn, saveTurn } from '../features/records/talkStore'
import { serverConfigured } from '../features/records/serverRecords'
import { useRecords, type Records } from '../features/records/useRecords'
import { useSync, type Sync } from '../features/records/useSync'
import { Room } from '../features/room/Room'
import type { RoomTarget } from '../features/room/diorama'
import type { UpdateStatus } from '../features/update/appUpdate'
import { useUpdate } from '../features/update/useUpdate'
import {
  onWidgetPrompt,
  takeTodoWidgetChanges,
  updateTodoWidget,
  updateWidget,
} from '../features/widget/roomWidget'
import { buildTimeline, todoItems } from '../features/widget/timeline'
import { AddForm, type AddKind } from './AddForm'
import type { Draft } from './ConfirmCard'
import { Conversation, type Exchange } from './Conversation'
import { Login } from './Login'
import { RecordList, type View } from './RecordList'
import { Onboarding } from './Onboarding'
import { Settings } from './Settings'
import { BondDialog } from './BondDialog'
import { forgetDevice } from './device'
import { useDiary } from './useDiary'
import { useViewport } from './useViewport'
import './app.css'

const MINUTE = 60_000
const WEATHER_MINUTES = 30
const EXCHANGE_LIMIT = 50
/** 방금 한 일에 대한 반응이 보인 뒤에 축하한다. */
const LEVEL_UP_DELAY = 1800
const SEEN_LEVEL_KEY = 'personal-assistant.bond-level'
const ONBOARDED_KEY = 'personal-assistant.onboarded'

/** accent는 방 안 소품의 색. */
const VIEWS: { view: View; label: string; accent: string; icon: ReactNode }[] = [
  {
    view: 'event',
    label: '일정',
    accent: '#e08a72',
    icon: <><rect x="4" y="5" width="16" height="15" rx="4" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  },
  {
    view: 'todo',
    label: '할 일',
    accent: '#7fb069',
    icon: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>,
  },
  {
    view: 'diary',
    label: '비서 일기',
    accent: '#6f86b8',
    icon: <path d="M6 4h11a2 2 0 012 2v14H8a3 3 0 01-3-3V5M5 17a3 3 0 013-3h11" />,
  },
  {
    view: 'note',
    label: '기억',
    accent: '#e2a04f',
    icon: <path d="M12 20V10M12 12C7 12 5 9 5 5c5 0 7 3 7 7zM12 14c4 0 7-2 7-6-4 0-7 2-7 6z" />,
  },
  {
    view: 'talk',
    label: '대화',
    accent: '#d98a8a',
    icon: <path d="M5 5h14a2 2 0 012 2v8a2 2 0 01-2 2h-7l-4.5 3.5V17H5a2 2 0 01-2-2V7a2 2 0 012-2z" />,
  },
]

/** 대화는 비서가, 다른 기록은 방 안의 소품이 맡는다. */
function roomTarget(view: View): RoomTarget {
  return view === 'talk' ? 'assistant' : view
}

function App() {
  useViewport()
  const records = useRecords()
  const sync = useSync(records.pending)
  // 로그인 화면에서도 업데이트를 받아, 로그인이 고장 나도 고친 화면을 내보낼 수 있게 한다.
  const updateStatus = useUpdate(records.loaded)
  // 로그인 화면에서 받은 복구 코드는 적어둘 때까지 그 화면에 붙잡아 둔다.
  // 들어간 뒤 설정에서 새로 받는 코드는 설정에서 보여준다.
  const [welcoming, setWelcoming] = useState(false)
  if (!sync.connected && !welcoming) setWelcoming(true)
  if (sync.connected && !sync.recoveryCode && welcoming) setWelcoming(false)
  // 로그아웃, 탈퇴, 세션 만료 어느 쪽으로 로그인 화면에 와도 앞 계정의 알림과 위젯을 지운다.
  const signedOut = serverConfigured && sync.ready && !sync.connected
  useEffect(() => {
    if (signedOut) void forgetDevice()
  }, [signedOut])

  if (!sync.ready) return null
  if (serverConfigured && (!sync.connected || (welcoming && sync.recoveryCode))) return <Login sync={sync} />

  return <Home records={records} sync={sync} updateStatus={updateStatus} />
}

interface HomeProps {
  records: Records
  sync: Sync
  updateStatus: UpdateStatus
}

/** 로그인한 뒤의 화면. 로그인 전에는 띄우지 않아 기록, 알림, 위젯 같은 기능이 돌지 않는다. */
function Home({ records, sync, updateStatus }: HomeProps) {
  const now = useNow()
  const [weather, setWeather] = useState<TodayWeather | null>(null)
  const [view, changeView] = useState<View>('event')
  const [focus, setFocus] = useState({ target: roomTarget('event'), count: 0 })
  const [prompt, setPrompt] = useState('')
  const [listening, setListening] = useState(false)
  /** 위젯의 마이크로 앱을 열면 늘어난다. */
  const [voiceAsks, setVoiceAsks] = useState(0)
  const [travel, setTravel] = useState(() => new Map<string, Travel>())
  const [line, setLine] = useState<Line | null>(null)
  const [pokes, setPokes] = useState(0)
  const [hops, setHops] = useState(0)
  const [cheers, setCheers] = useState(0)
  const [thinking, setThinking] = useState(false)
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [raised, setRaised] = useState(false)
  const [editing, setEditing] = useState<AssistantRecord<AddKind>>()
  /** 달력에서 고른, 일정을 추가할 날. */
  const [addDay, setAddDay] = useState<string>()
  const [localAi, setLocalAi] = useState(false)
  const [bondOpen, setBondOpen] = useState(false)
  const closeBond = useCallback(() => setBondOpen(false), [])
  const closeSettings = useCallback(() => {
    setSettingsOpen(false)
    // 설정을 닫은 사이에 폰 AI를 다 받았을 수 있다.
    void localAiAvailable().then(setLocalAi)
  }, [])
  const [onboarding, setOnboarding] = useState(false)

  const { loaded, settings, events, todos, notes, diaries, talk, bond } = records
  const gifts = useMemo(() => shownGifts(bond.level, settings.hiddenGifts), [bond.level, settings.hiddenGifts])
  const state = useMemo(
    () => ({ now, settings, events, todos, notes, weather, bondLevel: bond.level }),
    [now, settings, events, todos, notes, weather, bond.level],
  )
  const writeDiary = useDiary(state, records, sync.accessKey)
  // 이번에 나눈 말은 고르는 카드까지 담고 있어 저장된 것보다 먼저 쓴다.
  const conversation = useMemo(() => {
    const current = new Set(exchanges.map(({ id }) => id))
    const saved: Exchange[] = talk.filter(({ id }) => !current.has(id))
    return [...saved, ...exchanges]
      .sort((left, right) => right.at.localeCompare(left.at))
      .slice(0, EXCHANGE_LIMIT)
  }, [talk, exchanges])
  /** 지운 뒤에 늦게 온 답을 다시 저장하지 않는다. */
  const removed = useRef(new Set<string>())
  const latestState = useRef(state)
  const promptInput = useRef<HTMLInputElement>(null)
  const scene = sceneFor(state)
  // 고치는 사이에 지워진 기록은 되살리지 않는다. 반복 일정은 달력에서 먼 날의 차례를 골랐을 수 있어
  // 목록에 펼쳐진 차례가 아니라 반복이 아직 있는지로 본다.
  const current =
    editing &&
    editing.kind === view &&
    [...events, ...todos, ...notes].some(({ id }) => seriesId(id) === seriesId(editing.id))
      ? editing
      : undefined
  const spoken = line ?? greeting(state)
  const needsAttention = sync.error !== '' || updateStatus !== 'latest'

  useEffect(
    () =>
      onSharedText((text) => {
        const parsed = parseShared(text)
        if (parsed.type === 'question') return
        changeView('talk')
        setFocus(({ count }) => ({ target: 'assistant', count: count + 1 }))
        setRaised(true)
        addExchange({ question: text, reply: '공유받은 글이에요. 고쳐서 넣어도 돼요.', proposal: parsed })
        setLine({ title: '이거 맡길까요?', body: '아래에서 골라주세요.' })
      }),
    [],
  )

  useEffect(() => {
    void localAiAvailable().then(setLocalAi)
  }, [])

  useEffect(() => {
    latestState.current = state
  }, [state])

  const latestTravel = useRef(travel)
  useEffect(() => {
    latestTravel.current = travel
  }, [travel])

  // 알림의 버튼은 앱을 열어 처리한다. 앱이 꺼져 있었어도 열린 뒤 전달된다.
  useEffect(() => {
    void registerNotificationActions().catch(console.error)
    return onNotificationAction((action, notification) => {
      if (action === 'later') {
        snooze(notification)
        void applyNotifications(latestState.current, latestTravel.current).catch(console.error)
        setLine({ title: '10분 뒤에 다시 알려줄게요.', body: notification.title })
        return
      }
      if (action !== 'done') return
      const todo = latestState.current.todos.find(({ id }) => id === notification.extra?.todoId)
      if (!todo) return
      if (!todo.data.doneAt) void toggleTodo(todo.id).catch(console.error)
      setCheers((count) => count + 1)
      setLine({ title: '하나 끝!', body: `${todo.data.title}, 끝낸 걸로 해뒀어요.` })
    })
  }, [])

  useLayoutEffect(() => {
    document.documentElement.dataset.scene = scene
  }, [scene])

  useEffect(() => {
    let loadedAt = 0
    const load = async () => {
      if (Date.now() - loadedAt < WEATHER_MINUTES * MINUTE || !(await hasWeatherPermission())) return
      loadedAt = Date.now()
      setWeather(await getTodayWeather())
    }
    const run = () => {
      if (document.visibilityState === 'visible') void load().catch(console.error)
    }
    run()
    const timer = setInterval(run, WEATHER_MINUTES * MINUTE)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [])

  // 다시 열 때마다 지금 자리에서 길을 찾아 출발 알림을 맞춘다.
  useEffect(() => {
    if (!loaded) return
    let live = true
    const load = () => {
      if (document.visibilityState !== 'visible') return
      void findTravel(sync.accessKey, events)
        .then((found) => live && setTravel(found))
        .catch(console.error)
    }
    load()
    document.addEventListener('visibilitychange', load)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', load)
    }
  }, [loaded, events, sync.accessKey])

  useEffect(() => {
    if (loaded) void applyNotifications(state, travel).catch(console.error)
    // 시간이 흐르는 것만으로는 예약을 다시 하지 않는다.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, settings, events, todos, notes, travel, weather])

  useEffect(() => {
    if (loaded) void updateWidget(buildTimeline(latestState.current)).catch(console.error)
  }, [loaded, settings, events, todos, notes, weather])

  // 할 일 위젯에서 체크한 것은 앱을 열 때 기록에 옮긴다.
  useEffect(() => {
    if (!loaded) return
    const apply = async () => {
      if (document.visibilityState !== 'visible') return
      for (const [id, done] of Object.entries(await takeTodoWidgetChanges())) {
        const todo = latestState.current.todos.find((other) => other.id === id)
        if (todo && (todo.data.doneAt !== null) !== done) await toggleTodo(id)
      }
    }
    const run = () => void apply().catch(console.error)
    run()
    document.addEventListener('visibilitychange', run)
    return () => document.removeEventListener('visibilitychange', run)
  }, [loaded])

  // 서버의 기록을 한 번은 받아야 처음 쓰는 계정인지, 어디까지 축하했는지 안다.
  const synced =
    loaded && (!serverConfigured || (sync.lastSyncedAt !== '' && records.loadedAt >= Date.parse(sync.lastSyncedAt)))
  // 처음 쓰는 계정이라면 흩어진 설정을 차례로 안내한다. 쓰던 계정에는 띄우지 않는다.
  useEffect(() => {
    if (!synced || readOnboarded(sync.email)) return
    if ([events, todos, notes, diaries, talk].every((list) => list.length === 0)) setOnboarding(true)
    else writeOnboarded(sync.email)
    // 계정마다 처음 한 번만 본다.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [synced, sync.email])

  // 하루에 한 번 출석을 남긴다. 설정과 따로 두어 다른 기기에서 바꾼 설정을 덮어쓰지 않는다.
  const today = localDate(now)
  const visitedToday = records.visits.includes(today)
  useEffect(() => {
    if (!loaded || visitedToday) return
    void saveRecord('visit', { date: today }, `visit-${today}`).catch(console.error)
  }, [loaded, visitedToday, today])

  // 할 일 위젯의 목록. 날이 바뀌면 오늘 것으로 다시 보낸다.
  useEffect(() => {
    if (loaded) void updateTodoWidget(todoItems(todos, new Date())).catch(console.error)
  }, [loaded, todos, today])

  useEffect(() => {
    if (!synced) return
    const seen = readSeenLevel(sync.email)
    // 이 기기에서 처음 쓰는 계정이면 지금 단계까지는 축하한 것으로 친다.
    if (seen === null) writeSeenLevel(sync.email, bond.level)
    if (seen === null || bond.level <= seen) return
    writeSeenLevel(sync.email, bond.level)
    const timer = setTimeout(() => {
      setCheers((count) => count + 1)
      setHops((count) => count + 1)
      setLine({ title: `이제 ${bond.name}예요!`, body: `방에 ${bond.gift}${objectParticle(bond.gift)} 들여놨어요.` })
    }, LEVEL_UP_DELAY)
    return () => clearTimeout(timer)
  }, [synced, sync.email, bond.level, bond.name, bond.gift])

  useEffect(
    () =>
      onWidgetPrompt((voice) => {
        flushSync(() => {
          changeView('talk')
          setRaised(true)
        })
        if (voice) setVoiceAsks((count) => count + 1)
        else promptInput.current?.focus()
      }),
    [],
  )

  useEffect(() => {
    if (voiceAsks && canListen) void speak()
    // 마이크를 누를 때만 듣는다.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceAsks])

  /** 대화를 시작하면 시트를 올리고, 다른 기록으로 가면 내린다. */
  function setView(next: View) {
    if (next !== view) setRaised(next === 'talk')
    changeView(next)
    setFocus(({ count }) => ({ target: roomTarget(next), count: count + 1 }))
    setEditing(undefined)
    setAddDay(undefined)
  }

  /** 말한 것을 입력칸에 넣는다. 잘못 들었을 수 있어 보내기는 직접 누른다. */
  async function speak() {
    setListening(true)
    try {
      const heard = await listen(`${settings.assistantName}에게 말해요`)
      if (heard) {
        setPrompt(heard)
        promptInput.current?.focus()
      }
    } catch (error) {
      setLine({ title: '잘 못 들었어요.', body: error instanceof Error ? error.message : '' })
    } finally {
      setListening(false)
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const input = prompt.trim()
    if (!input || thinking) return
    const parsed = parseInput(input)
    setPrompt('')
    const source = { ...state, diaries }
    const spoken = parsed.type === 'event' && isSpoken(parsed.title)
    if (spoken && sync.connected) {
      return converse(input, { title: '맡기는 거예요?', text: proposalText(parsed) }, source, parsed, parsed)
    }
    if (parsed.type !== 'question' && (parsed.type !== 'note' || parsed.explicit)) {
      addExchange({ question: input, reply: proposalText(parsed), proposal: parsed })
      setLine({ title: '맡기는 거예요?', body: '아래에서 골라주세요.' })
      return
    }

    const nearby = parsed.type === 'question' || parsed.type === 'note' ? nearbyQuery(input) : null
    if (nearby && sync.connected) return findNearby(input, nearby)

    const known = parsed.type === 'question' ? answer(input, source) : chat(input, state)
    if (!known.direct && sync.connected) return converse(input, known, source, parsed)

    const exchange = addExchange({ question: input, ...toReply(known) })
    setLine({ title: known.title, body: known.title === known.text ? '' : '아래에 적어뒀어요.' })
    setHops((count) => count + 1)
    if (known.action?.type === 'writeDiary') {
      updateExchange(exchange, { reply: '쓰고 있어요…' })
      const reply = await writeDiary(diaryEntry(state, talk))
      settle(exchange, { reply })
    } else if (known.action?.type === 'loadWeather') {
      const reply = await enableWeather().then(
        (today) => answer(input, { ...source, weather: today }).text,
        (error: Error) => error.message,
      )
      settle(exchange, { reply })
    } else {
      settle(exchange)
    }
  }

  /** 근처 가게는 AI가 지어내지 않도록 지금 자리에서 지도로 찾는다. */
  async function findNearby(input: string, query: string) {
    const exchange = addExchange({ question: input, reply: '근처를 찾고 있어요…' })
    setThinking(true)
    setLine({ title: '잠깐만요.', body: '근처를 찾아볼게요.' })
    try {
      // 위치를 이미 허용했으면 다시 묻지 않는다.
      if (!(await hasWeatherPermission())) await requestWeatherPermission()
      const { coords } = await currentPosition()
      const near = { latitude: coords.latitude, longitude: coords.longitude }
      const places = nearbyPlaces(await searchPlaces(sync.accessKey, query, near, true), near)
      settle(exchange, { reply: nearbyText(query, places), places })
      setLine(places.length ? { title: '찾아봤어요.', body: '아래에 적어뒀어요.' } : { title: '못 찾았어요.', body: '다른 말로 물어봐 주세요.' })
      setHops((count) => count + 1)
    } catch (error) {
      settle(exchange, { reply: error instanceof Error ? error.message : '근처를 찾지 못했어요.' })
      setLine({ title: '못 찾았어요.', body: '아래에 이유를 적어뒀어요.' })
    } finally {
      setThinking(false)
    }
  }

  /** 연결이 안 되면 앱이 아는 것으로 답한다. */
  async function converse(
    input: string,
    known: Answer,
    source: AnswerSource,
    parsed: ParsedInput,
    draft?: Draft,
  ) {
    const exchange = addExchange({ question: input, reply: '…' })
    setThinking(true)
    setLine({ title: '음, 잠깐만요.', body: '생각하고 있어요.' })
    try {
      const turns = conversation.toReversed()
      const suggesting = requestSuggestion(sync.accessKey, input, turns, source, parsed).catch((error) => {
        console.warn(error)
        return draft
      })
      const reply = await requestChat(sync.accessKey, input, turns, source)
      settle(exchange, { reply, suggested: true })
      setLine({ title: '듣고 있어요.', body: '' })
      setHops((count) => count + 1)
      // 카드는 답보다 늦을 수 있어 기다리게 하지 않는다.
      void suggesting.then((proposal) => {
        if (!proposal) return
        updateExchange(exchange, { proposal })
        setLine({ title: '이거 넣어둘까요?', body: '아래에서 골라주세요.' })
      })
    } catch (error) {
      console.warn(error)
      settle(exchange, { ...toReply(known), proposal: draft })
      setLine({ title: known.title, body: '지금은 연결이 잘 안 돼요.' })
    } finally {
      setThinking(false)
    }
  }

  function addExchange(fields: Omit<Exchange, 'id' | 'at'>): Exchange {
    const exchange = { ...fields, id: crypto.randomUUID(), at: new Date().toISOString() }
    setExchanges((list) => [exchange, ...list].slice(0, EXCHANGE_LIMIT))
    return exchange
  }

  function updateExchange({ id }: Exchange, change: Partial<Exchange>) {
    setExchanges((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }

  /** 다 주고받은 말을 저장한다. */
  function settle(exchange: Exchange, change: Partial<Exchange> = {}) {
    if (removed.current.has(exchange.id)) return
    updateExchange(exchange, change)
    const { id, at, question, reply, items = [], places = [] } = { ...exchange, ...change }
    const text = [
      reply,
      ...items.map((item) => `· ${item.text}`),
      ...places.map((place) => `· ${nearbyRecord(place)}`),
    ].join('\n')
    void saveTurn({ id, at, question, reply: text }).catch(console.error)
  }

  async function confirmProposal(exchange: Exchange, value: Draft) {
    await confirm(value)
    const done = confirmedText(value)
    settle(exchange, {
      reply: exchange.suggested ? `${exchange.reply}

${done}` : done,
      proposal: undefined,
    })
  }

  function forget(list: Exchange[]) {
    for (const { id } of list) removed.current.add(id)
    setExchanges((current) => current.filter(({ id }) => !removed.current.has(id)))
  }

  async function askAi(exchange: Exchange) {
    setThinking(true)
    setLine({ title: '음, 잠깐만요.', body: '생각하고 있어요.' })
    try {
      const reply = await requestAssistant(exchange.question, settings)
      settle(exchange, { reply, unknown: false })
      setLine({ title: '생각해봤어요.', body: '아래에 적어뒀어요.' })
    } catch (error) {
      updateExchange(exchange, { reply: error instanceof Error ? error.message : '다시 물어봐 주세요.' })
      setLine({ title: '잘 모르겠어요.', body: '아래에 이유를 적어뒀어요.' })
    } finally {
      setThinking(false)
    }
  }

  async function scheduleReminders() {
    if (await requestNotificationPermission()) await applyNotifications(latestState.current, travel)
  }

  async function confirm(value: Draft) {
    switch (value.type) {
      case 'message':
        if (value.channel === 'kakao') await shareToKakao(value.message)
        else await composeMessage(value.recipient, value.message)
        break
      case 'call':
        await dial(value.recipient)
        break
      case 'event': {
        const { title, startsAt, repeat } = value
        await saveRecord('event', { title, note: '', startsAt: startsAt.toISOString(), remind: true, repeat })
        // 저장은 알림 권한과 상관없이 끝낸다.
        void scheduleReminders().catch(console.error)
        break
      }
      case 'todo':
        await saveRecord('todo', { title: value.title, doneAt: null, dueDate: value.dueDate, repeat: value.repeat })
        if (settings.todoReminder) void scheduleReminders().catch(console.error)
        break
      case 'note':
        await saveRecord('note', { body: value.body })
    }
    setHops((count) => count + 1)
    setLine(
      value.type === 'message' || value.type === 'call'
        ? { title: '여기까지예요.', body: '마지막은 직접 눌러주세요.' }
        : { title: '챙겨뒀어요.', body: `잊어버려도 괜찮아요, ${settings.userName}.` },
    )
  }

  function celebrateAdd(kind: AddKind) {
    setHops((count) => count + 1)
    setLine(
      kind === 'note'
        ? { title: '기억해 뒀어요.', body: '나중에 물어보면 찾아줄게요.' }
        : { title: '챙겨뒀어요.', body: `잊어버려도 괜찮아요, ${settings.userName}.` },
    )
    if (kind === 'event' || (kind === 'todo' && settings.todoReminder)) void scheduleReminders().catch(console.error)
  }

  function tapRoom(target: RoomTarget) {
    if (target === 'weather') {
      speakWeather()
      return
    }
    if (target !== 'assistant') return setView(target)
    setHops((count) => count + 1)
    setPokes((count) => count + 1)
    setLine(pokeLine(settings, pokes, bond.level))
  }

  function tapGift(index: number) {
    const line = giftLine(GIFTS[index].id, settings, pokes, bond.level)
    if (!line) return
    setPokes((count) => count + 1)
    setLine(line)
  }

  function speakWeather() {
    void enableWeather().catch((error: Error) =>
      setLine({ title: '날씨를 못 봤어요.', body: error.message }),
    )
  }

  async function enableWeather() {
    await requestWeatherPermission()
    const today = await getTodayWeather()
    setWeather(today)
    setLine(weatherLine(today, new Date()))
    return today
  }

  const picked = VIEWS.findIndex((item) => item.view === view)

  return (
    <main className="app">
      <section className="stage">
        <div className="speech">
          <button className="weather" type="button" onClick={speakWeather}>
            {weather ? weatherSummary(weather, now) : '날씨 켜기'}
          </button>
          <div aria-live="polite">
            <h1>{spoken.title}</h1>
            <p>{spoken.body}</p>
          </div>
        </div>
        <button
          className="gear"
          type="button"
          aria-label={needsAttention ? '설정, 확인할 것이 있음' : '설정'}
          aria-haspopup="dialog"
          onClick={() => setSettingsOpen(true)}
        >
          <svg width="24" height="24" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="3.2" />
            <path d="M19.4 13.5a7.6 7.6 0 000-3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 00-2.6-1.5L14 2.5h-4L9.6 5a7.6 7.6 0 00-2.6 1.500l-2.4-1-2 3.4 2 1.600a7.6 7.6 0 000 3l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 002.6 1.500l.4 2.500h4l.4-2.500a7.6 7.6 0 002.6-1.500l2.4 1 2-3.400z" />
          </svg>
          {needsAttention && <i className="dot" />}
        </button>
        <button
          className="bond-open"
          type="button"
          aria-label={`친밀도, ${bond.name}`}
          aria-haspopup="dialog"
          onClick={() => setBondOpen(true)}
        >
          <svg width="24" height="24" viewBox="0 0 24 24">
            <path d="M12 21s-9-5.3-9-11.6A4.9 4.9 0 0112 6.6a4.9 4.9 0 019 2.8C21 15.7 12 21 12 21z" />
          </svg>
        </button>
        {bondOpen && <BondDialog settings={settings} bond={bond} onClose={closeBond} />}
        <Room scene={scene} sky={weather?.sky ?? 'cloud'} gifts={gifts} color={settings.color} onGift={tapGift} hops={hops} cheers={cheers} focus={focus} onTap={tapRoom} />
      </section>

      <section className={raised ? 'panel raised' : 'panel'}>
        <button
          className="sheet-handle"
          type="button"
          aria-expanded={raised}
          aria-label={raised ? '내리기' : '올리기'}
          onClick={() => setRaised(!raised)}
        >
          <svg width="28" height="14" viewBox="0 0 28 14">
            <path d={raised ? 'M6 4l8 6 8-6' : 'M6 10l8-6 8 6'} />
          </svg>
        </button>
        <nav aria-label="기록" style={{ '--picked': picked, '--picked-accent': VIEWS[picked].accent } as CSSProperties}>
          <i className="nav-pill" aria-hidden="true" />
          {VIEWS.map((item) => (
            <button
              key={item.view}
              type="button"
              style={{ '--accent': item.accent } as CSSProperties}
              aria-pressed={view === item.view}
              onClick={() => setView(item.view)}
            >
              <svg width="24" height="24" viewBox="0 0 24 24">
                {item.icon}
              </svg>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="scroll" key={view}>
          {view === 'talk' ? (
            <Conversation
              exchanges={conversation}
              connected={sync.connected}
              localAi={localAi}
              now={now}
              thinking={thinking}
              onAskAi={(exchange) => void askAi(exchange)}
              onConfirm={confirmProposal}
              onDecline={(exchange) => {
                const reply = exchange.suggested ? exchange.reply : '알겠어요. 안 넣을게요.'
                settle(exchange, { reply, proposal: undefined })
                setLine({ title: '알겠어요.', body: '못 들은 걸로 할게요.' })
              }}
              onRemove={(exchange) => {
                forget([exchange])
                void removeTurn(exchange.id).catch(console.error)
              }}
              onClear={() => {
                forget(conversation)
                void clearTalk().catch(console.error)
                setLine({ title: '싹 잊었어요.', body: '새로 이야기해요.' })
              }}
            />
          ) : (
            <RecordList
              view={view}
              records={records}
              now={now}
              onEdit={setEditing}
              onAddOn={(day) => {
                setEditing(undefined)
                setAddDay(day)
              }}
              onDone={() => {
                setCheers((count) => count + 1)
                setHops((count) => count + 1)
                setLine({ title: '하나 끝!', body: '오늘 일기에 적어둘게요.' })
              }}
              onPostpone={(title) => setLine({ title: '내일로 미뤘어요.', body: `${title}, 내일 다시 챙길게요.` })}
            />
          )}
        </div>

        {view === 'talk' ? (
          <form className="prompt" onSubmit={submit}>
            <input
              ref={promptInput}
              aria-label="비서에게 할 말"
              autoComplete="off"
              enterKeyHint="send"
              maxLength={2000}
              placeholder={`${settings.assistantName}와 이야기해요`}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
            {canListen && !prompt.trim() ? (
              <button
                className={listening ? 'listening' : undefined}
                type="button"
                aria-label="말로 하기"
                disabled={listening}
                onClick={speak}
              >
                <svg width="22" height="22" viewBox="0 0 24 24">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              </button>
            ) : (
              <button type="submit" aria-label="보내기" disabled={thinking}>
                <svg width="22" height="22" viewBox="0 0 24 24">
                  <path d="M12 19V5M6 11l6-6 6 6" />
                </svg>
              </button>
            )}
          </form>
        ) : (
          view !== 'diary' && (
            <AddForm
              key={`add-${view}-${current?.id ?? ''}-${view === 'event' ? (addDay ?? '') : ''}`}
              kind={view}
              editing={current}
              day={view === 'event' ? addDay : undefined}
              accessKey={sync.accessKey}
              seriesStart={current?.kind === 'event' && current.data.repeat ? records.seriesStart(seriesId(current.id)) : undefined}
              onSaved={(kind) => {
                setEditing(undefined)
                setAddDay(undefined)
                if (current) setLine({ title: '고쳐뒀어요.', body: '' })
                else celebrateAdd(kind)
              }}
              onCancel={() => setEditing(undefined)}
            />
          )
        )}
      </section>
      <Settings
        records={records}
        sync={sync}
        open={settingsOpen}
        updateStatus={updateStatus}
        onClose={closeSettings}
        onOnboarding={() => {
          setSettingsOpen(false)
          setOnboarding(true)
        }}
        onLocalAi={setLocalAi}
      />
      {onboarding && (
        <Onboarding
          records={records}
          onLocation={enableWeather}
          onClose={() => {
            writeOnboarded(sync.email)
            setOnboarding(false)
          }}
        />
      )}
    </main>
  )
}

/** 이 기기에서 이 계정으로 처음 안내를 봤는지. 저장할 수 없으면 기록이 없을 때 다시 보여줄 뿐이다. */
function readOnboarded(account: string) {
  try {
    return localStorage.getItem(`${ONBOARDED_KEY}:${account}`) === '1'
  } catch {
    return false
  }
}

function writeOnboarded(account: string) {
  try {
    localStorage.setItem(`${ONBOARDED_KEY}:${account}`, '1')
  } catch {
    // 다음에 기록이 없으면 다시 안내한다.
  }
}

/** 이 기기에서 이 계정에 축하한 단계. 처음 쓰는 계정이면 null. 저장할 수 없으면 다시 축하할 뿐이다. */
function readSeenLevel(account: string) {
  try {
    const seen = localStorage.getItem(`${SEEN_LEVEL_KEY}:${account}`)
    return seen === null ? null : Number(seen)
  } catch {
    return 0
  }
}

function writeSeenLevel(account: string, level: number) {
  try {
    localStorage.setItem(`${SEEN_LEVEL_KEY}:${account}`, String(level))
  } catch {
    // 다음에 다시 축하한다.
  }
}

function objectParticle(word: string) {
  return (word.charCodeAt(word.length - 1) - 0xac00) % 28 ? '을' : '를'
}

function toReply({ text, items, unknown }: Answer) {
  return { reply: text, items, unknown }
}

function confirmedText(draft: Draft) {
  switch (draft.type) {
    case 'event':
      return '일정에 넣어뒀어요.'
    case 'todo':
      return '할 일에 넣어뒀어요.'
    case 'note':
      return '기억해 뒀어요.'
    default:
      return '열어뒀어요. 마지막은 직접 눌러주세요.'
  }
}

function proposalText(draft: Draft) {
  switch (draft.type) {
    case 'event':
      return '일정으로 넣을까요?'
    case 'todo':
      return '할 일에 넣을까요?'
    case 'message':
      return `${draft.recipient}에게 보낼 글을 써볼까요?`
    case 'call':
      return `${draft.recipient}에게 전화할까요?`
    case 'note':
      return '기억해 둘까요?'
  }
}

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const timer = setInterval(tick, MINUTE)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return now
}

export default App
