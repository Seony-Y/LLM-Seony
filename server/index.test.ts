import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import worker, { forgetGoogleKeys, type Env } from './index'

// Workers처럼 UTC로 읽는다.
process.env.TZ = 'UTC'

const KEY = 'k'.repeat(40)
const PASSWORD = 'password1'
const GOOGLE_CLIENT = 'web-client.apps.googleusercontent.com'
let env: Env
let dispose: () => Promise<void>
let TOKEN: string

beforeAll(async () => {
  const proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false })
  env = { ...proxy.env, ACCESS_KEY: KEY, GOOGLE_CLIENT_ID: GOOGLE_CLIENT }
  dispose = proxy.dispose
  const files = readdirSync('server/migrations').sort()
  const source = files.map((name) => readFileSync(`server/migrations/${name}`, 'utf8')).join('\n')
  const sql = source.replace(/^--.*$/gm, '')
  // 트리거 본문의 세미콜론에서는 자르지 않는다.
  const statements = sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? []
  for (const statement of statements.map((text) => text.trim()).filter((text) => text.length > 1)) {
    await env.DB.prepare(statement).run()
  }
  TOKEN = (await signup('me@example.com')).token
}, 60_000)

afterAll(() => dispose())

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM records'),
    env.DB.prepare('DELETE FROM record_history'),
    env.DB.prepare('DELETE FROM limits'),
  ])
})

async function auth(path: 'signup' | 'login' | 'recover', body: object) {
  const response = await call(`auth/${path}`, { method: 'POST', body: JSON.stringify(body) }, '')
  return { status: response.status, ...((await response.json()) as { token: string; id: string; error?: string }) }
}

function signup(email: string, extra: object = {}) {
  return auth('signup', { email, password: PASSWORD, ...extra })
}

