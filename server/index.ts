import { tidyDiary } from '../src/features/assistant/diaryText'
import { nightDiary, type StoredRow } from './diary'

export interface Env {
  DB: D1Database
  BACKUPS: KVNamespace
  /** 계정 이전의 비밀 키. 이 키로 가입하면 그때까지의 기록을 이어받는다. */
  ACCESS_KEY?: string
  /** 구글 로그인의 웹 클라이언트 ID. 앱의 VITE_GOOGLE_WEB_CLIENT_ID와 같다. 없으면 구글 로그인을 받지 않는다. */
  GOOGLE_CLIENT_ID?: string
  /** 카카오 개발자 REST 키. 없으면 이동 시간을 계산하지 않는다. */
  KAKAO_REST_KEY?: string
  AI: { run(model: string, input: object): Promise<unknown> }
}

interface Row {
  user_id?: string
  id: string
  kind: string
  data: unknown
  created_at: string
  updated_at: string
  deleted_at: string | null
}

const KINDS = ['event', 'todo', 'note', 'diary', 'talk', 'setting', 'visit']
const CHAT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
const CHAT_ROLES = ['system', 'user', 'assistant']
const MAX_MESSAGES = 20
const MAX_CHAT_LENGTH = 30_000
const MAX_REPLY_TOKENS = 300
const APP_ORIGIN = 'https://localhost'
const MAX_ROWS = 100
const MAX_BODY = 1_000_000
const CLOCK_SKEW = 60_000
const MIN_KEY_LENGTH = 32
const SESSION_DAYS = 180
const MIN_PASSWORD = 8
const MAX_PASSWORD = 200
const MAX_EMAIL = 254
// Workers의 PBKDF2가 허용하는 최대 반복 횟수다.
const PBKDF2_ROUNDS = 100_000
/** 한 곳에서 한 계정에 틀릴 수 있는 횟수. 남이 다른 곳에서 틀려도 내 로그인은 막히지 않는다. */
const LOGIN_FAILS_PER_EMAIL = 10
const LOGIN_FAILS_PER_IP = 50
/** 여러 곳에서 나눠 한 계정을 노리는 것을 막는다. */
const LOGIN_FAILS_PER_ACCOUNT = 100
const SIGNUPS_PER_IP = 10
const CHATS_PER_DAY = 500
const PLACES_PER_DAY = 500
const TALK_DAYS = 7
/** 매일 한국 시각 밤 10시 반. wrangler.jsonc의 crons와 같아야 한다. */
const DIARY_CRON = '30 13 * * *'
/** 이만큼 앱을 쓰지 않은 계정에는 일기를 쓰지 않는다. */
const DIARY_DAYS = 7
const BACKUP_DAYS = 30
const BACKUP_PAGE = 1000
const MAX_PLACE = 100
const KAKAO_TIMEOUT = 8000
/** 이만큼 가까우면 차를 탈 일이 아니다. 길찾기는 바로 앞도 한 바퀴 도는 길로 계산한다. */
const NEARBY_METERS = 500
const PLACE_RESULTS = 5
/** 근처 가게를 찾을 때 볼 거리. */
const AROUND_METERS = 3000
const GOOGLE_KEYS = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com']
/** 응답에 기한이 없을 때 구글 공개 키를 다시 받는 간격. */
const GOOGLE_KEYS_TTL = 3600_000
/** 모르는 kid로 구글 키를 다시 받는 가장 짧은 간격. */
const GOOGLE_KEYS_RETRY = 60_000

// 한 문장으로 처리해 중간에 실패해도 일부만 저장되지 않는다.
// 더 최근에 수정된 값만 받아들이고, seq는 저장할 때마다 늘어난다.
// user_id는 기기가 보낸 값이 아니라 서버가 채운 값이다.
const UPSERT = `
INSERT INTO records (user_id, id, kind, data, created_at, updated_at, deleted_at, seq)
SELECT value ->> 'user_id', value ->> 'id', value ->> 'kind', value ->> 'data', value ->> 'created_at',
  value ->> 'updated_at', value ->> 'deleted_at',
  (SELECT coalesce(max(seq), 0) FROM records) + key + 1
FROM json_each(?1) WHERE true
ON CONFLICT (user_id, id) DO UPDATE SET kind = excluded.kind, data = excluded.data,
  updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, seq = excluded.seq
WHERE excluded.updated_at > records.updated_at`

/**
 * 받아들이지 않은 행의 서버 쪽 값. 기기 시계가 늦어 더 예전 시각으로 고쳤거나 같은 시각에 다르게 고쳤을 때다.
 * 돌려주지 않으면 기기는 올렸다고 여기고, 서버 행의 seq도 그대로라 다시 내려받지 않아 기기끼리 영영 달라진다.
 */
