import type { Coords, PlaceOption } from '../records/serverRecords'

const AROUND = /근처|주변|가까운|가까이|동네/
/** "가까운 시일에"처럼 거리가 아닌 뜻으로 쓴 말. */
const NOT_PLACE = /가까운\s*(?:시일|시간|미래|사이|날|때|친구)/
/** 찾아 달라거나 어디 있는지 묻는 말. "동네 카페에서 친구 만났어"처럼 그냥 한 말에는 찾지 않는다. */
const LOOKING = new RegExp(
  [
    // 찾아 달라고 끝맺은 말. "동네 친구가 알려줬어"처럼 지난 일을 말한 것은 아니다.
    /(?:알려|찾아|추천해?)\s*(?:줘|줄래|주세요|줄\s*수\s*있어)\s*\??\s*$/.source,
    // 어디 있는지 묻는 말. "친구 집 어디였지"는 아니다.
    /어디(?:야|예요|에\s*있어|있어|있나요?|일까|에\s*있나)?\s*\??\s*$/.source,
    /있(?:어|나요?|을까요?|는지|니|어요)\s*\?\s*$/.source,
    /있(?:나요?|을까요?|는지|니)\s*$/.source,
    // "근처 맛집", "주변 약국"처럼 짧게 물은 것.
    // "근처에 왔어"처럼 말끝으로 끝나면 가게 이름이 아니다.
    /^(?:이\s*|우리\s*)?(?:근처|주변|동네)(?:에)?\s+[^\s]+(?<![어요다지네야게고])$/.source,
  ].join('|'),
)

/** 대화에 카드로 보여줄 근처 가게. */
export interface NearbyPlace {
  name: string
  address: string
  /** 지금 자리에서 직선거리를 읽기 좋게 적은 것. */
  away: string
  /** 누르면 열 카카오맵 가게 페이지. */
  mapUrl: string
  /** 지금 자리에서 가는 길. */
  routeUrl: string
}

/** "근처에 그릭요거트 파는 곳 있어?"처럼 근처 가게를 찾는 말이면 찾을 낱말. 아니면 null. */
export function nearbyQuery(text: string): string | null {
  if (!AROUND.test(text) || NOT_PLACE.test(text) || !LOOKING.test(text)) return null
  const query = text
    .replace(/[?？!.,~]/g, ' ')
    .replace(/(?:지금\s*)?(?:내|우리|여기|이)?\s*(?:근처|주변|가까운|가까이|동네)(?:에서|에|의)?/g, ' ')
    .replace(/(?:있는|있을|파는|하는|잘하는|괜찮은|맛있는)(?=\s|$)/g, ' ')
    .replace(/(?:곳|가게|매장|데)(?:이|가|은|는|을|를|좀)?(?=\s|$)/g, ' ')
    .replace(/(?:어디(?:야|예요|일까|에)?|있어요?|있나요?|있을까요?|있는지|있니|찾아\s*줘|찾아\s*줄래|알려\s*줘|알려\s*줄래|추천해?\s*줘|좀|요)(?=\s|$)/g, ' ')
    // "그릭요거트를 파는"처럼 붙은 조사를 뗀다.
    .replace(/(\S{2,})(?:을|를)(?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return query || null
}

/** 찾은 가게를 가까운 순으로 카드에 담는다. */
export function nearbyPlaces(places: PlaceOption[], from: Coords): NearbyPlace[] {
  return places
    .map((place) => ({ place, meters: distance(from, place) }))
    .sort((left, right) => left.meters - right.meters)
    .map(({ place, meters }) => {
      // 이름에 쉼표가 있으면 카카오맵 링크의 칸이 어긋난다.
      const spot = `${encodeURIComponent(place.name.replace(/,/g, ' '))},${place.latitude},${place.longitude}`
      return {
        name: place.name,
        address: place.address,
        away: meters < 1000 ? `${Math.round(meters / 10) * 10}m` : `${(meters / 1000).toFixed(1)}km`,
        mapUrl: place.url ?? `https://map.kakao.com/link/map/${spot}`,
        routeUrl: `https://map.kakao.com/link/to/${spot}`,
      }
    })
}

/** 카드 위에 붙이는 말. */
export function nearbyText(query: string, places: NearbyPlace[]): string {
  return places.length
    ? `"${query}"로 근처를 찾아봤어요. 가까운 순이에요. 누르면 카카오맵에서 열려요.`
    : `근처 3km 안에서는 "${query}"를 찾지 못했어요. 다른 말로 물어봐 주세요.`
}

/** 대화 기록에 남길 글. 다시 열면 카드 대신 이 글로 보인다. */
export function nearbyRecord(place: NearbyPlace): string {
  return `${place.name} · ${place.away} · ${place.address}`
}

/** 두 좌표 사이의 직선거리(m). */
function distance(from: Coords, to: Coords) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const a =
    Math.sin(radians(to.latitude - from.latitude) / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(radians(to.longitude - from.longitude) / 2) ** 2
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
