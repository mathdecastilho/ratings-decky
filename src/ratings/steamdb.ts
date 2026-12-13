import { fetchNoCors } from '@decky/api'
import { RatingResult } from './types'
import { getCached, setCache } from '../cache'

// Steam's /appreviews/<appid>?json=1 endpoint now redirects to the store homepage,
// so review totals come from the public store-browse API instead.
function storeItemsUrl(appId: string): string {
  const input = {
    ids: [{ appid: Number(appId) }],
    context: { language: 'english', country_code: 'US' },
    data_request: { include_reviews: true },
  }
  return `https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=${encodeURIComponent(JSON.stringify(input))}`
}

// SteamDB rating: https://steamdb.info/blog/steamdb-rating/
export function steamdbScore(total: number, positiveRatio: number): number | null {
  if (!(total > 0)) return null
  const rating = positiveRatio - (positiveRatio - 0.5) * Math.pow(2, -Math.log10(total + 1))
  return Math.trunc(rating * 100)
}

export async function fetchSteamdbRating(appId: string): Promise<RatingResult> {
  const url = `https://www.steamdb.info/app/${appId}/`

  const cached = await getCached(appId, 'steamdb')
  if (cached) return cached

  try {
    const resp = await fetchNoCors(storeItemsUrl(appId), { method: 'GET' })
    const data = await resp.json()
    // summary_filtered: all languages, excluding off-topic review bombs (what the store page shows)
    const summary = data?.response?.store_items?.[0]?.reviews?.summary_filtered
    const total: number = summary?.review_count ?? 0
    const percent: number | undefined = summary?.percent_positive
    const score = percent === undefined ? null : steamdbScore(total, percent / 100)
    const result: RatingResult = { score, label: score !== null ? `${score}%` : '-', url, error: null }
    await setCache(appId, 'steamdb', result)
    return result
  } catch (e: any) {
    return { score: null, label: '-', url, error: String(e) }
  }
}