const REJECTED = `
SELECT r.id, r.kind, r.data, r.created_at, r.updated_at, r.deleted_at, r.seq
FROM records r JOIN json_each(?1) sent ON r.id = sent.value ->> 'id'
WHERE r.user_id = ?2 AND (r.updated_at > sent.value ->> 'updated_at'
  OR (r.updated_at = sent.value ->> 'updated_at' AND r.data <> sent.value ->> 'data'))`

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') return withCors(request, new Response(null, { status: 204 }))
    try {
      return withCors(request, await route(request, url, env))
    } catch (error) {
      if (error instanceof HttpError) {
        return withCors(request, Response.json({ error: error.message }, { status: error.status }))
      }
      // 같은 이메일로 가입이나 연결이 동시에 들어오면 확인과 저장 사이에서 겹친다.
      if (String(error).includes('UNIQUE constraint failed')) {
        // 다른 곳의 버그가 이 안내 뒤에 숨지 않도록 로그는 남긴다.
        console.error(error)
        return withCors(request, Response.json({ error: '이미 쓰고 있는 계정이에요. 다시 확인해 주세요.' }, { status: 409 }))
      }
      console.error(error)
      return withCors(request, Response.json({ error: '서버 오류입니다.' }, { status: 500 }))
    }
  },

  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime)
    if (controller.cron === DIARY_CRON) return writeDiaries(env, now)
    await expireTalk(env, now)
    await backup(env, now)
    await env.DB.prepare('DELETE FROM limits WHERE slot < ?1').bind(day(new Date(now.getTime() - 86_400_000))).run()
  },
} satisfies ExportedHandler<Env>

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function route(request: Request, url: URL, env: Env): Promise<Response> {
  switch (`${request.method} ${url.pathname}`) {
    case 'POST /api/auth/signup':
      return Response.json(await signup(request, env))
    case 'POST /api/auth/login':
      return Response.json(await login(request, env))
    case 'POST /api/auth/recover':
      return Response.json(await recover(request, env))
    case 'POST /api/auth/google':
      return Response.json(await googleLogin(request, env))
  }
  const user = await authorize(request, env)
  switch (`${request.method} ${url.pathname}`) {
    case 'GET /api/server':
      return Response.json(await account(env, user))
    case 'POST /api/auth/google/link':
      return Response.json(await linkGoogle(request, user, env))
    case 'POST /api/auth/logout':
      await env.DB.prepare('DELETE FROM sessions WHERE token = ?1').bind(await hash(bearer(request))).run()
      return new Response(null, { status: 204 })
    case 'POST /api/auth/password':
      await changePassword(request, user, env)
      return new Response(null, { status: 204 })
    case 'POST /api/auth/recovery':
      return Response.json(await renewRecovery(request, user, env))
    case 'POST /api/auth/delete':
      await deleteAccount(request, user, env)
      return new Response(null, { status: 204 })
    case 'GET /api/records':
      return Response.json(await pull(url, user, env))
    case 'POST /api/records': {
      const rows = JSON.stringify((await readRows(request)).map((row) => ({ ...row, user_id: user })))
      const [, rejected] = await env.DB.batch<Row & { data: string; seq: number }>([
        env.DB.prepare(UPSERT).bind(rows),
        env.DB.prepare(REJECTED).bind(rows, user),
      ])
      return Response.json({
        rejected: rejected.results.map((row) => ({ ...row, data: JSON.parse(row.data) as unknown })),
      })
    }
    case 'POST /api/chat':
      await spend(env, `chat:${user}`, day(new Date()), CHATS_PER_DAY)
      return Response.json({ text: await chat(await readMessages(request), url.searchParams.has('precise'), env) })
    case 'POST /api/places':
      await spend(env, `place:${user}`, day(new Date()), PLACES_PER_DAY)
      return Response.json(await places(await readJson(request), env))
    case 'POST /api/travel':
      await spend(env, `place:${user}`, day(new Date()), PLACES_PER_DAY)
      return Response.json(await travel(await readJson(request), env))
    case 'GET /api/backups': {
      const { keys } = await env.BACKUPS.list({ prefix: `${user}/` })
      return Response.json(keys.map(({ name }) => name.slice(user.length + 1)))
    }
  }
  const date = url.pathname.match(/^\/api\/backups\/(\d{4}-\d{2}-\d{2})$/)?.[1]
  const saved = date && request.method === 'GET' && (await env.BACKUPS.get(`${user}/${date}`))
  if (!saved) throw new HttpError(404, '없는 주소입니다.')
  return new Response(saved, { headers: { 'Content-Type': 'application/json' } })
}

function bearer(request: Request) {
  return request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? ''
}

/** 세션 토큰의 계정. 쓰지 않은 지 SESSION_DAYS가 지나면 다시 로그인해야 한다. */
async function authorize(request: Request, env: Env): Promise<string> {
  const token = await hash(bearer(request))
  const session = await env.DB.prepare('SELECT user_id, used_at FROM sessions WHERE token = ?1')
    .bind(token)
    .first<{ user_id: string; used_at: string }>()
  const idle = session ? Date.now() - Date.parse(session.used_at) : Infinity
  if (!session || idle > SESSION_DAYS * 86_400_000) throw new HttpError(401, '다시 로그인해 주세요.')
  // 요청마다 쓰지 않도록 하루에 한 번만 고친다.
  if (idle > 86_400_000) {
    await env.DB.prepare('UPDATE sessions SET used_at = ?1 WHERE token = ?2').bind(new Date().toISOString(), token).run()
  }
  return session.user_id
}

