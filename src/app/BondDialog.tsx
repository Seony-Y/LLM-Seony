import { useEffect, useRef, useState } from 'react'
import { GIFTS, type Bond } from '../features/bond/bond'
import { database } from '../features/records/db'
import { saveRecord } from '../features/records/recordStore'
import { defaultSettings, SETTINGS_ID, type RecordData } from '../features/records/types'
import { ASSISTANT_COLORS, assistantColor } from '../features/room/colors'

interface BondDialogProps {
  settings: RecordData['setting']
  bond: Bond
  onClose: () => void
}

/** 비서와 얼마나 친해졌는지 보고, 얻은 물건을 방에 두거나 몸 색을 바꾼다. 고르면 바로 저장한다. */
export function BondDialog({ settings, bond, onClose }: BondDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  // 빠르게 연달아 골라도 앞에 고른 것이 사라지지 않게 저장을 차례로 한다.
  const saving = useRef(Promise.resolve())
  const picked = assistantColor(settings.color).id

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    element.showModal()
    // 안드로이드의 뒤로 가기로 이 창만 닫히게 한다.
    history.pushState({ bond: true }, '')
    addEventListener('popstate', onClose)
    return () => {
      removeEventListener('popstate', onClose)
      element.close()
      if ((history.state as { bond?: boolean } | null)?.bond) history.back()
    }
  }, [onClose])

  /** 화면에 받은 값이 아니라 막 저장된 설정 위에 바꾼 것만 더한다. */
  function save(change: (current: RecordData['setting']) => Partial<RecordData['setting']>) {
    saving.current = saving.current.then(async () => {
      try {
        setError('')
        const saved = await (await database).get('records', SETTINGS_ID)
        const current = { ...defaultSettings, ...(saved?.data as RecordData['setting'] | undefined) }
        await saveRecord('setting', { ...current, ...change(current) }, SETTINGS_ID)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '저장하지 못했습니다.')
      }
    })
    return saving.current
  }

  function toggleGift(id: string) {
    return save(({ hiddenGifts: hidden = [] }) => ({
      hiddenGifts: hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id],
    }))
  }

  return (
    <dialog
      className="settings-dialog"
      ref={dialog}
      aria-label="친밀도"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="settings bond">
        <header>
          <h2>
            {settings.assistantName}와 {settings.userName}
          </h2>
          <button type="button" aria-label="친밀도 닫기" onClick={onClose}>
            ×
          </button>
        </header>
        <p className="bond-level">
          {bond.name}
          <small>
            출석 {bond.visits}일 · {bond.remaining ? `다음까지 ${bond.remaining}` : '더 가까워질 수 없어요'}
          </small>
        </p>
        <progress value={bond.progress} max={1} aria-label="친밀도" />
        <p className="bond-hint">맡기고, 끝내고, 날마다 들르면 가까워져요.</p>

        <h3>방에 둘 물건</h3>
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
                  onClick={() => void toggleGift(gift.id)}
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

        <h3>{settings.assistantName} 색</h3>
        <ul className="colors" aria-label={`${settings.assistantName} 색`}>
          {ASSISTANT_COLORS.map((color) => (
            <li key={color.id}>
              <button
                type="button"
                aria-pressed={color.id === picked}
                onClick={() => void save(() => ({ color: color.id }))}
              >
                <i style={{ background: `radial-gradient(circle at 35% 30%, ${color.sheen}, ${color.skin} 60%, ${color.feet})` }} />
                {color.name}
              </button>
            </li>
          ))}
        </ul>
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  )
}
