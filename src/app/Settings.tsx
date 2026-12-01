import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'
import { clearNotifications, exactAlarmAllowed, openExactAlarmSetting } from '../features/notify/notifications'
import { GIFTS } from '../features/bond/bond'
import { exportBackup, importBackup } from '../features/records/backup'
import { emptyTrash, saveRecord, setDeleted } from '../features/records/recordStore'
import { applyUpdate, type UpdateStatus } from '../features/update/appUpdate'
import { SETTINGS_ID, type AssistantRecord } from '../features/records/types'
import { serverConfigured } from '../features/records/serverRecords'
import { countUnsent } from '../features/records/sync'
import type { Records } from '../features/records/useRecords'
import { requestWidgetPin, updateTodoWidget, updateWidget } from '../features/widget/roomWidget'
import type { Sync } from '../features/records/useSync'
import { googleConfigured } from '../features/records/google'
import { RecoveryCode } from './AccountForm'
import { ConfirmModal } from './ConfirmModal'
import { GoogleButton } from './GoogleButton'
import { GUIDE_PATH } from './GuidePage'
import { LocalAi } from './LocalAi'
import { Preferences } from './Preferences'

interface SettingsProps {
  records: Records
  sync: Sync
  open: boolean
  updateStatus: UpdateStatus
  onClose: () => void
  /** 처음 안내를 다시 연다. */
  onOnboarding: () => void
  /** 폰 AI를 받거나 지웠을 때. */
  onLocalAi: (available: boolean) => void
}