interface Credentials {
  email: string
  password: string
  /** 계정 이전의 비밀 키. 맞으면 그 기록을 이어받는다. */
  claim: string
  /** 비밀번호를 잊었을 때 쓰는 복구 코드. */
  code: unknown
}

async function readCredentials(request: Request): Promise<Credentials> {
  const { email, password, claim, code } = ((await readJson(request)) ?? {}) as Record<string, unknown>
  const address = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (address.length > MAX_EMAIL || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    throw new HttpError(400, '이메일 형식이 잘못됐습니다.')
  }
  return { email: address, password: readPassword(password), claim: typeof claim === 'string' ? claim : '', code }
}

function readPassword(value: unknown) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD || value.length > MAX_PASSWORD) {
    throw new HttpError(400, `비밀번호는 ${MIN_PASSWORD}자 이상이어야 합니다.`)
  }
  return value
}

async function signup(request: Request, env: Env) {
  const { email, password, claim } = await readCredentials(request)
  await spend(env, `signup:${clientIp(request)}`, day(new Date()), SIGNUPS_PER_IP)
  if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?1').bind(email).first()) {
    throw new HttpError(409, '이미 가입한 이메일입니다.')
  }
  const stored = await hashPassword(password)
  const recovery = recoveryCode()
  const claimed =
    (await sameSecret(claim, env.ACCESS_KEY)) &&
    (await env.DB.prepare(
      'UPDATE users SET email = ?1, password = ?2, recovery = ?3 WHERE id = (SELECT id FROM users WHERE email IS NULL LIMIT 1) RETURNING id',
    )
      .bind(email, stored, await hash(recovery))
      .first<string>('id'))
  const user = claimed || crypto.randomUUID()
  if (!claimed) {
    await env.DB.prepare('INSERT INTO users (id, email, password, recovery) VALUES (?1, ?2, ?3, ?4)')
      .bind(user, email, stored, await hash(recovery))
      .run()
  }
  return { token: await startSession(env, user), ...(await account(env, user)), recovery }
}

/** 계정과 로그인 방법. 앱은 이것으로 비밀번호나 구글에 맞는 설정을 보여준다. */
async function account(env: Env, user: string) {
  const found = await env.DB.prepare(
    'SELECT id, email, password IS NOT NULL AS password, google IS NOT NULL AS google FROM users WHERE id = ?1',
  )
    .bind(user)
    .first<{ id: string; email: string; password: number; google: number }>()
  return found && { id: found.id, email: found.email, password: found.password === 1, google: found.google === 1 }
}

/**
 * 구글로 로그인하거나 가입한다. 같은 이메일로 비밀번호 계정이 있으면 받지 않는다.
 * 이메일 인증 없이 남의 주소로 먼저 가입한 사람이 그 주소 주인의 기록을 보지 못하게,
 * 연결은 비밀번호로 로그인한 뒤 설정에서 한다.
 */
async function googleLogin(request: Request, env: Env) {
  const { credential } = ((await readJson(request)) ?? {}) as Record<string, unknown>
  const google = await verifyGoogle(credential, env)
  const found = await env.DB.prepare('SELECT id FROM users WHERE google = ?1').bind(google.sub).first<string>('id')
  if (found) return { token: await startSession(env, found), ...(await account(env, found)) }
  if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?1').bind(google.email).first()) {
    throw new HttpError(409, '이 이메일로 가입한 계정이 있어요. 이메일로 로그인한 뒤 설정에서 구글 계정을 연결해 주세요.')
  }
  await spend(env, `signup:${clientIp(request)}`, day(new Date()), SIGNUPS_PER_IP)
  const user = crypto.randomUUID()
  await env.DB.prepare('INSERT INTO users (id, email, google) VALUES (?1, ?2, ?3)').bind(user, google.email, google.sub).run()
  return { token: await startSession(env, user), ...(await account(env, user)) }
}

/**
 * 로그인한 계정에 구글 계정을 이어 다음부터 구글로도 로그인하게 한다.
 * 세션만 훔친 사람이 자기 구글을 이어 계속 들어오지 못하게 비밀번호를 다시 확인하고, 이미 이은 구글은 바꾸지 않는다.
 */
async function linkGoogle(request: Request, user: string, env: Env) {
  const { credential, password } = ((await readJson(request)) ?? {}) as Record<string, unknown>
  await confirmPassword(password, user, env)
  const google = await verifyGoogle(credential, env)
  const current = await env.DB.prepare('SELECT google FROM users WHERE id = ?1').bind(user).first<string | null>('google')
  if (current && current !== google.sub) throw new HttpError(409, '이미 다른 구글 계정이 연결돼 있어요.')
  const owner = await env.DB.prepare('SELECT id FROM users WHERE google = ?1').bind(google.sub).first<string>('id')
  if (owner && owner !== user) throw new HttpError(409, '이 구글 계정은 다른 계정에 연결돼 있어요.')
  await env.DB.prepare('UPDATE users SET google = ?1 WHERE id = ?2').bind(google.sub, user).run()
  return account(env, user)
}

