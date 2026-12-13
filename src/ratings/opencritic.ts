import { fetchNoCors } from '@decky/api'
import { RatingResult } from './types'
import { nameCandidates, searchQuery, pickMatch, isRerelease, looseMatchYear, nearYear } from '../utils'
import { getCached, setCache } from '../cache'
import { fetchSteamGameInfo, parseReleaseYear } from './steamApi'

const OC_TOKEN = 'Bearer R2tBRkdvUU9WSHpoUXpaSXVYa2g5cGU5NEFsWUgyeXQ='

async function ocFetch(url: string): Promise<any> {
  const resp = await fetchNoCors(url, { method: 'GET', headers: { Authorization: OC_TOKEN } })
  return resp.json()
}

type SearchResult = { id: number; name: string; dist: number; relation: string }

// Game results for a name, closest first (ties between exact matches go to the lowest dist)
async function searchGames(name: string): Promise<SearchResult[]> {
  const results: SearchResult[] =
    await ocFetch(`https://api.opencritic.com/api/meta/search?criteria=${encodeURIComponent(searchQuery(name))}`)
  return (results ?? []).filter((r) => r.relation === 'game').sort((a, b) => a.dist - b.dist)
}

export async function fetchOpencriticRating(appId: string): Promise<RatingResult> {
  const fallback: RatingResult = { score: null, label: '-', url: 'https://opencritic.com/', error: null }

  const cached = await getCached(appId, 'opencritic')
  if (cached) return cached

  try {
    // Step 1: resolve game name and release year from Steam
    const info = await fetchSteamGameInfo(appId)
    if (!info) return { ...fallback, error: 'Could not resolve game name from Steam' }

    // Step 2: search OpenCritic by name and keep the best exact match ("<name> (<year>)"
    // first). Try the full Steam name first, then without an edition suffix ("- GOTY Edition").
    let best: SearchResult | null = null
    let matchedName = info.name
    let game: any = null
    const searched: { candidate: string; games: SearchResult[] }[] = []
    for (const candidate of nameCandidates(info.name)) {
      const games = await searchGames(candidate)
      searched.push({ candidate, games })
      best = pickMatch(games, candidate, info.year, (r) => r.name)
      if (best) { matchedName = candidate; break }
    }

    // Step 2b: no exact match. Accept a looser one (a one-letter slip, a dropped series
    // name, the title without Steam's "(year)"), but only if it came out that year.
    if (!best) {
      looseSearch: for (const { candidate, games } of searched) {
        const loose = games
          .map((g) => ({ g, year: looseMatchYear(g.name, candidate, info.year) }))
          .filter((x): x is { g: SearchResult; year: number } => x.year !== null)
          .slice(0, 2)
        for (const { g, year } of loose) {
          const details = await ocFetch(`https://api.opencritic.com/api/game/${g.id}`)
          if (nearYear(parseReleaseYear(details?.firstReleaseDate), year)) {
            best = g
            game = details
            matchedName = candidate
            break looseSearch
          }
        }
      }
    }
    if (!best) return { ...fallback, error: 'Not found on OpenCritic' }

    // Step 3: fetch full game details (unless the near-match check already did)
    game ??= await ocFetch(`https://api.opencritic.com/api/game/${best.id}`)

    // Step 4: if that entry came out years apart from the Steam release, Steam may sell a
    // re-release under the plain title (Steam's 2022 "FINAL FANTASY VI" is OpenCritic's
    // "Final Fantasy VI Pixel Remaster"). Look for one released the same year.
    const ocYear = parseReleaseYear(game?.firstReleaseDate)
    if (info.year !== null && ocYear !== null && !nearYear(ocYear, info.year)) {
      const rereleases = (await searchGames(`${matchedName} Remaster`))
        .filter((r) => isRerelease(r.name, matchedName))
        .slice(0, 2)
      for (const r of rereleases) {
        const details = await ocFetch(`https://api.opencritic.com/api/game/${r.id}`)
        if (nearYear(parseReleaseYear(details?.firstReleaseDate), info.year)) {
          best = r
          game = details
          break
        }
      }
    }

    const rawScore = game?.topCriticScore
    const score: number | null = (rawScore !== null && rawScore !== undefined && rawScore >= 0) ? Math.round(rawScore) : null
    const slug: string = game?.url ?? ''
    const url = slug.startsWith('http') ? slug : `https://opencritic.com/game/${best.id}/${slug}`
    const result: RatingResult = { score, label: score !== null ? `${score}` : '-', url, error: null }
    await setCache(appId, 'opencritic', result)
    return result
  } catch (e: any) {
    return { ...fallback, error: String(e) }
  }
}