export function Settings({ records, sync, open, updateStatus, onClose, onOnboarding, onLocalAi }: SettingsProps) {
  const { settings, bond } = records
  const dialog = useRef<HTMLDialogElement>(null)
  const [message, setMessage] = useState('')
  const [exact, setExact] = useState(true)
  const [emptying, setEmptying] = useState(false)
  const isNative = Capacitor.isNativePlatform()

  useEffect(() => {
    const check = () => void exactAlarmAllowed().then(setExact).catch(console.error)
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])

  useEffect(() => {
    const element = dialog.current
    if (!open || !element) return
    element.showModal()
    // 안드로이드의 뒤로 가기로 설정만 닫히게 한다.
    history.pushState({ settings: true }, '')
    addEventListener('popstate', onClose)
    return () => {
      removeEventListener('popstate', onClose)
      element.close()
      setEmptying(false)
      setMessage('')
      if ((history.state as { settings?: boolean } | null)?.settings) history.back()
    }
  }, [open, onClose])

  async function attempt(action: () => Promise<string | void>) {
    try {
      setMessage((await action()) ?? '')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : '처리하지 못했습니다.')
    }
  }

  /** 얻은 물건을 방에 두거나 뺀다. 바로 저장한다. */
  async function toggleGift(id: string) {
    const hidden = settings.hiddenGifts ?? []
    const next = hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id]
    await saveRecord('setting', { ...settings, hiddenGifts: next }, SETTINGS_ID)
  }

  async function restore(file: File | undefined) {
    if (file) return `${await importBackup(await file.text())}개를 되살렸습니다.`
  }

  return (
    <dialog
      className="settings-dialog"
      ref={dialog}
      aria-label="설정"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="settings">
        <header>
          <h2>설정</h2>
          <button type="button" aria-label="설정 닫기" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="bond">
          <p>
            {settings.assistantName}와 {bond.name}
            <small>
              출석 {bond.visits}일 · {bond.remaining ? `다음까지 ${bond.remaining}` : '더 가까워질 수 없어요'}
            </small>
          </p>
          <progress value={bond.progress} max={1} aria-label="친밀도" />
          <ul className="gifts" aria-label="방에 둘 물건">
            {GIFTS.map((gift, index) => {
              const owned = bond.level > index
              const shown = owned && !settings.hiddenGifts?.includes(gift.id)
              return (
                <li key={gift.id}>
                  <button
                    type="button"
                    disabled={!owned}
                    aria-pressed={owned ? shown : undefined}
                    aria-label={owned ? `${gift.name}, 방에 두기` : `${gift.name}, ${gift.levelName}가 되면 생겨요`}
                    onClick={() => attempt(() => toggleGift(gift.id))}
                  >
                    <span className="icon" aria-hidden="true">
                      {gift.icon}
                    </span>
                    {gift.name}
                    <small>{owned ? (shown ? '방에 있어요' : '넣어뒀어요') : gift.levelName}</small>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
        {open && <Preferences settings={settings} onSaved={onClose} />}
        <div className="settings-buttons">
          <button type="button" onClick={onOnboarding}>
            처음 안내 다시 보기
          </button>
          <button type="button" onClick={() => location.assign(GUIDE_PATH)}>
            사용 방법
          </button>
          {isNative && (
            <button type="button" onClick={() => attempt(requestWidgetPin)}>
              홈 화면에 위젯 추가
            </button>
          )}
          {!exact && (
            <button type="button" onClick={() => attempt(openExactAlarmSetting)}>
              알림이 늦지 않게 정확한 알람 허용
            </button>
          )}
        </div>

        {updateStatus === 'installNeeded' && <p role="alert">새 앱 설치가 필요해요.</p>}
        {updateStatus === 'downloaded' && (
          <button type="button" onClick={() => attempt(applyUpdate)}>
            새 화면 적용
          </button>
        )}

        <p role={sync.error ? 'alert' : 'status'}>{sync.error || saveStatus(sync, records.pending)}</p>
        <Account sync={sync} attempt={attempt} />
        {open && isNative && <LocalAi onChange={onLocalAi} />}

        <div className="actions">
          <button type="button" onClick={() => attempt(exportBackup)}>
            백업 내보내기
          </button>
          <label className="file">
            백업 가져오기
            <input
              type="file"
              accept="application/json,.json"
              onChange={(event) => {
                const { files } = event.target
                void attempt(() => restore(files?.[0]))
              }}
            />
          </label>
        </div>
        {message && <p role="status">{message}</p>}

        {records.trash.length > 0 && (
          <>
            <div className="trash-title">
              <h2>휴지통, 30일 동안 보여요</h2>
              <button type="button" onClick={() => setEmptying(true)}>
                비우기
              </button>
            </div>
            <ul>
              {records.trash.map((record) => (
                <li key={record.id}>
                  <div>{recordTitle(record)}</div>
                  <button type="button" onClick={() => setDeleted(record.id, false)}>
                    되살리기
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {emptying && (
        <ConfirmModal
          title="휴지통을 정말 비울까요?"
          body="다른 기기와 서버에서도 지워지고 되살릴 수 없어요."
          confirmLabel="비우기"
          onCancel={() => setEmptying(false)}
          onConfirm={() => {
            setEmptying(false)
            void attempt(async () => {
              await emptyTrash()
              return '휴지통을 비웠습니다.'
            })
          }}
        />
      )}
    </dialog>
  )
}

function saveStatus(sync: Sync, pending: number) {
  if (!sync.connected) return '이 기기에만 저장돼요'
  if (pending) return `기기에 저장됨, 서버로 보낼 것 ${pending}개`
  if (!sync.lastSyncedAt) return '서버와 맞추는 중이에요'
  const time = new Intl.DateTimeFormat('ko-KR', { timeStyle: 'short' })
  return `서버까지 저장됨, ${time.format(new Date(sync.lastSyncedAt))}`
}

function recordTitle(record: AssistantRecord) {
  if (record.kind === 'event' || record.kind === 'todo') return record.data.title
  if (record.kind === 'note' || record.kind === 'diary') return record.data.body
  if (record.kind === 'visit') return '출석'
  return record.kind === 'setting' ? '설정' : '대화'
}

interface AccountProps {
  sync: Sync
  attempt: (action: () => Promise<string | void>) => Promise<void>
}

function Account({ sync, attempt }: AccountProps) {
  // 비밀번호나 구글로 다시 확인해야 하는 일.
  const [asking, setAsking] = useState<'password' | 'recovery' | 'delete' | 'google' | null>(null)
  const [unsent, setUnsent] = useState(0)
  // 로그인은 첫 화면에서 한다. 로그아웃하면 그 화면으로 돌아간다.
  if (!serverConfigured || !sync.connected) return null
  // 서버에서 받기 전에는 비밀번호 계정으로 본다.
  const hasPassword = sync.methods?.password !== false
  const canLinkGoogle = googleConfigured && sync.methods?.google === false

  async function leave(confirm: { password: string } | { credential: string }) {
    await sync.deleteAccount(confirm)
    await forgetDevice()
    setAsking(null)
    return '탈퇴했습니다. 서버와 이 기기의 기록을 모두 지웠습니다.'
  }

  async function signOut(force: boolean) {
    if (!force) {
      await sync.sync()
      const left = await countUnsent()
      if (left) return setUnsent(left)
    }
    setUnsent(0)
    await sync.signOut()
    await forgetDevice()
    return '로그아웃했습니다. 이 기기의 기록도 지웠습니다.'
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    void attempt(async () => {
      if (asking === 'delete') return leave({ password })
      if (asking === 'recovery') {
        await sync.renewRecovery(password)
        setAsking(null)
        return
      }
      const next = String(form.get('next'))
      if (next.length < 8) throw new Error('새 비밀번호는 8자 이상으로 정해 주세요.')
      await sync.changePassword(password, next)
      setAsking(null)
      return '비밀번호를 바꿨습니다. 다른 기기는 다시 로그인해야 해요.'
    })
  }

  return (
    <>
      <p>
        {sync.email}로 로그인했어요.{sync.methods?.google && ' 구글 계정이 연결돼 있어요.'}
      </p>
      <RecoveryCode sync={sync} />
      <div className="account">
        <button type="button" onClick={() => sync.sync()}>
          지금 동기화
        </button>
        <button type="button" onClick={() => attempt(() => signOut(false))}>
          로그아웃
        </button>
        {hasPassword && (
          <>
            <button type="button" onClick={() => setAsking(asking === 'password' ? null : 'password')}>
              비밀번호 바꾸기
            </button>
            <button type="button" onClick={() => setAsking(asking === 'recovery' ? null : 'recovery')}>
              복구 코드 새로 받기
            </button>
          </>
        )}
        {canLinkGoogle && (
          <button type="button" onClick={() => setAsking(asking === 'google' ? null : 'google')}>
            구글 계정 연결
          </button>
        )}
        <button type="button" onClick={() => setAsking(asking === 'delete' ? null : 'delete')}>
          탈퇴
        </button>
      </div>
      {asking === 'google' && (
        <div className="login">
          <p>연결하면 다음부터 구글로도 이 계정에 로그인해요. 비밀번호 로그인도 그대로 써요.</p>
          <GoogleButton
            label="구글 계정 연결"
            onCredential={async (credential) => {
              await sync.linkGoogle(credential)
              setAsking(null)
              void attempt(async () => '구글 계정을 연결했어요.')
            }}
          />
        </div>
      )}
      {asking === 'delete' && !hasPassword && (
        <div className="login">
          <p>서버의 기록과 백업, 이 기기의 기록까지 모두 지워지고 되살릴 수 없어요. 구글 계정으로 한 번 더 확인해요.</p>
          <GoogleButton label="구글로 확인하고 탈퇴" onCredential={(credential) => attempt(() => leave({ credential }))} />
          <div className="actions">
            <button type="button" onClick={() => setAsking(null)}>
              그만두기
            </button>
          </div>
        </div>
      )}
      {asking && asking !== 'google' && (asking !== 'delete' || hasPassword) && (
        <form className="login" key={asking} onSubmit={submit}>
          {asking === 'delete' && <p>서버의 기록과 백업, 이 기기의 기록까지 모두 지워지고 되살릴 수 없어요.</p>}
          {asking === 'recovery' && <p>새 코드를 받으면 전에 받은 코드는 더 쓸 수 없어요.</p>}
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="지금 비밀번호"
            aria-label="지금 비밀번호"
            required
          />
          {asking === 'password' && (
            <input name="next" type="password" autoComplete="new-password" placeholder="새 비밀번호, 8자 이상" aria-label="새 비밀번호" required />
          )}
          <div className="actions">
            <button className="primary">{{ password: '바꾸기', recovery: '새로 받기', delete: '탈퇴하기' }[asking]}</button>
            <button type="button" onClick={() => setAsking(null)}>
              그만두기
            </button>
          </div>
        </form>
      )}
      {unsent > 0 && (
        <ConfirmModal
          title="그래도 로그아웃할까요?"
          body={`아직 서버로 보내지 못한 기록 ${unsent}개가 이 기기에서 사라져요.`}
          confirmLabel="로그아웃"
          onCancel={() => setUnsent(0)}
          onConfirm={() => void attempt(() => signOut(true))}
        />
      )}
    </>
  )
}

/** 다음에 이 기기를 쓰는 사람에게 앞 계정의 알림과 위젯이 남지 않게 한다. */
async function forgetDevice() {
  await Promise.all([clearNotifications(), updateWidget([]), updateTodoWidget([])]).catch(console.error)
}