interface GoogleKey extends JsonWebKey {
  kid: string
}

let googleKeys: { keys: GoogleKey[]; at: number; until: number } | null = null

/** 기억한 구글 공개 키를 잊는다. 테스트가 키를 바꿀 때 쓴다. */
export function forgetGoogleKeys() {
  googleKeys = null
}

/** 구글 공개 키. 응답의 max-age 동안 같은 isolate에서 다시 쓴다. */
async function fetchGoogleKeys(refresh = false) {
  // 없는 kid를 넣은 토큰을 계속 보내도 구글에 매번 묻지 않게, 새로 받는 것은 잠깐에 한 번만 한다.
  const fresh = googleKeys && googleKeys.until > Date.now()
  const justFetched = googleKeys && Date.now() - googleKeys.at < GOOGLE_KEYS_RETRY
  if (googleKeys && (refresh ? justFetched : fresh)) return googleKeys.keys
  const response = await fetch(GOOGLE_KEYS).catch(() => null)
  if (!response?.ok) throw new HttpError(502, '지금은 구글 로그인을 확인하지 못합니다.')
  const maxAge = Number(response.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1])
  const { keys } = (await response.json()) as { keys: GoogleKey[] }
  googleKeys = { keys, at: Date.now(), until: Date.now() + (maxAge > 0 ? maxAge * 1000 : GOOGLE_KEYS_TTL) }
  return keys
}

/** 구글이 서명한 ID 토큰인지, 이 앱에 준 것인지 확인하고 계정 id와 이메일을 꺼낸다. */
async function verifyGoogle(credential: unknown, env: Env): Promise<{ sub: string; email: string }> {
  if (!env.GOOGLE_CLIENT_ID) throw new HttpError(503, '서버에 구글 로그인이 설정되지 않았습니다.')
  const invalid = new HttpError(401, '구글 로그인을 확인하지 못했어요. 다시 해 주세요.')
  const parts = typeof credential === 'string' ? credential.split('.') : []
  if (parts.length !== 3) throw invalid
  let header: { alg?: string; kid?: string }
  let claims: Record<string, unknown>
  try {
    header = JSON.parse(new TextDecoder().decode(fromBase64url(parts[0])))
    claims = JSON.parse(new TextDecoder().decode(fromBase64url(parts[1])))
  } catch {
    throw invalid
  }
  if (header.alg !== 'RS256') throw invalid
  let signature: Uint8Array
  try {
    signature = fromBase64url(parts[2])
  } catch {
    throw invalid
  }
  // 구글이 키를 바꾼 직후라면 한 번 새로 받는다.
  const jwk =
    (await fetchGoogleKeys()).find(({ kid }) => kid === header.kid) ??
    (await fetchGoogleKeys(true)).find(({ kid }) => kid === header.kid)
  if (!jwk) throw invalid
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, signed))) throw invalid

  const now = Date.now()
  const valid =
    GOOGLE_ISSUERS.includes(String(claims.iss)) &&
    claims.aud === env.GOOGLE_CLIENT_ID &&
    typeof claims.exp === 'number' &&
    claims.exp * 1000 > now - CLOCK_SKEW &&
    typeof claims.sub === 'string' &&
    typeof claims.email === 'string' &&
    // 구글이 주인을 확인한 주소만 받는다.
    (claims.email_verified === true || claims.email_verified === 'true')
  if (!valid) throw invalid
  return { sub: claims.sub as string, email: (claims.email as string).toLowerCase() }
}

/** 헷갈리는 글자(0, O, 1, I)를 뺀 16자. 80비트라 해시만 둬도 맞혀볼 수 없다. */
function recoveryCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const code = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => letters[byte % letters.length]).join('')
  return code.match(/.{4}/g)!.join('-')
}

function readRecoveryCode(value: unknown) {
  const code = typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
  return code.length === 16 ? code.match(/.{4}/g)!.join('-') : ''
}

/** 복구 코드로 새 비밀번호를 정한다. 쓴 코드는 바꾸고 모든 기기를 로그아웃시킨다. */
async function recover(request: Request, env: Env) {
  const { email, password, code } = await readCredentials(request)
  const succeeded = await holdAttempt(env, request, 'recover', email)
  const found = await env.DB.prepare('SELECT id, recovery FROM users WHERE email = ?1')
    .bind(email)
    .first<{ id: string; recovery: string | null }>()
  const given = readRecoveryCode(code)
  const encoder = new TextEncoder()
  if (!found?.recovery || !given || !sameBytes(encoder.encode(await hash(given)), encoder.encode(found.recovery))) {
    throw new HttpError(401, '이메일이나 복구 코드가 맞지 않습니다.')
  }
  await succeeded()
  const recovery = recoveryCode()
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password = ?1, recovery = ?2 WHERE id = ?3').bind(
      await hashPassword(password),
      await hash(recovery),
      found.id,
    ),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(found.id),
  ])
  return { token: await startSession(env, found.id), ...(await account(env, found.id)), recovery }
}

