import { Capacitor } from '@capacitor/core'
import type { CSSProperties, ReactNode } from 'react'
import './guide.css'

export const GUIDE_PATH = '/guide'

interface Topic {
  id: string
  title: string
  /** 방 안 소품의 색. 앱의 탭 색과 같다. */
  accent: string
  /** 안드로이드 앱에서만 되는 기능. */
  appOnly?: boolean
  /** 웹에서 볼 때 덧붙이는 말. 안드로이드 앱에서만 되는 기능에 쓴다. */
  webTip?: string
  body: ReactNode
}

const TOPICS: Topic[] = [
  {
    id: 'start',
    title: '시작하기',
    accent: '#7fb069',
    body: (
      <ol className="steps">
        <li>
          <b>가입해요.</b> 이메일이나 구글 계정으로 가입해요. 기록은 계정마다 따로 보관돼서 다른 사람과 섞이지 않아요.
        </li>
        <li>
          <b>이름을 정해요.</b> 처음 들어가면 비서 이름과 나를 부를 말, 알림, 위치를 차례로 정해요. 건너뛴 것은 설정에서 다시 할 수 있어요.
        </li>
        <li>
          <b>어디서든 이어 써요.</b> 같은 계정으로 로그인하면 폰과 웹, 다른 기기에서도 같은 기록이 보여요.
        </li>
      </ol>
    ),
  },
  {
    id: 'screen',
    title: '화면 둘러보기',
    accent: '#6f86b8',
    body: (
      <dl className="parts">
        <dt>방</dt>
        <dd>위쪽은 또리가 사는 방이에요. 손가락으로 밀면 방이 돌아가요. 시간과 날씨, 바쁜 정도에 따라 방과 하는 말이 바뀌고, 비 오는 날은 우산, 눈 오는 날은 목도리, 흐린 날은 바람개비를 들어요.</dd>
        <dt>탭</dt>
        <dd>아래에서 일정, 할 일, 비서 일기, 기억, 대화 탭을 골라 봐요. 손잡이를 눌러 아래 화면을 올리고 내려요.</dd>
        <dt>설정</dt>
        <dd>오른쪽 위 톱니바퀴예요. 이름과 말투, 계정, 백업, 휴지통이 있어요.</dd>
        <dt>친밀도</dt>
        <dd>톱니바퀴 아래 하트예요. 얼마나 친해졌는지 보고, 방에 둘 물건과 또리 색을 골라요.</dd>
      </dl>
    ),
  },
  {
    id: 'add',
    title: '맡기기',
    accent: '#e08a72',
    body: (
      <>
        <p>대화 탭에서 한 줄로 말하면 일정, 할 일, 기억으로 알아서 나눠요. 넣기 전에 카드로 보여주니 확인하고 저장하면 돼요.</p>
        <ul className="examples">
          <li>
            <q>내일 3시 치과</q>
            <span>일정</span>
          </li>
          <li>
            <q>매주 월요일 10시 주간 회의</q>
            <span>반복 일정</span>
          </li>
          <li>
            <q>금요일까지 보고서 보내기</q>
            <span>할 일</span>
          </li>
          <li>
            <q>주차는 B2 17번 기억해줘</q>
            <span>기억</span>
          </li>
          <li>
            <q>민수 생일은 3월 2일이라고 기억해 둬</q>
            <span>생일</span>
          </li>
        </ul>
        <p className="tip">
          "6시"처럼 오전, 오후 없이 말하면 1시부터 6시는 오후로 짐작해요. 짐작했을 때는 카드에 "오전·오후를 확인해 주세요"가 뜨니
          오전, 오후 버튼으로 고쳐 주세요.
        </p>
        <p className="tip">
          일정, 할 일, 기억 탭 아래의 입력칸으로 직접 넣어도 돼요. 마이크 버튼으로 말로 넣을 수도 있어요. 웹은 음성 입력을 지원하는
          브라우저에서만 돼요.
        </p>
      </>
    ),
  },
  {
    id: 'records',
    title: '할 일과 일정',
    accent: '#e2a04f',
    body: (
      <dl className="parts">
        <dt>밀기</dt>
        <dd>할 일을 오른쪽으로 밀면 끝, 왼쪽으로 밀면 내일로 미뤄요.</dd>
        <dt>고치기</dt>
        <dd>제목을 누르면 고쳐요. 지운 것은 설정의 휴지통에서 30일 동안 되살릴 수 있어요.</dd>
        <dt>달력</dt>
        <dd>일정 탭의 "달력으로 보기"에서 한 달의 일정, 할 일, 일기를 함께 보고 고른 날에 바로 넣어요.</dd>
      </dl>
    ),
  },
  {
    id: 'talk',
    title: '대화와 일기',
    accent: '#d98a8a',
    body: (
      <ul className="points">
        <li>
          <q>오늘 일정 뭐야?</q>처럼 물으면 맡긴 기록에서 찾아 답해요.
        </li>
        <li>이야기 중에 나온 약속이나 할 일은 카드로 제안해요. 저장은 직접 눌러야 돼요.</li>
        <li>밤 10시가 지나면 그날 나눈 이야기로 비서 일기를 써요. 앱을 열지 않은 날도 밤 10시 반에 써 두고, 빠진 날은 일주일 전까지 채워요.</li>
        <li>매일 찾아오고 일을 맡기고 끝낼수록 친해져요. 단계마다 방에 물건이 생기고, 방에서 누르면 반응해요. 하트를 누르면 또리 색도 바꿀 수 있어요.</li>
      </ul>
    ),
  },
  {
    id: 'local-ai',
    title: '폰 AI',
    accent: '#8fb3bd',
    appOnly: true,
    webTip: '폰 AI는 안드로이드 앱에서만 쓸 수 있어요. 웹에서는 서버 AI로 대화해요.',
    body: (
      <ul className="points">
        <li>설정의 "폰 AI 내려받기"(1.1GB)로 받아 두면 인터넷이 끊겨도 대화에서 "폰 AI에게 물어보기"로 물어볼 수 있어요. 와이파이에서 받는 걸 권해요.</li>
        <li>폰 AI가 대답하지 않거나 "문제가 생겼어요"라고 하면, 최근 앱 목록에서 앱을 위로 밀어 완전히 끈 뒤 다시 켜 주세요.</li>
        <li>그래도 안 되면 설정에서 "폰 AI 지우기"를 누르고 다시 내려받아 주세요.</li>
        <li>공간이 필요하면 언제든 설정에서 지울 수 있어요. 평소 대화는 서버 AI로 하니 없어도 괜찮아요.</li>
      </ul>
    ),
  },
  {
    id: 'alerts',
    title: '알림과 위젯',
    accent: '#7fb069',
    appOnly: true,
    webTip: '웹에서는 알림과 위젯이 없어요. 브라우저 메뉴의 "홈 화면에 추가"로 앱처럼 열 수는 있어요.',
    body: (
      <ul className="points">
        <li>일정 시각, 할 일(아침 8시, 저녁 6시), 아침 7시의 하루 보고, 생일 사흘 전을 알려줘요.</li>
        <li>장소가 있는 일정은 지금 자리에서 걸리는 시간을 보고 나설 때를 알려줘요. 위치를 허용해야 돼요.</li>
        <li>알림에서 바로 "끝냄"이나 "10분 뒤 다시"를 눌러요.</li>
        <li>홈 화면 위젯으로 오늘 일정과 할 일을 보고, 마이크로 바로 말해요. 위젯의 방 그림도 시간과 날씨에 따라 바뀌어요.</li>
      </ul>
    ),
  },
  {
    id: 'privacy',
    title: '기록과 개인정보',
    accent: '#6f86b8',
    body: (
      <ul className="points">
        <li>기록은 기기에 먼저 저장되고 서버와 맞춰요. 연결이 끊겨도 쓸 수 있고, 연결되면 올려요.</li>
        <li>대화와 일기를 쓸 때는 일정, 할 일, 기억을 AI(Cloudflare)로 보내요. 대화는 7일 뒤 지워요.</li>
        <li>로그아웃하면 이 기기의 기록을 지워요. 서버에 올라간 기록은 다시 로그인하면 받아와요.</li>
        <li>설정에서 백업을 파일로 내보내고 가져올 수 있어요.</li>
      </ul>
    ),
  },
]