function call(path: string, init: RequestInit = {}, key = TOKEN, current = env) {
  const request = new Request(`https://server/api/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, ...init.headers },
  })
  return worker.fetch(request as never, current) as unknown as Promise<Response>
}

function push(...rows: object[]) {
  return pushAs(TOKEN, ...rows)
}

function pushAs(token: string, ...rows: object[]) {
  return call('records', { method: 'POST', body: JSON.stringify(rows) }, token)
}

async function pull(after = 0, token = TOKEN) {
  const response = await call(`records?after=${after}`, {}, token)
  return (await response.json()) as { id: string; data: { t: string }; seq: number; updated_at: string }[]
}

const row = (id: string, t: string, updated_at: string) => ({
  id,
  kind: 'todo',
  data: { t },
  created_at: '2026-01-01T00:00:00Z',
  updated_at,
  deleted_at: null,
})

test('로그인하지 않았거나 토큰이 틀리면 막는다', async () => {
  expect((await call('records', {}, '')).status).toBe(401)
  expect((await call('records', {}, 'wrong')).status).toBe(401)
  expect((await call('backups', {}, KEY)).status).toBe(401)
})

test('가입하고 로그인하며, 형식이 틀리거나 이미 있는 이메일은 받지 않는다', async () => {
  const joined = await signup(' New@Example.com ')
  expect(joined.status).toBe(200)
  expect((await signup('new@example.com')).status).toBe(409)
  expect((await signup('메일 아님')).status).toBe(400)
  expect((await auth('signup', { email: 'short@example.com', password: '1234' })).status).toBe(400)

  const logged = await auth('login', { email: 'NEW@example.com', password: PASSWORD })
  expect(logged).toMatchObject({ status: 200, id: joined.id })
  expect(await (await call('server', {}, logged.token)).json()).toEqual({ id: joined.id, email: 'new@example.com', password: true, google: false })
  expect((await auth('login', { email: 'new@example.com', password: 'wrong-password' })).status).toBe(401)
  expect((await auth('login', { email: 'nobody@example.com', password: PASSWORD })).status).toBe(401)

  expect((await call('auth/logout', { method: 'POST' }, logged.token)).status).toBe(204)
  expect((await call('server', {}, logged.token)).status).toBe(401)
  expect((await call('server', {}, joined.token)).status).toBe(200)
})

test('로그인을 계속 틀리면 잠시 막는다', async () => {
  await signup('locked@example.com')
  const attempt = (password: string) => auth('login', { email: 'locked@example.com', password })
  for (let index = 0; index < 10; index += 1) expect((await attempt('wrong-password')).status).toBe(401)
  expect((await attempt(PASSWORD)).status).toBe(429)
})

test('맞게 로그인한 것은 실패로 세지 않고, 동시에 보낸 실패도 한도 안에서만 받는다', async () => {
  await signup('busy@example.com')
  const attempt = (password: string) => auth('login', { email: 'busy@example.com', password })
  for (let index = 0; index < 12; index += 1) expect((await attempt(PASSWORD)).status).toBe(200)
  const statuses = await Promise.all(Array.from({ length: 20 }, () => attempt('wrong-password')))
  expect(statuses.filter(({ status }) => status === 401).length).toBeLessThanOrEqual(10)
})

test('복구를 틀린 것은 로그인을 막지 않는다', async () => {
  await signup('mine@example.com')
  const recover = () => auth('recover', { email: 'mine@example.com', password: 'new-password', code: 'AAAA-BBBB-CCCC-DDDD' })
  for (let index = 0; index < 10; index += 1) expect((await recover()).status).toBe(401)
  expect((await auth('login', { email: 'mine@example.com', password: PASSWORD })).status).toBe(200)
})

test('계정마다 기록이 나뉘고, 같은 id여도 서로 덮지 않는다', async () => {
  const other = (await signup('other@example.com')).token
  await push(row('settings', '내 설정', '2026-01-01T00:00:00Z'))
  await pushAs(other, row('settings', '남의 설정', '2026-02-01T00:00:00Z'))
  expect((await pull()).map(({ data }) => data.t)).toEqual(['내 설정'])
  expect((await pull(0, other)).map(({ data }) => data.t)).toEqual(['남의 설정'])
})

test('계정 이전의 비밀 키로 가입하면 그때까지의 기록을 이어받는다', async () => {
  const legacy = await env.DB.prepare('SELECT id FROM users WHERE email IS NULL').first<string>('id')
  expect(legacy).toBeTruthy()
  expect((await signup('stranger@example.com', { claim: 'x'.repeat(40) })).id).not.toBe(legacy)
  expect((await signup('owner@example.com', { claim: KEY })).id).toBe(legacy)
  // 한 번 이어받으면 더는 없다.
  expect((await signup('late@example.com', { claim: KEY })).id).not.toBe(legacy)
})

test('복구 코드로 새 비밀번호를 정하면 코드가 바뀌고 다른 기기는 로그아웃된다', async () => {
  const joined = (await signup('forgot@example.com')) as Awaited<ReturnType<typeof signup>> & { recovery: string }
  expect(joined.recovery).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/)
  const recover = (code: string, password = 'newpass12') =>
    auth('recover', { email: 'forgot@example.com', code, password }) as Promise<{ status: number; token: string; recovery: string }>

  expect((await recover('AAAA-AAAA-AAAA-AAAA')).status).toBe(401)
  // 소문자나 띄어쓰기로 적어도 받는다.
  const recovered = await recover(` ${joined.recovery.toLowerCase().replace(/-/g, ' ')} `)
  expect(recovered.status).toBe(200)
  expect(recovered.recovery).not.toBe(joined.recovery)
  expect((await call('server', {}, joined.token)).status).toBe(401)
  expect((await auth('login', { email: 'forgot@example.com', password: 'newpass12' })).status).toBe(200)
  // 쓴 코드는 다시 쓸 수 없다.
  expect((await recover(joined.recovery)).status).toBe(401)

  const renew = (password: string) =>
    call('auth/recovery', { method: 'POST', body: JSON.stringify({ password }) }, recovered.token)
  expect((await renew('wrong-password')).status).toBe(403)
  const { recovery } = (await (await renew('newpass12')).json()) as { recovery: string }
  expect((await recover(recovered.recovery)).status).toBe(401)
  expect((await recover(recovery, 'another12')).status).toBe(200)
})

test('비밀번호를 바꾸면 다른 기기는 다시 로그인해야 한다', async () => {
  const first = await signup('change@example.com')
  const second = await auth('login', { email: 'change@example.com', password: PASSWORD })
  const change = (body: object) =>
    call('auth/password', { method: 'POST', body: JSON.stringify(body) }, first.token)
  expect((await change({ password: 'wrong-password', next: 'password2' })).status).toBe(403)
  expect((await change({ password: PASSWORD, next: 'password2' })).status).toBe(204)
  expect((await call('server', {}, first.token)).status).toBe(200)
  expect((await call('server', {}, second.token)).status).toBe(401)
  expect((await auth('login', { email: 'change@example.com', password: 'password2' })).status).toBe(200)
})

test('탈퇴하면 기록과 백업까지 지운다', async () => {
  const { token, id } = await signup('leave@example.com')
  await pushAs(token, row('a', 'x', '2026-01-01T00:00:00Z'))
  await worker.scheduled({ scheduledTime: Date.now() } as never, env)
  const remove = (password: string) => call('auth/delete', { method: 'POST', body: JSON.stringify({ password }) }, token)
  expect((await remove('wrong-password')).status).toBe(403)
  expect((await remove(PASSWORD)).status).toBe(204)
  expect((await call('server', {}, token)).status).toBe(401)
  expect(await env.DB.prepare('SELECT count(*) AS n FROM records WHERE user_id = ?1').bind(id).first('n')).toBe(0)
  expect((await env.BACKUPS.list({ prefix: `${id}/` })).keys).toHaveLength(0)
  expect((await auth('login', { email: 'leave@example.com', password: PASSWORD })).status).toBe(401)
})

test('하루에 쓸 수 있는 AI 횟수를 넘으면 막는다', async () => {
  const AI = { run: async () => ({ choices: [{ message: { content: '네' } }] }) }
  const today = new Date().toISOString().slice(0, 10)
  const { id } = (await (await call('server')).json()) as { id: string }
  await env.DB.prepare('INSERT INTO limits (name, slot, count) VALUES (?1, ?2, 500)').bind(`chat:${id}`, today).run()
  const body = JSON.stringify([{ role: 'user', content: '안녕' }])
  expect((await call('chat', { method: 'POST', body }, TOKEN, { ...env, AI })).status).toBe(429)
})

test('나중 값이 이기고 이전 값은 이력에 남는다', async () => {
  const accepted = await push(row('a', '따옴표 "1"', '2026-01-01T00:00:00Z'))
  expect(accepted.status).toBe(200)
  expect(await accepted.json()).toEqual({ rejected: [] })
  const [first] = await pull()
  await push(row('a', 'v2', '2026-01-02T00:00:00.000Z'))
  // 받아들이지 않은 옛값에는 서버 쪽 값을 돌려줘 기기가 맞추게 한다.
  const stale = await push(row('a', '옛값', '2025-01-01T00:00:00Z'))
  expect(await stale.json()).toMatchObject({ rejected: [{ id: 'a', data: { t: 'v2' } }] })
  const [second] = await pull()
  expect(first.data.t).toBe('따옴표 "1"')
  expect(second).toMatchObject({ data: { t: 'v2' } })
  expect(second.seq).toBeGreaterThan(first.seq)
  expect((await env.DB.prepare('SELECT * FROM record_history').all()).results).toHaveLength(1)
})

test('휴지통에서 비운 기록은 이력까지 지운다', async () => {
  await push(row('a', '비밀', '2026-01-01T00:00:00Z'), row('b', 'x', '2026-01-01T00:00:00Z'))
  await push(row('a', '비밀2', '2026-01-02T00:00:00Z'), row('b', 'y', '2026-01-02T00:00:00Z'))
  await push({ ...row('a', '', '2026-01-03T00:00:00Z'), data: { purged: true } })
  const { results } = await env.DB.prepare('SELECT id FROM record_history').all()
  expect(results).toEqual([{ id: 'b' }])
})

test('미래 시각은 지금으로 당긴다', async () => {
  await push(row('a', 'x', '2999-01-01T00:00:00Z'))
  expect(Date.parse((await pull())[0].updated_at)).toBeLessThan(Date.now() + 120_000)
})

test('쪽을 넘겨도 빠지거나 겹치지 않는다', async () => {
  for (let page = 0; page < 3; page += 1) {
    await push(
      ...Array.from({ length: 90 }, (_, index) => row(`${page}-${index}`, 'x', '2026-01-01T00:00:00Z')),
    )
  }
  const ids: string[] = []
  for (let after = 0; ; ) {
    const rows = await pull(after)
    if (!rows.length) break
    ids.push(...rows.map(({ id }) => id))
    after = rows.at(-1)!.seq
  }
  expect(ids).toHaveLength(270)
  expect(new Set(ids).size).toBe(270)
})

test('잘못된 기록이 섞이면 하나도 저장하지 않는다', async () => {
  const good = row('a', 'x', '2026-01-01T00:00:00Z')
  expect((await push(good, { ...good, kind: 'other' })).status).toBe(400)
  expect((await push({ ...good, updated_at: '어제' })).status).toBe(400)
  expect((await call('records', { method: 'POST', body: '{' })).status).toBe(400)
  expect(await pull()).toHaveLength(0)
})

test('앱 출처에만 CORS를 연다', async () => {
  const preflight = (origin: string) => call('records', { method: 'OPTIONS', headers: { Origin: origin } })
  expect((await preflight('https://localhost')).headers.get('Access-Control-Allow-Origin')).toBe('https://localhost')
  expect((await preflight('https://evil.example')).headers.get('Access-Control-Allow-Origin')).toBeNull()
})

test('매일 계정마다 백업을 만들고 자기 것만 읽을 수 있다', async () => {
  const other = (await signup('backup@example.com')).token
  await push(row('a', 'x', '2026-01-01T00:00:00Z'))
  await pushAs(other, row('b', 'y', '2026-01-01T00:00:00Z'))
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)
  await worker.scheduled({ scheduledTime: now } as never, env)
  expect(await (await call('backups')).json()).toContain(today)
  const saved = (await (await call(`backups/${today}`)).json()) as { version: number; records: object[] }
  expect(saved.version).toBe(1)
  expect(saved.records).toEqual([
    expect.objectContaining({ id: 'a', kind: 'todo', createdAt: '2026-01-01T00:00:00.000Z' }),
  ])
  const theirs = (await (await call(`backups/${today}`, {}, other)).json()) as { records: object[] }
  expect(theirs.records).toEqual([expect.objectContaining({ id: 'b' })])
  expect((await call('backups/2020-01-01')).status).toBe(404)
})

test('대화는 로그인했을 때만 AI에게 넘긴다', async () => {
  const asked: unknown[] = []
  const AI = {
    run: async (_model: string, input: object) => {
      asked.push((input as { messages: unknown }).messages)
      return { choices: [{ message: { content: ' 안녕하세요. ' } }] }
    },
  }
  const send = (body: unknown, key = TOKEN) =>
    call('chat', { method: 'POST', body: JSON.stringify(body) }, key, { ...env, AI })
  const messages = [{ role: 'user', content: '안녕' }]

  expect(await (await send(messages)).json()).toEqual({ text: '안녕하세요.' })
  expect(asked).toEqual([messages])
  expect((await send(messages, 'x'.repeat(40))).status).toBe(401)
  expect((await send([{ role: 'tool', content: '' }])).status).toBe(400)
  expect((await send([])).status).toBe(400)
  expect((await send([{ role: 'user', content: 'a'.repeat(30_001) }])).status).toBe(413)
  expect(asked).toHaveLength(1)
})

test('AI가 실패하면 502로 알린다', async () => {
  const AI = { run: () => Promise.reject(new Error('한도 초과')) }
  const body = JSON.stringify([{ role: 'user', content: '안녕' }])
  expect((await call('chat', { method: 'POST', body }, TOKEN, { ...env, AI })).status).toBe(502)
})

test('대화는 고친 이력을 남기지 않고 7일 뒤에 지운다', async () => {
  const talk = (text: string, at: string) => ({ ...row('t', text, at), kind: 'talk', created_at: '2026-11-10T00:00:00Z' })
  await push(talk('첫 말', '2026-11-10T00:00:00Z'))
  await push(talk('다음 말', '2026-11-10T00:01:00Z'))
  const history = () => env.DB.prepare('SELECT count(*) AS n FROM record_history').first('n')
  expect(await history()).toBe(0)

  const run = (day: number) => worker.scheduled({ scheduledTime: Date.UTC(2026, 10, day) } as never, env)
  await run(16)
  expect((await pull())[0].data).toEqual({ t: '다음 말' })
  await run(18)
  expect((await pull())[0].data).toEqual({ purged: true })
  expect(await history()).toBe(0)
})

test('밤마다 앱을 열지 않은 계정의 오늘 일기를 쓰고, 이미 있으면 두며, AI가 실패하면 정해진 글을 남긴다', async () => {
  const now = Date.now()
  const date = new Date(now + 9 * 3600_000).toISOString().slice(0, 10)
  const at = new Date(now).toISOString()
  let replies = 0
  const AI = {
    run: async () => {
      replies++
      return { choices: [{ message: { content: '오늘은 조용했다. 내일은' } }] }
    },
  }
  const night = (current: Env) =>
    worker.scheduled({ scheduledTime: now, cron: '30 13 * * *' } as never, current)
  const diary = async () =>
    (await pull()).find(({ id }) => id === `diary-${date}`)?.data as unknown as Record<string, unknown> | undefined

  await push({ ...row('t', '', at), kind: 'talk', data: { turns: [{ id: '1', at, question: '안녕', reply: '네' }] } })
  await night({ ...env, AI })
  expect(await diary()).toEqual({ date, body: '오늘은 조용했다.', written: { until: at, rule: expect.any(String) } })

  const asked = replies
  await night({ ...env, AI })
  expect(replies).toBe(asked)

  await env.DB.prepare('DELETE FROM records').run()
  await night({ ...env, AI: { run: () => Promise.reject(new Error('한도 초과')) } })
  const plain = await diary()
  expect(plain?.written).toBeUndefined()
  expect(plain?.body).toContain('조용한 하루.')
})

test('이동 시간은 카카오에서 장소를 찾고 차로 걸리는 분을 준다', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    asked.push(`${new Headers(init.headers).get('Authorization')} ${url}`)
    if (url.includes('dapi.kakao.com')) {
      return Response.json({ documents: [{ place_name: '강남역 2호선', x: '127.02', y: '37.49' }] })
    }
    return Response.json({ routes: [{ result_code: 0, summary: { duration: 1830 } }] })
  })
  const send = (body: unknown, current: Env = { ...env, KAKAO_REST_KEY: 'kakao' }) =>
    call('travel', { method: 'POST', body: JSON.stringify(body) }, TOKEN, current)
  const from = { latitude: 37.5, longitude: 127 }
  try {
    expect(await (await send({ from, to: '강남역' })).json()).toEqual({ place: '강남역 2호선', minutes: 31 })
    expect(asked[0]).toMatch(/^KakaoAK kakao .*query=%EA%B0%95%EB%82%A8%EC%97%AD/)
    expect(asked[1]).toContain('destination=127.02%2C37.49')
    // 바로 앞이면 길을 찾지 않는다.
    const nearby = await send({ from: { latitude: 37.4905, longitude: 127.0205 }, to: '강남역' })
    expect(await nearby.json()).toEqual({ place: '강남역 2호선', minutes: 0 })
    expect(asked).toHaveLength(3)
    expect((await send({ from, to: '' })).status).toBe(400)
    expect((await send({ from, to: '강남역' }, env)).status).toBe(503)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('장소 후보를 주고, 고른 좌표가 있으면 다시 찾지 않고 길을 찾는다', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    if (url.includes('dapi.kakao.com')) {
      return Response.json({
        documents: [
          {
            place_name: '스타벅스 강남역점',
            place_url: 'http://place.map.kakao.com/123',
            road_address_name: '서울 강남구 강남대로 390',
            address_name: '',
            x: '127.03',
            y: '37.5',
          },
        ],
      })
    }
    return Response.json({ routes: [{ result_code: 0, summary: { duration: 600 } }] })
  })
  const current = { ...env, KAKAO_REST_KEY: 'kakao' }
  const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) }, TOKEN, current)
  try {
    expect(await (await post('places', { query: '스타벅스', near: { latitude: 37.4, longitude: 127 } })).json()).toEqual([
      {
        name: '스타벅스 강남역점',
        address: '서울 강남구 강남대로 390',
        latitude: 37.5,
        longitude: 127.03,
        url: 'https://place.map.kakao.com/123',
      },
    ])
    expect(asked[0]).toContain('x=127&y=37.4')
    expect((await post('places', { query: ' ' })).status).toBe(400)

    asked.length = 0
    await post('places', { query: '그릭요거트', near: { latitude: 37.4, longitude: 127 }, around: true })
    expect(asked[0]).toContain('radius=3000&sort=distance')

    asked.length = 0
    const from = { latitude: 37.4, longitude: 127 }
    const chosen = await post('travel', { from, to: '스타벅스 강남역점', at: { latitude: 37.5, longitude: 127.03 } })
    expect(await chosen.json()).toEqual({ place: '스타벅스 강남역점', minutes: 10 })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain('destination=127.03%2C37.5')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('출석 기록을 받는다', async () => {
  const visit = { ...row('visit-2026-11-27', 'x', '2026-11-27T01:00:00Z'), kind: 'visit', data: { date: '2026-11-27' } }
  expect((await push(visit)).status).toBe(200)
  expect((await pull())[0]).toMatchObject({ id: 'visit-2026-11-27', data: { date: '2026-11-27' } })
})

/** 구글 대신 서명한 ID 토큰과, 그 공개 키를 내주는 가짜 구글. */
let googleKeyCount = 0

async function fakeGoogle() {
  // 서버가 공개 키를 기억하므로 테스트마다 다른 키 id를 쓴다.
  const kid = `test-key-${++googleKeyCount}`
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, alg: 'RS256', use: 'sig' }
  const fetchKeys = vi.fn(async () => Response.json({ keys: [jwk] }))
  vi.stubGlobal('fetch', fetchKeys)
  forgetGoogleKeys()
  const encode = (value: object | Uint8Array) =>
    Buffer.from(value instanceof Uint8Array ? value : JSON.stringify(value)).toString('base64url')
  return async (claims: object, header: object = { alg: 'RS256', kid }) => {
    const body = {
      iss: 'https://accounts.google.com',
      aud: GOOGLE_CLIENT,
      exp: Math.floor(Date.now() / 1000) + 600,
      email_verified: true,
      ...claims,
    }
    const unsigned = `${encode(header)}.${encode(body)}`
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(unsigned))
    return `${unsigned}.${encode(new Uint8Array(signature))}`
  }
}

function google(credential: string) {
  return call('auth/google', { method: 'POST', body: JSON.stringify({ credential }) }, '')
}

test('구글로 가입하고 다시 로그인한다', async () => {
  const sign = await fakeGoogle()
  try {
    const first = await google(await sign({ sub: 'g-1', email: 'Gmail@Example.com' }))
    expect(first.status).toBe(200)
    const joined = (await first.json()) as { token: string; id: string; email: string; password: boolean; google: boolean }
    expect(joined).toMatchObject({ email: 'gmail@example.com', password: false, google: true })
    expect((await call('server', {}, joined.token)).status).toBe(200)

    // 구글에서 이메일을 바꿔도 같은 계정이다.
    const again = (await (await google(await sign({ sub: 'g-1', email: 'renamed@example.com' }))).json()) as { id: string }
    expect(again.id).toBe(joined.id)
    // 비밀번호가 없는 계정은 비밀번호로 로그인하거나 복구할 수 없다.
    expect((await auth('login', { email: 'gmail@example.com', password: PASSWORD })).status).toBe(401)
    expect((await signup('gmail@example.com')).status).toBe(409)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('구글이 서명하지 않았거나 이 앱의 토큰이 아니면 받지 않는다', async () => {
  const sign = await fakeGoogle()
  try {
    const claims = { sub: 'g-2', email: 'bad@example.com' }
    const valid = await sign(claims)
    const [header, body] = valid.split('.')
    const forged = `${header}.${Buffer.from(JSON.stringify({ ...claims, sub: 'g-1' })).toString('base64url')}.${valid.split('.')[2]}`
    expect((await google(forged)).status).toBe(401)
    expect((await google(`${header}.${body}.`)).status).toBe(401)
    expect((await google(await sign({ ...claims, aud: 'other-app' }))).status).toBe(401)
    expect((await google(await sign({ ...claims, iss: 'https://evil.example.com' }))).status).toBe(401)
    expect((await google(await sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 3600 }))).status).toBe(401)
    expect((await google(await sign({ ...claims, email_verified: false }))).status).toBe(401)
    expect((await google(await sign(claims, { alg: 'none', kid: `test-key-${googleKeyCount}` }))).status).toBe(401)
    expect((await google(await sign(claims, { alg: 'RS256', kid: 'unknown' }))).status).toBe(401)
    expect((await google('not-a-token')).status).toBe(401)
    expect((await call('auth/google', { method: 'POST', body: JSON.stringify({ credential: valid }) }, '', { ...env, GOOGLE_CLIENT_ID: undefined })).status).toBe(503)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('같은 이메일의 비밀번호 계정은 로그인한 뒤에만 구글을 잇는다', async () => {
  const sign = await fakeGoogle()
  try {
    const { token, id } = await signup('both@example.com')
    const credential = await sign({ sub: 'g-3', email: 'both@example.com' })
    // 남이 먼저 이 주소로 가입했을 수도 있으니 구글 로그인만으로는 들어가지 못한다.
    expect((await google(credential)).status).toBe(409)

    const link = (with_: string, as = token, password: string = PASSWORD) =>
      call('auth/google/link', { method: 'POST', body: JSON.stringify({ credential: with_, password }) }, as)
    // 세션만으로는 잇지 못하고 비밀번호를 다시 확인한다.
    expect((await link(credential, token, 'wrong-password')).status).toBe(403)
    const linked = await link(credential)
    expect(await linked.json()).toMatchObject({ id, password: true, google: true })
    expect(((await (await google(credential)).json()) as { id: string }).id).toBe(id)
    expect((await auth('login', { email: 'both@example.com', password: PASSWORD })).status).toBe(200)

    // 다른 계정에 이어진 구글 계정은 또 잇지 못한다.
    const other = await signup('third@example.com')
    expect((await link(credential, other.token)).status).toBe(409)
    // 이미 이은 구글을 다른 구글로 바꾸지 못한다.
    expect((await link(await sign({ sub: 'g-intruder', email: 'intruder@example.com' }))).status).toBe(409)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('구글로만 가입한 계정은 구글로 확인하고 탈퇴한다', async () => {
  const sign = await fakeGoogle()
  try {
    const { token, id } = (await (await google(await sign({ sub: 'g-4', email: 'leave-google@example.com' }))).json()) as {
      token: string
      id: string
    }
    const remove = (body: object) => call('auth/delete', { method: 'POST', body: JSON.stringify(body) }, token)
    expect((await remove({ password: PASSWORD })).status).toBe(403)
    expect((await remove({ credential: await sign({ sub: 'g-other', email: 'x@example.com' }) })).status).toBe(403)
    expect((await remove({ credential: await sign({ sub: 'g-4', email: 'leave-google@example.com' }) })).status).toBe(204)
    expect(await env.DB.prepare('SELECT count(*) AS n FROM users WHERE id = ?1').bind(id).first('n')).toBe(0)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('모르는 키로 만든 구글 토큰을 계속 보내도 구글 키는 잠깐에 한 번만 다시 받고, 깨진 서명은 401이다', async () => {
  const sign = await fakeGoogle()
  try {
    const fetchKeys = globalThis.fetch as unknown as { mock: { calls: unknown[] } }
    await google(await sign({ sub: 'g-k', email: 'k@example.com' }))
    const before = fetchKeys.mock.calls.length
    for (let index = 0; index < 5; index += 1) {
      expect((await google(await sign({ sub: 'g-k', email: 'k@example.com' }, { alg: 'RS256', kid: `unknown-${index}` }))).status).toBe(401)
    }
    expect(fetchKeys.mock.calls.length - before).toBeLessThanOrEqual(1)
    const [head, body] = (await sign({ sub: 'g-k', email: 'k@example.com' })).split('.')
    expect((await google(`${head}.${body}.***`)).status).toBe(401)
  } finally {
    vi.unstubAllGlobals()
  }
})