/** 복구 코드를 새로 받는다. 이전 코드는 더 쓸 수 없다. */
async function renewRecovery(request: Request, user: string, env: Env) {
  const { password } = ((await readJson(request)) ?? {}) as Record<string, unknown>
  await confirmPassword(password, user, env)
  const recovery = recoveryCode()
  await env.DB.prepare('UPDATE users SET recovery = ?1 WHERE id = ?2').bind(await hash(recovery), user).run()
  return { recovery }
}

async function login(request: Request, env: Env) {
  const { email, password } = await readCredentials(request)
  const succeeded = await holdAttempt(env, request, 'login', email)
  const found = await env.DB.prepare('SELECT id, password FROM users WHERE email = ?1')
    .bind(email)
    .first<{ id: string; password: string | null }>()
  // 없는 이메일이나 구글로만 가입한 계정도 같은 시간이 걸리게 한다. 이때 비교한 결과는 쓰지 않는다.
  const valid = await verifyPassword(password, found?.password ?? (await hashPassword(password)))
  if (!found?.password || !valid) throw new HttpError(401, '이메일이나 비밀번호가 맞지 않습니다.')
  await succeeded()
  return { token: await startSession(env, found.id), ...(await account(env, found.id)) }
}

async function confirmPassword(password: unknown, user: string, env: Env) {
  const stored = await env.DB.prepare('SELECT password FROM users WHERE id = ?1').bind(user).first<string>('password')
  if (typeof password !== 'string' || !stored || !(await verifyPassword(password, stored))) {
    throw new HttpError(403, '비밀번호가 맞지 않습니다.')
  }
}

/** 이 기기의 로그인만 남기고 다른 기기는 다시 로그인하게 한다. */
async function changePassword(request: Request, user: string, env: Env) {
  const { password, next } = ((await readJson(request)) ?? {}) as Record<string, unknown>
  await confirmPassword(password, user, env)
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password = ?1 WHERE id = ?2').bind(await hashPassword(readPassword(next)), user),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND token <> ?2').bind(user, await hash(bearer(request))),
  ])
}

/** 기록, 이력, 백업까지 모두 지운다. 구글로만 가입한 계정은 구글로 다시 확인한다. */
async function deleteAccount(request: Request, user: string, env: Env) {
  const { password, credential } = ((await readJson(request)) ?? {}) as Record<string, unknown>
  if (credential === undefined) await confirmPassword(password, user, env)
  else {
    const { sub } = await verifyGoogle(credential, env)
    const linked = await env.DB.prepare('SELECT google FROM users WHERE id = ?1').bind(user).first<string>('google')
    if (sub !== linked) throw new HttpError(403, '이 계정에 연결된 구글 계정이 아니에요.')
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM records WHERE user_id = ?1').bind(user),
    env.DB.prepare('DELETE FROM record_history WHERE user_id = ?1').bind(user),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user),
    env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(user),
  ])
  const { keys } = await env.BACKUPS.list({ prefix: `${user}/` })
  await Promise.all(keys.map(({ name }) => env.BACKUPS.delete(name)))
}

async function startSession(env: Env, user: string) {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)))
  await env.DB.prepare('INSERT INTO sessions (token, user_id, used_at) VALUES (?1, ?2, ?3)')
    .bind(await hash(token), user, new Date().toISOString())
    .run()
  return token
}

function clientIp(request: Request) {
  return request.headers.get('CF-Connecting-IP') ?? ''
}

function day(date: Date) {
  return date.toISOString().slice(0, 10)
}

/**
 * 로그인이나 복구를 해 보기 전에 실패 한 번으로 먼저 센다. 확인과 기록 사이에 비밀번호 계산이 끼어
 * 동시에 보낸 요청이 모두 한도를 통과하지 않게 한다. 맞으면 돌려받는 함수로 센 것을 되돌린다.
 */
async function holdAttempt(env: Env, request: Request, kind: 'login' | 'recover', email: string) {
  const hour = new Date().toISOString().slice(0, 13)
  const ip = clientIp(request)
  const counters: [string, number][] = [
    [`${kind}:${email}:${ip}`, LOGIN_FAILS_PER_EMAIL],
    [`login-ip:${ip}`, LOGIN_FAILS_PER_IP],
    [`${kind}:${email}`, LOGIN_FAILS_PER_ACCOUNT],
  ]
  for (const [name, limit] of counters) {
    const used = await env.DB.prepare(
      'INSERT INTO limits (name, slot, count) VALUES (?1, ?2, 1) ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count',
    )
      .bind(name, hour)
      .first<number>('count')
    if ((used ?? 0) > limit) throw new HttpError(429, '시도가 너무 많습니다. 잠시 뒤에 다시 해 주세요.')
  }
  return async () => {
    await env.DB.batch(
      counters.map(([name]) =>
        env.DB.prepare('UPDATE limits SET count = count - 1 WHERE name = ?1 AND slot = ?2 AND count > 0').bind(name, hour),
      ),
    )
  }
}

