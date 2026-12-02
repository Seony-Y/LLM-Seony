import { clearNotifications } from '../features/notify/notifications'
import { updateTodoWidget, updateWidget } from '../features/widget/roomWidget'

/** 다음에 이 기기를 쓰는 사람에게 앞 계정의 알림, 미룬 알림, 위젯이 남지 않게 한다. */
export async function forgetDevice() {
  await Promise.all([clearNotifications(), updateWidget([]), updateTodoWidget([])]).catch(console.error)
}
