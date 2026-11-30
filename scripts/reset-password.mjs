// 복구 코드까지 잃어버린 사용자의 비밀번호를 임시 비밀번호로 바꾸고 모든 기기를 로그아웃시킨다.
// npm run reset-password -- 메일주소 [--local]
import { execSync } from 'node:child_process'
import { pbkdf2Sync, randomBytes, randomInt } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// server/index.ts의 hashPassword와 같은 형식이어야 로그인된다.
const ROUNDS = 100_000
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'

const args = process.argv.slice(2)
const email = args.find((arg) => !arg.startsWith('--'))?.trim().toLowerCase() ?? ''
if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email)) {
  console.error('사용법: npm run reset-password -- 메일주소 [--local]')
  process.exit(1)
}

const password = Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
const salt = randomBytes(16)
const hash = pbkdf2Sync(password, salt, ROUNDS, 32, 'sha256')
const stored = `pbkdf2-sha256$${ROUNDS}$${salt.toString('base64url')}$${hash.toString('base64url')}`

// 셸을 거치므로 따옴표가 깨지지 않게 SQL을 파일로 넘긴다.
const folder = mkdtempSync(join(tmpdir(), 'reset-'))
const file = join(folder, 'reset.sql')
writeFileSync(
  file,
  `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = '${email}');
UPDATE users SET password = '${stored}' WHERE email = '${email}' RETURNING id;`,
)
let output
try {
  const target = args.includes('--local') ? '--local' : '--remote'
  output = execSync(`npx wrangler d1 execute DB ${target} --json --file="${file}"`, { encoding: 'utf8' })
} finally {
  rmSync(folder, { recursive: true, force: true })
}
const changed = JSON.parse(output).at(-1)?.results?.length ?? 0
if (!changed) {
  console.error(`${email}로 가입한 계정이 없습니다.`)
  process.exit(1)
}
console.log(`${email}의 임시 비밀번호: ${password}`)
console.log('로그인한 뒤 설정에서 비밀번호를 바꾸고 복구 코드를 새로 받으라고 알려주세요.')