/** 한 번 쓴 것으로 세고, 한도를 넘으면 막는다. */
async function spend(env: Env, name: string, slot: string, limit: number) {
  const used = await env.DB.prepare(
    'INSERT INTO limits (name, slot, count) VALUES (?1, ?2, 1) ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count',
  )
    .bind(name, slot)
    .first<number>('count')
  if ((used ?? 0) > limit) throw new HttpError(429, '오늘 쓸 수 있는 양을 넘었습니다. 내일 다시 해 주세요.')
}

async function hashPassword(password: string, salt = crypto.getRandomValues(new Uint8Array(16)), rounds = PBKDF2_ROUNDS) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256)
  return `pbkdf2-sha256$${rounds}$${base64url(salt)}$${base64url(new Uint8Array(bits))}`
}

async function verifyPassword(password: string, stored: string) {
  const [, rounds, salt] = stored.split('$')
  const computed = await hashPassword(password, fromBase64url(salt), Number(rounds))
  return sameBytes(new TextEncoder().encode(computed), new TextEncoder().encode(stored))
}

async function sameSecret(given: string, secret = '') {
  if (secret.length < MIN_KEY_LENGTH || !given) return false
  const [left, right] = await Promise.all([digest(given), digest(secret)])
  return sameBytes(left, right)
}

function sameBytes(left: Uint8Array, right: Uint8Array) {
  return left.length === right.length && !left.reduce((difference, byte, index) => difference | (byte ^ right[index]), 0)
}

async function hash(text: string) {
  return [...(await digest(text))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function digest(text: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(text: string) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
}

async function pull(url: URL, user: string, env: Env) {
  const after = Number(url.searchParams.get('after') ?? 0)
  if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'after 값이 잘못됐습니다.')
  const { results } = await env.DB.prepare(
    'SELECT id, kind, data, created_at, updated_at, deleted_at, seq FROM records WHERE user_id = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3',
  )
    .bind(user, after, MAX_ROWS)
    .all<Row & { data: string; seq: number }>()
  return results.map((row) => ({ ...row, data: JSON.parse(row.data) as unknown }))
}

interface Message {
  role: string
  content: string
}

async function readMessages(request: Request): Promise<Message[]> {
  const messages = await readJson(request)
  const valid =
    Array.isArray(messages) &&
    messages.length > 0 &&
    messages.length <= MAX_MESSAGES &&
    messages.every((item) => CHAT_ROLES.includes(item?.role) && typeof item.content === 'string')
  if (!valid) throw new HttpError(400, '대화 형식이 잘못됐습니다.')
  const list = (messages as Message[]).map(({ role, content }) => ({ role, content }))
  if (list.reduce((sum, { content }) => sum + content.length, 0) > MAX_CHAT_LENGTH) {
    throw new HttpError(413, '대화가 너무 깁니다.')
  }
  return list
}

async function chat(messages: Message[], precise: boolean, env: Env): Promise<string> {
  const reply = (await env.AI.run(CHAT_MODEL, {
    messages,
    max_tokens: MAX_REPLY_TOKENS,
    temperature: precise ? 0 : 0.6,
    chat_template_kwargs: { enable_thinking: false },
  }).catch((error: unknown) => {
    console.error(error)
    return null
  })) as { choices?: { message?: { content?: string | null } }[] } | null
  const text = reply?.choices?.[0]?.message?.content?.trim()
  if (!text) throw new HttpError(502, '지금은 AI가 답하지 못합니다.')
  return text
}

interface Coords {
  latitude: number
  longitude: number
}

function readCoords(value: unknown): Coords | null {
  const { latitude, longitude } = (value ?? {}) as { latitude?: unknown; longitude?: unknown }
  const coords = { latitude: Number(latitude), longitude: Number(longitude) }
  return value && Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude) ? coords : null
}

function readPlace(value: unknown) {
  const place = typeof value === 'string' ? value.trim() : ''
  return place.length <= MAX_PLACE ? place : ''
}

/** 카카오 API. 키는 서버에만 둔다. */
async function kakao<T>(env: Env, url: string): Promise<T> {
  if (!env.KAKAO_REST_KEY) throw new HttpError(503, '서버에 길찾기 키가 설정되지 않았습니다.')
  const response = await fetch(url, {
    headers: { Authorization: `KakaoAK ${env.KAKAO_REST_KEY}` },
    signal: AbortSignal.timeout(KAKAO_TIMEOUT),
  }).catch(() => null)
  if (!response?.ok) {
    console.error('kakao', response?.status, await response?.text().catch(() => ''))
    throw new HttpError(502, '지금은 길찾기를 하지 못합니다.')
  }
  return (await response.json()) as T
}

