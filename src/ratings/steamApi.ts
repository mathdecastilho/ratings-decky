import { fetchNoCors } from '@decky/api'

export type SteamGameInfo = { name: string; year: number | null }

// In-memory cache for the current session — keyed by appId.
// Avoids redundant Steam API calls when multiple rating providers need the game name.
const gameInfoCache = new Map<string, SteamGameInfo | null>()

// In-flight promise cache — prevents duplicate concurrent requests for the same appId.
const inFlight = new Map<string, Promise<SteamGameInfo | null>>()

// Pulls the year out of Steam's release date ("23 Mar, 2023", "Mar 23, 2023", "Q1 2024").
export function parseReleaseYear(date: unknown): number | null {
  const years = typeof date === 'string' ? date.match(/\b(?:19|20)\d{2}\b/g) : null
  return years ? Number(years[years.length - 1]) : null
}

// Names the library shows, for games whose store page is gone (delisted or region
// locked): Steam's store API then returns nothing, but the library still has the name.
const libraryNames = new Map<string, string>()

/** Remembers the name the library shows for an app (used when the store has no data). */
export function setLibraryName(appId: string, name: string | null | undefined): void {
  if (name) libraryNames.set(appId, name)
}

/** The name the library shows for an app, if known. */
export function getLibraryName(appId: string): string | null {
  return libraryNames.get(appId) ?? null
}

/**
 * Returns the game name and release year for the given Steam appId. When the store has
 * no data (delisted game), falls back to the library's name, with no year.
 */
export async function fetchSteamGameInfo(appId: string): Promise<SteamGameInfo | null> {
  const fromStore = await fetchStoreGameInfo(appId)
  if (fromStore) return fromStore
  // Only when the store answered "no data": a failed request isn't cached, and must
  // not fall back (the name would come without a year and could match the wrong release)
  const storeAnswered = gameInfoCache.has(appId)
  const name = getLibraryName(appId)
  return storeAnswered && name ? { name, year: null } : null
}

// Store name and release year. Cached in memory for the plugin session; concurrent
// calls for the same appId share a single in-flight request.
async function fetchStoreGameInfo(appId: string): Promise<SteamGameInfo | null> {
  if (gameInfoCache.has(appId)) return gameInfoCache.get(appId)!

  const existing = inFlight.get(appId)
  if (existing) return existing

  const request = (async (): Promise<SteamGameInfo | null> => {
    try {
      const resp = await fetchNoCors(
        `https://store.steampowered.com/api/appdetails?appids=${appId}&filters=basic,release_date`,
        { method: 'GET' }
      )
      const data = await resp.json()
      const appData = data?.[appId]?.data
      const info: SteamGameInfo | null = appData?.name
        ? { name: appData.name, year: parseReleaseYear(appData.release_date?.date) }
        : null
      gameInfoCache.set(appId, info)
      return info
    } catch {
      // Don't cache failures (e.g. Steam rate-limiting): a later visit should retry.
      return null
    } finally {
      inFlight.delete(appId)
    }
  })()

  inFlight.set(appId, request)
  return request
}

/** Returns the game name for the given Steam appId (see fetchSteamGameInfo). */
export async function fetchSteamGameName(appId: string): Promise<string | null> {
  return (await fetchSteamGameInfo(appId))?.name ?? null
}

/** Clears the in-memory game name cache (useful in tests). */
export function clearSteamGameNameCache(): void {
  gameInfoCache.clear()
  inFlight.clear()
  libraryNames.clear()
}
