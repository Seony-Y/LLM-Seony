import { useState } from 'react'
import { localDate } from '../features/assistant/speech'
import { saveRecord } from '../features/records/recordStore'
import { daysMoved, REPEAT_LABEL, repeatOf, seriesId, shiftSeries, shiftSkip } from '../features/records/repeat'
import type { Coords } from '../features/records/serverRecords'
import type { AssistantRecord, Repeat } from '../features/records/types'
import { formatInputTime, nextHour } from './dates'
import { PlaceField } from './PlaceField'

export type AddKind = 'event' | 'todo' | 'note'

interface AddFormProps {
  kind: AddKind
  /** 고치는 기록. 없으면 새로 추가한다. */
  editing?: AssistantRecord<AddKind>
  /** 달력에서 고른 날. 새로 추가할 때 그날로 시작한다. */
  day?: string
  /** 장소 후보를 찾을 서버 키. 없으면 이름만 적는다. */
  accessKey: string
  /** 고치는 일정이 반복의 한 차례일 때, 반복이 처음 시작한 때. */
  seriesStart?: string
  onSaved: (kind: AddKind) => void
  onCancel: () => void
}

const LABEL = { event: '일정', todo: '할 일', note: '기억할 것' }

/** 보고 있는 탭의 기록만 추가하거나 고친다. */
export function AddForm({ kind, editing, day, accessKey, seriesStart, onSaved, onCancel }: AddFormProps) {
  const first = initial(kind, editing, day)
  const [text, setText] = useState(first.text)
  const [date, setDate] = useState(first.date)
  const [time, setTime] = useState(first.time)
  const [every, setEvery] = useState<Repeat['every'] | ''>(first.every)
  const [place, setPlace] = useState(first.place)
  const [placeAt, setPlaceAt] = useState<Coords | undefined>(first.placeAt)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // 패널이 좁아 날짜와 장소 줄은 쓰기 시작할 때만 펼친다.
  const [focused, setFocused] = useState(false)
  const expanded =
    focused || text !== '' || place !== '' || editing !== undefined || day !== undefined || error !== ''

  async function save(submit: React.FormEvent) {
    submit.preventDefault()
    const value = text.trim()
    if (!value) return setError('내용을 적어주세요.')
    // 할 일은 날짜 없이도 둘 수 있다. 반복하려면 시작할 날이 있어야 한다.
    if (kind === 'event' && !date) return setError('날짜를 골라주세요.')
    if (kind === 'todo' && every && !date) return setError('반복하려면 날짜를 골라주세요.')
    const startsAt = new Date(`${date}T${time}`)
    const moved = date !== first.date || time !== first.time || !editing
    if (kind === 'event' && moved && !(startsAt > new Date())) return setError('앞으로 올 시간을 골라주세요.')

    setBusy(true)
    try {
      if (kind === 'event') {
        const base = editing?.kind === 'event' ? editing.data : { note: '', remind: true }
        const where = place.trim() || undefined
        const at = where ? placeAt : undefined
        // 반복의 한 차례를 고쳐도 반복이 시작한 날은 지키고, 옮긴 만큼만 반복 전체를 옮긴다.
        const series = Boolean(seriesStart && editing && every)
        const shifted = series ? shiftSeries(seriesStart!, first, startsAt) : startsAt
        const repeat = repeatOf(every, shifted)
        const moved = series ? daysMoved(first.date, startsAt) : 0
        const kept = 'skip' in base ? base.skip : undefined
        const skip = kept && moved ? shiftSkip(kept, moved) : kept
        const data = { ...base, title: value, startsAt: shifted.toISOString(), repeat, skip, place: where, placeAt: at }
        await saveRecord('event', data, editing && seriesId(editing.id))
      } else if (kind === 'todo') {
        const base = editing?.kind === 'todo' ? editing.data : { doneAt: null }
        const due = date ? repeatOf(every, new Date(`${date}T00:00`)) : undefined
        await saveRecord('todo', { ...base, title: value, dueDate: date || undefined, repeat: due }, editing?.id)
      } else {
        await saveRecord('note', { body: value }, editing?.id)
      }
      setText('')
      setEvery('')
      setPlace('')
      setPlaceAt(undefined)
      setError('')
      onSaved(kind)
    } catch (cause) {
      console.error(cause)
      setError('저장하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="add"
      onSubmit={save}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        // 폼 안의 다른 칸으로 옮기는 것은 떠난 것이 아니다.
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      }}
    >
      {editing && (
        <p className="editing">
          {LABEL[kind]} 고치는 중{kind === 'event' && first.every && ' · 반복 전체가 바뀌어요'}
          <button type="button" onClick={onCancel}>
            취소
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="prompt">
        <input
          aria-label={editing ? `${LABEL[kind]} 내용` : `${LABEL[kind]} 추가`}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={2000}
          placeholder={`${LABEL[kind]} 추가`}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {kind !== 'note' && (
          <label className="repeat">
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path d="M5 12V9a3 3 0 013-3h9M14 3l3 3-3 3M19 12v3a3 3 0 01-3 3H7M10 21l-3-3 3-3" />
            </svg>
            {every && REPEAT_LABEL[every]}
            <select
              aria-label="반복"
              value={every}
              onChange={(event) => setEvery(event.target.value as Repeat['every'] | '')}
            >
              <option value="">반복 안 함</option>
              {Object.entries(REPEAT_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" aria-label={editing ? '저장' : '추가'} disabled={busy}>
          <svg width="22" height="22" viewBox="0 0 24 24">
            <path d={editing ? 'M6 12.5l4 4 8-9' : 'M12 5v14M5 12h14'} />
          </svg>
        </button>
      </div>
      {kind !== 'note' && expanded && (
        <div className="when">
          <input
            aria-label={kind === 'event' ? '날짜' : '언제까지'}
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          {kind === 'event' && (
            <input aria-label="시간" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          )}
          {kind === 'event' && (
            <PlaceField
              accessKey={accessKey}
              value={place}
              at={placeAt}
              onChange={(value, at) => {
                setPlace(value)
                setPlaceAt(at)
              }}
            />
          )}
        </div>
      )}
    </form>
  )
}

interface Fields {
  text: string
  date: string
  time: string
  every: Repeat['every'] | ''
  place: string
  placeAt?: Coords
}

function initial(kind: AddKind, editing?: AssistantRecord<AddKind>, day?: string): Fields {
  const soonest = localDate(kind === 'event' ? nextHour() : new Date())
  const base: Fields = {
    text: '',
    // 지난 날을 골랐으면 앞으로 올 날로 둔다.
    date: day && day > soonest ? day : soonest,
    time: formatInputTime(nextHour()),
    every: '',
    place: '',
  }
  if (!editing) return base
  if (editing.kind === 'note') return { ...base, text: editing.data.body }
  const every = editing.data.repeat?.every ?? ''
  if (editing.kind === 'todo') {
    // 날짜 없이 맡긴 할 일은 고칠 때도 날짜를 비워 둔다.
    return { ...base, text: editing.data.title, date: editing.data.dueDate ?? '', every }
  }
  const at = new Date(editing.data.startsAt)
  const { title, place = '', placeAt } = editing.data
  return { text: title, date: localDate(at), time: formatInputTime(at), every, place, placeAt }
}