interface KakaoPlace {
  place_name: string
  place_url?: string
  road_address_name: string
  address_name: string
  x: string
  y: string
}

/** 장소 이름으로 찾은 후보. near가 있으면 가까운 곳이 먼저 나온다. around면 near 둘레에서만 가까운 순으로 찾는다. */
async function searchPlaces(env: Env, query: string, near: Coords | null, size: number, around = false) {
  const search = new URLSearchParams({ query, size: String(size) })
  if (near) {
    search.set('x', String(near.longitude))
    search.set('y', String(near.latitude))
    if (around) {
      search.set('radius', String(AROUND_METERS))
      search.set('sort', 'distance')
    }
  }
  const { documents } = await kakao<{ documents: KakaoPlace[] }>(
    env,
    `https://dapi.kakao.com/v2/local/search/keyword.json?${search}`,
  )
  return documents.map((found) => ({
    name: found.place_name,
    address: found.road_address_name || found.address_name,
    latitude: Number(found.y),
    longitude: Number(found.x),
    // 카카오맵의 가게 페이지. 리뷰와 영업시간, 길찾기를 거기서 본다.
    ...(found.place_url?.startsWith('http') ? { url: found.place_url.replace(/^http:/, 'https:') } : {}),
  }))
}

/** 일정에 넣을 장소를 고르거나, 대화에서 근처 가게를 찾도록 후보를 준다. */
async function places(body: unknown, env: Env) {
  const { query, near, around } = (body ?? {}) as { query?: unknown; near?: unknown; around?: unknown }
  const place = readPlace(query)
  if (!place) throw new HttpError(400, '찾을 장소가 필요합니다.')
  return searchPlaces(env, place, readCoords(near), PLACE_RESULTS, around === true)
}

/** 지금 자리에서 장소까지 차로 걸리는 시간. 고른 장소면 at에 좌표가 있다. */
async function travel(body: unknown, env: Env) {
  const { from: origin, to, at } = (body ?? {}) as { from?: unknown; to?: unknown; at?: unknown }
  const from = readCoords(origin)
  const place = readPlace(to)
  if (!from || !place) throw new HttpError(400, '길찾기 형식이 잘못됐습니다.')

  // 이름만 있으면 같은 이름 가운데 가까운 곳이 맞을 가능성이 크다.
  const found = readCoords(at)
    ? { name: place, ...readCoords(at)! }
    : (await searchPlaces(env, place, from, 1))[0]
  if (!found) throw new HttpError(404, '장소를 찾지 못했습니다.')
  if (meters(from.latitude, from.longitude, found.latitude, found.longitude) < NEARBY_METERS) {
    return { place: found.name, minutes: 0 }
  }

  const route = new URLSearchParams({
    origin: `${from.longitude},${from.latitude}`,
    destination: `${found.longitude},${found.latitude}`,
  })
  const { routes } = await kakao<{ routes: { result_code: number; summary?: { duration: number } }[] }>(
    env,
    `https://apis-navi.kakaomobility.com/v1/directions?${route}`,
  )
  const [best] = routes
  // 104는 출발지와 도착지가 너무 가까울 때다.
  if (best?.result_code === 104) return { place: found.name, minutes: 0 }
  if (best?.result_code !== 0 || !best.summary) throw new HttpError(404, '길을 찾지 못했습니다.')
  return { place: found.name, minutes: Math.ceil(best.summary.duration / 60) }
}

/** 두 좌표 사이의 직선거리. */
function meters(fromLatitude: number, fromLongitude: number, toLatitude: number, toLongitude: number) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const a =
    Math.sin(radians(toLatitude - fromLatitude) / 2) ** 2 +
    Math.cos(radians(fromLatitude)) * Math.cos(radians(toLatitude)) * Math.sin(radians(toLongitude - fromLongitude) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a))
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text()
  if (text.length > MAX_BODY) throw new HttpError(413, '한 번에 보낼 수 있는 양을 넘었습니다.')
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function readRows(request: Request): Promise<Row[]> {
  const rows = await readJson(request)
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw new HttpError(400, '기록 형식이 잘못됐습니다.')
  return rows.map(normalize)
}

function normalize(row: Partial<Row> | null): Row {
  const valid =
    typeof row?.id === 'string' &&
    row.id.length > 0 &&
    row.id.length <= 100 &&
    KINDS.includes(row.kind ?? '') &&
    typeof row.data === 'object' &&
    row.data !== null
  if (!valid) throw new HttpError(400, '기록 형식이 잘못됐습니다.')

  const latest = new Date(Date.now() + CLOCK_SKEW).toISOString()
  const updatedAt = timestamp(row.updated_at)
  return {
    id: row.id!,
    kind: row.kind!,
    data: row.data,
    created_at: timestamp(row.created_at),
    // 시계가 앞선 기기가 계속 이기지 않게 한다.
    updated_at: updatedAt < latest ? updatedAt : latest,
    deleted_at: row.deleted_at ? timestamp(row.deleted_at) : null,
  }
}

