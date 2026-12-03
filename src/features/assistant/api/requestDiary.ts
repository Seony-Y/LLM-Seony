import { postChat } from '../../records/serverRecords'
import type { DiaryEntry } from '../diary'
import { diaryMessages, tidyDiary } from '../diaryText'

/** 그날 나눈 대화와 일정을 보고 비서의 눈으로 일기를 쓴다. recent는 지난 일기, 최근 것부터. */
export async function requestDiary(accessKey: string, entry: DiaryEntry, recent: string[] = []): Promise<string> {
  return tidyDiary(await postChat(accessKey, diaryMessages(entry, recent)))
}
