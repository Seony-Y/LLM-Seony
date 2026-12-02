import type { PlaceOption } from '../records/serverRecords'

const AROUND = /근처|주변|가까운|가까이|동네/
const LOOKING = /곳|가게|매장|어디|파는|있(?:어|나|을까|는지|니)|찾아|알려|추천|맛집|카페|식당|약국|병원|편의점|마트/

/** "근처에 그릭요거트 파는 곳 있어?"처럼 근처 가게를 찾는 말이면 찾을 낱말. 아니면 null. */
export function nearbyQuery(text: string): string | null {
  if (!AROUND.test(text) || !LOOKING.test(text)) return null
  const query = text
    .replace(/[?？!.,~]/g, ' ')
    .replace(/(?:지금\s*)?(?:내|우리|여기|이)?\s*(?:근처|주변|가까운|가까이|동네)(?:에서|에|의)?/g, ' ')
    .replace(/(?:있는|있을|파는|하는|잘하는|괜찮은|맛있는)(?=\s|$)/g, ' ')
    .replace(/(?:곳|가게|매장|데)(?:이|가|은|는|을|를|좀)?(?=\s|$)/g, ' ')
    .replace(/(?:어디|있어요?|있나요?|있을까요?|있는지|있니|찾아\s*줘|찾아\s*줄래|알려\s*줘|알려\s*줄래|추천해?\s*줘|좀|요)(?=\s|$)/g, ' ')
    // "그릭요거트를 파는"처럼 붙은 조사를 뗀다.
    .replace(/(\S{2,})(?:을|를)(?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return query || null
}

/** 가까운 순으로 이름, 거리, 주소를 한 줄씩 적는다. */
export function nearbyText(query: string, places: PlaceOption[], from: { latitude: number; longitude: number }): string {
  if (!places.length) return `근처 3km 안에서는 "${query}"를 찾지 못했어요. 다른 말로 물어봐 주세요.`
  const lines = places.map((place) => {
    const away = distance(from, place)
    return `· ${place.name} · ${away < 1000 ? `${Math.round(away / 10) * 10}m` : `${(away / 1000).toFixed(1)}km`}\n  ${place.address}`
  })
  return [`"${query}"로 근처를 찾아봤어요. 가까운 순이에요.`, ...lines].join('\n')
}

/** 두 좌표 사이의 직선거리(m). */
function distance(from: { latitude: number; longitude: number }, to: { latitude: number; longitude: number }) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const a =
    Math.sin(radians(to.latitude - from.latitude) / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(radians(to.longitude - from.longitude) / 2) ** 2
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
