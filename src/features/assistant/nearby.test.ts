import { expect, test } from 'vitest'
import { nearbyPlaces, nearbyQuery, nearbyRecord, nearbyText } from './nearby'
import { parseInput } from './parseInput'

test.each([
  ['근처에 있는 그릭요거트 파는 곳 알려줘', '그릭요거트'],
  ['근처에 그릭요거트 파는 곳 있어?', '그릭요거트'],
  ['주변에 그릭요거트를 파는 가게 있나요?', '그릭요거트'],
  ['가까운 약국 어디 있어?', '약국'],
  ['주변 맛집 추천해줘', '맛집'],
  ['이 근처 카페 좀 찾아줘', '카페'],
  ['근처 맛집', '맛집'],
  ['주변 약국', '약국'],
  ['주변에 약국 있어?', '약국'],
  ['가까운 편의점 어디야', '편의점'],
  ['근처 카페 알려줘', '카페'],
])('%s → %s', (text, query) => {
  expect(nearbyQuery(text)).toBe(query)
})

test.each([
  '내일 3시 회의',
  '오늘 날씨 어때?',
  '근처에 왔어',
  '주변이 시끄러워',
  '어제 동네 카페에서 친구 만났어',
  '회사 주변 식당 맛있었어',
  '동네 마트 갔다 왔어',
  '가까운 시일에 회의 있어?',
  '주변에서 추천해 줘서 샀어',
  '동네 친구가 알려줬어',
  '근처에 사는 친구 집 어디였지',
])('%s는 근처 찾기가 아니다', (text) => {
  expect(nearbyQuery(text)).toBeNull()
})

test('가까운 순으로 카드에 담고 카카오맵 가게 페이지와 길찾기를 건다', () => {
  const from = { latitude: 37.5, longitude: 127 }
  const places = nearbyPlaces(
    [
      { name: '먼약국', address: '서울 어딘가 2', latitude: 37.52, longitude: 127 },
      { name: '가까운, 약국', address: '서울 어딘가 1', latitude: 37.501, longitude: 127, url: 'https://place.map.kakao.com/1' },
    ],
    from,
  )
  expect(places.map(({ name, away }) => `${name} ${away}`)).toEqual(['가까운, 약국 110m', '먼약국 2.2km'])
  expect(places[0].mapUrl).toBe('https://place.map.kakao.com/1')
  // 가게 페이지가 없으면 좌표로 지도를 연다. 이름의 쉼표는 링크 칸을 어긋나게 해서 뺀다.
  expect(places[1].mapUrl).toBe(`https://map.kakao.com/link/map/${encodeURIComponent('먼약국')},37.52,127`)
  expect(places[0].routeUrl).toBe(`https://map.kakao.com/link/to/${encodeURIComponent('가까운  약국')},37.501,127`)
  expect(nearbyRecord(places[0])).toBe('가까운, 약국 · 110m · 서울 어딘가 1')
  expect(nearbyText('약국', [])).toContain('찾지 못했어요')
})

test.each(['근처에 있는 그릭요거트 파는 곳 알려줘', '근처에 그릭요거트 파는 곳 있어?', '가까운 약국 어디 있어?'])(
  '%s는 일정이나 할 일이 아니라 물음으로 받는다',
  (text) => {
    expect(['question', 'note']).toContain(parseInput(text).type)
  },
)