/** 문자열로 비교할 수 있게 같은 형식으로 맞춘다. */
function timestamp(value: unknown) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  if (!(time >= 0 && time < Date.UTC(9999, 0))) throw new HttpError(400, '시각 형식이 잘못됐습니다.')
  return new Date(time).toISOString()
}

/** 오래된 대화의 내용을 지운다. 빈 행은 다른 기기에 알리기 위해 둔다. */
async function expireTalk(env: Env, now: Date) {
  const oldest = new Date(now.getTime() - TALK_DAYS * 86_400_000).toISOString()
  const { results } = await env.DB.prepare(
    "SELECT user_id, id, kind, created_at FROM records WHERE kind = 'talk' AND deleted_at IS NULL AND created_at < ?1",
  )
    .bind(oldest)
    .all<Pick<Row, 'user_id' | 'id' | 'kind' | 'created_at'>>()
  if (!results.length) return
  const at = now.toISOString()
  const rows = results.map((row) => ({ ...row, data: { purged: true }, updated_at: at, deleted_at: at }))
  await env.DB.prepare(UPSERT).bind(JSON.stringify(rows)).run()
}

/**
 * 앱을 열지 않은 날에도 일기가 남도록, 최근에 앱을 쓴 계정 중 오늘 일기가 없는 계정에 일기를 쓴다.
 * AI가 답하지 못하면 정해진 글을 남기고, 앱을 열면 대화를 담아 다시 쓴다.
 */
async function writeDiaries(env: Env, now: Date) {
  const since = new Date(now.getTime() - DIARY_DAYS * 86_400_000).toISOString()
  const { results: users } = await env.DB.prepare('SELECT DISTINCT user_id FROM sessions WHERE used_at >= ?1')
    .bind(since)
    .all<{ user_id: string }>()
  for (const { user_id } of users) {
    try {
      const { results } = await env.DB.prepare(
        "SELECT id, kind, data, created_at, deleted_at FROM records WHERE user_id = ?1 AND deleted_at IS NULL AND kind <> 'visit'",
      )
        .bind(user_id)
        .all<StoredRow & { data: string }>()
      const night = nightDiary(results.map((row) => ({ ...row, data: JSON.parse(row.data) as unknown })), now)
      if (!night) continue
      const body = tidyDiary(await chat(night.messages, false, env).catch(() => ''))
      const data = body
        ? { date: night.date, body, written: { until: night.until, rule: night.rule } }
        : { date: night.date, body: night.rule }
      const at = new Date().toISOString()
      const row = { user_id, id: night.id, kind: 'diary', data, created_at: at, updated_at: at, deleted_at: null }
      await env.DB.prepare(UPSERT).bind(JSON.stringify([row])).run()
    } catch (error) {
      // 한 계정이 실패해도 다른 계정의 일기는 쓴다.
      console.error(error)
    }
  }
}

/**
 * 최근에 앱을 쓴 계정마다 앱의 "백업 가져오기"로 바로 읽을 수 있는 형식으로 저장한다.
 * 세션의 사용 시각은 하루에 한 번 고치므로 이틀을 본다. 계정을 차례로 이어 읽어 계정 수만큼 쿼리하지 않는다.
 */
async function backup(env: Env, now: Date) {
  const since = new Date(now.getTime() - 2 * 86_400_000).toISOString()
  const exportedAt = now.toISOString()
  let user = ''
  let records: unknown[] = []
  const save = async () => {
    if (!user) return
    await env.BACKUPS.put(`${user}/${day(now)}`, JSON.stringify({ version: 1, exportedAt, account: user, records }), {
      expirationTtl: BACKUP_DAYS * 86_400,
    })
  }
  for (let after = { user: '', seq: 0 }; ; ) {
    const { results } = await env.DB.prepare(
      `SELECT * FROM records
      WHERE user_id IN (SELECT user_id FROM sessions WHERE used_at >= ?1) AND (user_id, seq) > (?2, ?3)
      ORDER BY user_id, seq LIMIT ?4`,
    )
      .bind(since, after.user, after.seq, BACKUP_PAGE)
      .all<Row & { user_id: string; data: string; seq: number }>()
    for (const row of results) {
      if (row.user_id !== user) {
        await save()
        user = row.user_id
        records = []
      }
      records.push({
        id: row.id,
        kind: row.kind,
        data: JSON.parse(row.data),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at,
      })
      after = { user: row.user_id, seq: row.seq }
    }
    if (results.length < BACKUP_PAGE) break
  }
  await save()
}

function withCors(request: Request, response: Response) {
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store')
  headers.set('Vary', 'Origin')
  if (request.headers.get('Origin') === APP_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', APP_ORIGIN)
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    headers.set('Access-Control-Allow-Methods', 'GET, POST')
    headers.set('Access-Control-Max-Age', '86400')
  }
  return new Response(response.body, { status: response.status, headers })
}
