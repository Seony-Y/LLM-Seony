import { database } from './db'
import { notifyRecords } from './recordStore'
import type { AssistantRecord } from './types'

export interface RemoteRow {
  id: string
  kind: AssistantRecord['kind']
  data: unknown
  created_at: string
  updated_at: string
  deleted_at: string | null
  seq: number
}

export interface RemoteRecords {
  /** 서버가 받아들이지 않은 행은 서버 쪽 값을 돌려준다. 예전 서버는 아무것도 돌려주지 않는다. */
  push(rows: Omit<RemoteRow, 'seq'>[]): Promise<RemoteRow[] | void>
  /** seq 순서로 한 쪽씩 준다. 더 없으면 빈 배열이다. */
  pull(afterSeq: number): Promise<RemoteRow[]>
}

const PUSH_ROWS = 100
/**
 * 한 번에 올리는 양. 서버는 글자 수 100만, D1은 바인딩 하나에 2MB까지 받는데 한글은 UTF-8로 3바이트라,
 * 행 수만으로 나누면 긴 일기나 대화가 모인 묶음이 한도를 넘어 같은 묶음에서 계속 실패한다.
 */
const PUSH_BYTES = 400_000
/**
 * 로그아웃한 기기의 serverId. 로그아웃한 뒤 늦게 도착한 대화 답이나 동기화가 기록을 남겨도
 * 다음 로그인 때 "계정 없이 쓰던 기록"으로 보지 않고 지워, 다른 계정으로 올라가지 않게 한다.
 */
const SIGNED_OUT = 'signed-out'

/**
 * 로그인할 때 부른다. 계정 없이 쓰던 기록은 이 계정으로 올리고,
 * 다른 계정이 쓰던 기록이 남아 있으면 섞이지 않게 지운다.
 * serverId는 계정 이전에는 서버 DB의 id였고, 그 기록을 이어받은 계정은 같은 id를 쓴다.
 */
export async function linkAccount(userId: string): Promise<void> {
  const transaction = (await database).transaction(['records', 'meta'], 'readwrite')
  const records = transaction.objectStore('records')
  const meta = transaction.objectStore('meta')
  const previous = await meta.get('serverId')
  if (previous !== userId) {
    if (previous) await records.clear()
    for (const record of await records.getAll()) await records.put({ ...record, dirty: 1 })
    await meta.delete('cursor')
    await meta.delete('lastSyncedAt')
    await meta.put(userId, 'serverId')
  }
  await transaction.done
  notifyRecords()
}

/** 서버로 아직 보내지 못한 기록 수. */
export async function countUnsent(): Promise<number> {
  return (await database).countFromIndex('records', 'dirty', 1)
}

/** 로그아웃하면 이 계정의 기록을 기기에서 지운다. */
export async function forgetAccount(): Promise<void> {
  const transaction = (await database).transaction(['records', 'meta'], 'readwrite')
  await transaction.objectStore('records').clear()
  const meta = transaction.objectStore('meta')
  for (const key of ['cursor', 'lastSyncedAt', 'accessKey', 'email', 'expiredEmail']) await meta.delete(key)
  await meta.put(SIGNED_OUT, 'serverId')
  await transaction.done
  notifyRecords()
}

/** 기기에 먼저 저장된 변경을 올리고, 서버의 변경을 내려받는다. 나중에 수정된 값이 남는다. */
export async function syncRecords(remote: RemoteRecords, userId: string): Promise<void> {
  const db = await database
  if ((await db.get('meta', 'serverId')) !== userId) {
    throw new Error('로그인한 계정과 기기의 기록이 다릅니다. 다시 로그인해 주세요.')
  }

  const pending = await db.getAllFromIndex('records', 'dirty', 1)
  for (const batch of batches(pending)) {
    const rejected = await remote.push(
      batch.map((record) => ({
        id: record.id,
        kind: record.kind,
        data: record.data,
        created_at: record.createdAt,
        updated_at: record.updatedAt,
        deleted_at: record.deletedAt,
      })),
    )
    const server = new Map((rejected ?? []).map((row) => [row.id, row]))
    const transaction = db.transaction('records', 'readwrite')
    for (const sent of batch) {
      const current = await transaction.store.get(sent.id)
      // 올리는 동안 다시 수정됐다면 다음 동기화에서 올린다.
      if (current?.updatedAt !== sent.updatedAt) continue
      // 서버가 더 나중 값을 갖고 있어 받아들이지 않았으면 서버 값에 맞춘다.
      const kept = server.get(sent.id)
      await transaction.store.put(kept ? fromRow(kept) : { ...current, dirty: 0 })
    }
    await transaction.done
  }

  let cursor = Number((await db.get('meta', 'cursor')) ?? 0)
  for (;;) {
    const rows = await remote.pull(cursor)
    if (rows.length === 0) break
    const transaction = db.transaction(['records', 'meta'], 'readwrite')
    // 내려받는 사이 로그아웃하고 다른 계정으로 들어왔다면 앞 계정의 기록을 쓰지 않는다.
    if ((await transaction.objectStore('meta').get('serverId')) !== userId) {
      transaction.abort()
      throw new Error('로그인한 계정이 바뀌어 동기화를 멈췄어요.')
    }
    for (const row of rows) {
      const local = await transaction.objectStore('records').get(row.id)
      const keepLocal =
        local?.dirty === 1 && Date.parse(local.updatedAt) > Date.parse(row.updated_at)
      if (!keepLocal) {
        await transaction.objectStore('records').put(fromRow(row))
      }
      cursor = Math.max(cursor, row.seq)
    }
    await transaction.objectStore('meta').put(cursor, 'cursor')
    await transaction.done
  }
  await db.put('meta', new Date().toISOString(), 'lastSyncedAt')
  notifyRecords()
}

/** 서버 행을 기기 기록으로. */
function fromRow(row: RemoteRow): AssistantRecord {
  return {
    id: row.id,
    kind: row.kind,
    data: row.data,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    dirty: 0,
  } as AssistantRecord
}

/** 행 수와 바이트 수 둘 다 한도 안에 들도록 나눈다. */
function batches(records: AssistantRecord[]): AssistantRecord[][] {
  const encoder = new TextEncoder()
  const result: AssistantRecord[][] = []
  let current: AssistantRecord[] = []
  let bytes = 0
  for (const record of records) {
    const size = encoder.encode(JSON.stringify(record)).length
    if (current.length && (current.length >= PUSH_ROWS || bytes + size > PUSH_BYTES)) {
      result.push(current)
      current = []
      bytes = 0
    }
    current.push(record)
    bytes += size
  }
  if (current.length) result.push(current)
  return result
}
