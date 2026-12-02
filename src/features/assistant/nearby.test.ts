import { expect, test } from 'vitest'
import { nearbyQuery, nearbyText } from './nearby'
import { parseInput } from './parseInput'

test.each([
  ['근처에 있는 그릭요거트 파는 곳 알려줘', '그릭요거트'],
  ['근처에 그릭요거트 파는 곳 있어?', '그릭요거트'],
  ['주변에 그릭요거트를 파는 가게 있나요?', '그릭요거트'],
  ['가까운 약국 어디 있어?', '약국'],
  ['주변 맛집 추천해줘', '맛집'],
  ['이 근처 카페 좀 찾아줘', '카페'],
])('%s → %s', (text, query) => {
  expect(nearbyQuery(text)).toBe(query)
})

test.each(['내일 3시 회의', '오늘 날씨 어때?', '근처에 왔어', '주변이 시끄러워'])('%s는 근처 찾기가 아니다', (text) => {
  expect(nearbyQuery(text)).toBeNull()
})

test('가까운 곳은 m로, 먼 곳은 km로 적는다', () => {
  const from = { latitude: 37.5, longitude: 127 }
  const text = nearbyText(
    '약국',
    [
      { name: '가까운약국', address: '서울 어딘가 1', latitude: 37.501, longitude: 127 },
      { name: '먼약국', address: '서울 어딘가 2', latitude: 37.52, longitude: 127 },
    ],
    from,
  )
  expect(text).toContain('· 가까운약국 · 110m')
  expect(text).toContain('· 먼약국 · 2.2km')
  expect(nearbyText('약국', [], from)).toContain('찾지 못했어요')
})

test.each(['근처에 있는 그릭요거트 파는 곳 알려줘', '근처에 그릭요거트 파는 곳 있어?', '가까운 약국 어디 있어?'])(
  '%s는 일정이나 할 일이 아니라 물음으로 받는다',
  (text) => {
    expect(['question', 'note']).toContain(parseInput(text).type)
  },
)
