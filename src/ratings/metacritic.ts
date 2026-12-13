import { fetchNoCors } from '@decky/api'
import { RatingResult } from './types'
import { nameCandidates, searchQuery, pickMatch, looseMatchYear, nearYear } from '../utils'
import { getCached, setCache } from '../cache'
import { fetchSteamGameInfo, parseReleaseYear, getLibraryName } from './steamApi'

async function searchMetacritic(name: string): Promise<any[]> {
  const encoded = encodeURIComponent(searchQuery(name))
  const resp = await fetchNoCors(
    `https://backend.metacritic.com/finder/metacritic/autosuggest/${encoded}`,
    { method: 'GET' }
  )
  const data = await resp.json()
  const items: any[] = data?.data?.items ?? []
  return items.filter((i: any) => i.type === 'game-title')
}

async function fetchMetacriticFallback(gameName: string, year: number | null): Promise<RatingResult | null> {
  const fallbackUrl = 'https://www.metacritic.com/'
  try {
    // Try the full Steam name first, then without an edition suffix ("- GOTY Edition").
    let best: any | null = null
    const searched: { candidate: string; games: any[] }[] = []
    for (const candidate of nameCandidates(gameName)) {
      const games = await searchMetacritic(candidate)
      searched.push({ candidate, games })
      best = pickMatch(games, candidate, year, (i: any) => i.title ?? '', (i: any) => i.premiereYear)
      if (best) break
    }
    // No exact match: accept a looser one (a one-letter slip, a dropped series name, the
    // title without Steam's "(year)"), but only if it came out that year
    if (!best) {
      for (const { candidate, games } of searched) {
        best = games.find((i: any) => {
          const y = looseMatchYear(i.title ?? '', candidate, year)
          return y !== null && nearYear(i.premiereYear, y)
        }) ?? null
        if (best) break
      }
    }
    if (!best) return null
    const rawScore = best?.criticScoreSummary?.score
    const score: number | null = (rawScore !== null && rawScore !== undefined && rawScore > 0) ? rawScore : null
    const slug: string | null = best?.slug ?? null
    const url = slug ? `https://www.metacritic.com/game/${slug}/` : fallbackUrl
    return { score, label: score !== null ? `${score}` : '-', url, error: null }
  } catch {
    return null
  }
}

export async function fetchMetacriticRating(appId: string): Promise<RatingResult> {
  const fallback: RatingResult = { score: null, label: '-', url: 'https://www.metacritic.com/', error: null }

  const cached = await getCached(appId, 'metacritic')
  if (cached) return cached

  try {
    const resp = await fetchNoCors(
      `https://store.steampowered.com/api/appdetails?appids=${appId}&filters=metacritic,release_date`,
      { method: 'GET' }
    )
    const data = await resp.json()
    const appData = data?.[appId]
    if (!appData?.success) {
      // No store page (delisted game): search by the name the library shows, if known
      const libraryName = getLibraryName(appId)
      if (!libraryName) return { ...fallback, error: 'App not found' }
      const result = (await fetchMetacriticFallback(libraryName, null)) ?? fallback
      await setCache(appId, 'metacritic', result)
      return result
    }

    const metacritic = appData?.data?.metacritic
    const rawScore = metacritic?.score
    let score: number | null = (rawScore !== null && rawScore !== undefined && rawScore > 0) ? rawScore : null
    let url: string = metacritic?.url ?? null

    if (score === null || url === null) {
      // Fallback: search backend.metacritic.com by game name
      const info = appData?.data?.name ? null : await fetchSteamGameInfo(appId)
      const gameName = appData?.data?.name ?? info?.name
      const year = parseReleaseYear(appData?.data?.release_date?.date) ?? info?.year ?? null
      if (gameName) {
        const fallbackResult = await fetchMetacriticFallback(gameName, year)
        if (fallbackResult) {
          await setCache(appId, 'metacritic', fallbackResult)
          return fallbackResult
        }
      }
      const result: RatingResult = { score: null, label: '-', url: 'https://www.metacritic.com/', error: null }
      await setCache(appId, 'metacritic', result)
      return result
    }

    const result: RatingResult = { score, label: `${score}`, url, error: null }
    await setCache(appId, 'metacritic', result)
    return result
  } catch (e: any) {
    return { ...fallback, error: String(e) }
  }
}
