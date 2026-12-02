import { useEffect, useState } from 'react'
import {
  cancelLocalAiDownload,
  deleteLocalAi,
  downloadLocalAi,
  localAiStatus,
  type LocalAiStatus,
} from '../features/assistant/api/requestAssistant'
import { ConfirmModal } from './ConfirmModal'

interface LocalAiProps {
  /** 폰 AI를 쓸 수 있게 되거나 지웠을 때. 대화의 "폰 AI에게 물어보기"를 맞춘다. */
  onChange: (available: boolean) => void
}

/** 인터넷 없이 답하는 폰 AI를 원하는 사람만 내려받는다. 앱에 들어 있지 않을 때만 보인다. */
export function LocalAi({ onChange }: LocalAiProps) {
  const [status, setStatus] = useState<LocalAiStatus | null>(null)
  const [asking, setAsking] = useState<'metered' | 'delete' | null>(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    void localAiStatus().then((found) => {
      setStatus(found)
      // 설정을 닫은 사이에 받던 것이 있으면 이어서 진행을 보여준다.
      if (found?.downloading) void start(found)
    })
    // 처음 열 때만 본다.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 앱에 모델이 들어 있으면 내려받을 일이 없다.
  if (!status || (status.available && !status.removable)) return null
  const total = gigabytes(status.total)
  // 크기를 알려주지 않는 예전 앱에서는 받는 모델 크기로 보여준다.
  const size = gigabytes(status.size ?? status.total)

  async function start(current: LocalAiStatus) {
    setAsking(null)
    setMessage('')
    setStatus({ ...current, downloading: true })
    try {
      await downloadLocalAi((received) => setStatus((before) => before && { ...before, received }))
      setStatus(await localAiStatus())
      onChange(true)
      setMessage('폰 AI를 받았어요. 인터넷이 끊겨도 대화에서 "폰 AI에게 물어보기"를 쓸 수 있어요.')
    } catch (cause) {
      setStatus(await localAiStatus())
      if ((cause as { code?: string }).code !== 'CANCELED') {
        setMessage(cause instanceof Error ? cause.message : '폰 AI를 내려받지 못했어요.')
      }
    }
  }

  async function remove() {
    setAsking(null)
    await deleteLocalAi()
    onChange(false)
    setStatus(await localAiStatus())
    setMessage('폰 AI를 지웠어요.')
  }

  return (
    <section className="local-ai">
      <h2>폰 AI</h2>
      {status.available ? (
        <>
          <p>받아 뒀어요. 인터넷이 끊겨도 대화에서 "폰 AI에게 물어보기"로 물어볼 수 있어요.</p>
          <button type="button" onClick={() => setAsking('delete')}>
            폰 AI 지우기 ({size}GB 비우기)
          </button>
        </>
      ) : status.downloading ? (
        <>
          <progress value={status.received} max={status.total} aria-label="폰 AI 받는 중" />
          <p>
            {gigabytes(status.received)} / {total}GB 받는 중이에요. 설정을 닫아도 계속 받아요.
          </p>
          <button type="button" onClick={() => void cancelLocalAiDownload()}>
            멈추기
          </button>
        </>
      ) : (
        <>
          <p>
            인터넷이 끊겼을 때도 폰 안에서 답하는 AI예요. 평소 대화는 서버 AI로 하니 없어도 괜찮아요. 와이파이에서 받는 걸 권해요.
          </p>
          <button
            className="primary"
            type="button"
            onClick={() => (status.metered ? setAsking('metered') : void start(status))}
          >
            {status.received > 0 ? `이어 받기 (${gigabytes(status.received)} / ${total}GB)` : `폰 AI 내려받기 (${total}GB)`}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {asking === 'metered' && (
        <ConfirmModal
          title="모바일 데이터로 받을까요?"
          body={`지금은 와이파이가 아니에요. ${total}GB를 받으면 데이터 요금이 나올 수 있어요.`}
          confirmLabel="그래도 받기"
          onCancel={() => setAsking(null)}
          onConfirm={() => void start(status)}
        />
      )}
      {asking === 'delete' && (
        <ConfirmModal
          title="폰 AI를 지울까요?"
          body={`${size}GB를 비워요. 다시 쓰려면 또 내려받아야 해요.`}
          confirmLabel="지우기"
          onCancel={() => setAsking(null)}
          onConfirm={() => void remove()}
        />
      )}
    </section>
  )
}

function gigabytes(bytes: number) {
  return (bytes / 1e9).toFixed(1)
}