/** 사용 방법 문서. 로그인하지 않아도 /guide에서 열린다. */
export function GuidePage() {
  const isNative = Capacitor.isNativePlatform()

  return (
    <div className="guide-page">
      <header className="guide-bar">
        <a href="/" onClick={backToApp}>
          ← 앱으로 돌아가기
        </a>
      </header>

      <div className="guide-layout">
        <section className="guide-hero">
          <img src="/icon-192.png" alt="" width="72" height="72" />
          <h1>또리 사용 방법</h1>
          <p>작은 방에 사는 비서 또리에게 일정, 할 일, 기억을 맡기면 정리해 두고 때가 되면 챙겨줘요.</p>
        </section>

        <nav className="guide-toc" aria-label="목차">
          {TOPICS.map((topic) => (
            <a
              key={topic.id}
              href={`#${topic.id}`}
              style={{ '--accent': topic.accent } as CSSProperties}
              onClick={(event) => jumpTo(event, topic.id)}
            >
              {topic.title}
            </a>
          ))}
        </nav>

        <main className="guide-topics">
          {TOPICS.map((topic, index) => (
            <article key={topic.id} id={topic.id} style={{ '--accent': topic.accent } as CSSProperties}>
              <h2>
                <span className="number">{index + 1}</span>
                {topic.title}
                {topic.appOnly && <span className="badge">안드로이드 앱</span>}
              </h2>
              {topic.body}
              {topic.appOnly && !isNative && (
                <p className="tip">{topic.webTip}</p>
              )}
            </article>
          ))}
        </main>

        <footer className="guide-end">
          <a className="primary" href="/" onClick={backToApp}>
            시작하기
          </a>
        </footer>
      </div>
    </div>
  )
}

/** 앱에서 열었으면 뒤로 돌아가고, 아니면 이 페이지를 앱으로 바꾼다. 방문 기록이 쌓여 뒤로 가기가 늘지 않게 한다. */
function backToApp(event: React.MouseEvent) {
  event.preventDefault()
  const fromApp = history.length > 1 && document.referrer.startsWith(location.origin)
  if (fromApp) history.back()
  else location.replace('/')
}

/** 목차를 눌러도 뒤로 가기 기록을 남기지 않는다. */
function jumpTo(event: React.MouseEvent, id: string) {
  event.preventDefault()
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  history.replaceState(history.state, '', `#${id}`)
}
