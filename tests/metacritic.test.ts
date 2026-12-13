import { describe, it, expect, beforeEach, vi } from 'vitest'
import { clearCache } from '../src/cache'
import { clearSteamGameNameCache, setLibraryName } from '../src/ratings/steamApi'

vi.mock('@decky/api', () => ({
  fetchNoCors: vi.fn(),
}))

import { fetchNoCors } from '@decky/api'
import { fetchMetacriticRating } from '../src/ratings/metacritic'

const mockFetch = fetchNoCors as ReturnType<typeof vi.fn>

function makeResponse(data: unknown) {
  return { json: () => Promise.resolve(data) }
}

function makeMetacriticSteamResponse(appId: string, score: number | null, url: string | null, name = 'Some Game') {
  return makeResponse({
    [appId]: {
      success: true,
      data: {
        name,
        metacritic: score !== null ? { score, url } : undefined,
      },
    },
  })
}

beforeEach(async () => {
  vi.clearAllMocks()
  await clearCache()
  clearSteamGameNameCache()
})

// ── fetchMetacriticRating ───────────────────────────────────────────────────────

describe('fetchMetacriticRating', () => {
  it('returns score and url from Steam appdetails metacritic field', async () => {
    mockFetch.mockResolvedValueOnce(
      makeMetacriticSteamResponse('100', 88, 'https://www.metacritic.com/game/some-game/')
    )

    const result = await fetchMetacriticRating('100')
    expect(result.error).toBeNull()
    expect(result.score).toBe(88)
    expect(result.label).toBe('88')
    expect(result.url).toBe('https://www.metacritic.com/game/some-game/')
  })

  it('returns error when Steam says app not found (success: false)', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '101': { success: false } })
    )

    const result = await fetchMetacriticRating('101')
    expect(result.score).toBeNull()
    expect(result.error).toBe('App not found')
  })

  it('falls back to metacritic API when Steam has no metacritic score', async () => {
    // Primary Steam response — no metacritic field
    mockFetch.mockResolvedValueOnce(
      makeResponse({
        '102': {
          success: true,
          data: { name: 'Hades', metacritic: undefined },
        },
      })
    )
    // Fallback autosuggest response
    mockFetch.mockResolvedValueOnce(
      makeResponse({
        data: {
          items: [
            {
              type: 'game-title',
              title: 'Hades',
              criticScoreSummary: { score: 93 },
              slug: 'hades',
            },
          ],
        },
      })
    )

    const result = await fetchMetacriticRating('102')
    expect(result.score).toBe(93)
    expect(result.url).toBe('https://www.metacritic.com/game/hades/')
  })

  it('falls back to metacritic API when Steam score is 0', async () => {
    mockFetch.mockResolvedValueOnce(
      makeMetacriticSteamResponse('103', 0, 'https://www.metacritic.com/game/x/', 'Game X')
    )
    mockFetch.mockResolvedValueOnce(
      makeResponse({
        data: {
          items: [
            {
              type: 'game-title',
              title: 'Game X',
              criticScoreSummary: { score: 70 },
              slug: 'game-x',
            },
          ],
        },
      })
    )

    const result = await fetchMetacriticRating('103')
    expect(result.score).toBe(70)
  })

  it('returns null score and empty result when fallback finds no games', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({
        '104': { success: true, data: { name: 'Obscure Game' } },
      })
    )
    mockFetch.mockResolvedValueOnce(
      makeResponse({ data: { items: [] } })
    )

    const result = await fetchMetacriticRating('104')
    expect(result.score).toBeNull()
    expect(result.label).toBe('-')
  })

  it('returns null score when fallback has no exact name match', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '105': { success: true, data: { name: 'My Game' } } })
    )
    mockFetch.mockResolvedValueOnce(
      makeResponse({
        data: {
          items: [{ type: 'game-title', title: 'My Game 2', criticScoreSummary: { score: 80 }, slug: 'my-game-2' }],
        },
      })
    )

    const result = await fetchMetacriticRating('105')
    expect(result.score).toBeNull()
  })

  it('ignores non-game-title items in the fallback response', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '106': { success: true, data: { name: 'Some Film' } } })
    )
    mockFetch.mockResolvedValueOnce(
      makeResponse({
        data: {
          items: [
            { type: 'movie', title: 'Some Film', criticScoreSummary: { score: 90 }, slug: 'some-film' },
          ],
        },
      })
    )

    const result = await fetchMetacriticRating('106')
    expect(result.score).toBeNull()
  })

  it('returns cached result on second call', async () => {
    mockFetch.mockResolvedValueOnce(
      makeMetacriticSteamResponse('200', 75, 'https://www.metacritic.com/game/cached/')
    )

    const first = await fetchMetacriticRating('200')
    const second = await fetchMetacriticRating('200')
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(second).toEqual(first)
  })

  it('returns error result when fetchNoCors throws', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Fetch failed'))

    const result = await fetchMetacriticRating('300')
    expect(result.score).toBeNull()
    expect(result.error).toContain('Fetch failed')
  })
})

// ── strDist (internal, tested via metacritic fallback behaviour) ────────────────

describe('strDist via fetchMetacriticFallback', () => {
  it('picks the best match by strDist when multiple exact matches exist', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '400': { success: true, data: { name: 'Hades' } } })
    )
    // Two exact name matches — pick the one with the lowest strDist (same name → 0)
    mockFetch.mockResolvedValueOnce(
      makeResponse({
        data: {
          items: [
            { type: 'game-title', title: 'Hades', criticScoreSummary: { score: 93 }, slug: 'hades' },
            { type: 'game-title', title: 'Hades', criticScoreSummary: { score: 50 }, slug: 'hades-old' },
          ],
        },
      })
    )

    const result = await fetchMetacriticRating('400')
    // Both have same dist, so the first matching result wins (reduce keeps prev when equal)
    expect(result.score).toBe(93)
  })

  it('strips a trailing "?" from the fallback search query', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse({ '1697700': { success: true, data: { name: "Who's Lila?" } } }))
    mockFetch.mockResolvedValueOnce(
      makeResponse({ data: { items: [{ type: 'game-title', title: "Who's Lila?", criticScoreSummary: { score: 80 }, slug: 'whos-lila' }] } })
    )

    const result = await fetchMetacriticRating('1697700')
    expect(result.score).toBe(80)
    expect(mockFetch.mock.calls[1][0]).toBe(
      "https://backend.metacritic.com/finder/metacritic/autosuggest/Who's%20Lila"
    )
  })

  it('retries the fallback without the edition suffix', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse({ '900': { success: true, data: { name: 'Sekiro™: Shadows Die Twice - GOTY Edition' } } }))
    mockFetch.mockResolvedValueOnce(makeResponse({ data: { items: [] } }))
    mockFetch.mockResolvedValueOnce(
      makeResponse({ data: { items: [{ type: 'game-title', title: 'Sekiro: Shadows Die Twice', criticScoreSummary: { score: 88 }, slug: 'sekiro-shadows-die-twice' }] } })
    )

    const result = await fetchMetacriticRating('900')
    expect(result.score).toBe(88)
    expect(result.url).toBe('https://www.metacritic.com/game/sekiro-shadows-die-twice/')
  })

  it('picks the fallback result whose premiereYear matches the Steam release year', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '950': { success: true, data: { name: 'Remade Game', release_date: { date: '1 Jan, 2023' } } } })
    )
    mockFetch.mockResolvedValueOnce(makeResponse({ data: { items: [
      { type: 'game-title', title: 'Remade Game', premiereYear: 2005, criticScoreSummary: { score: 96 }, slug: 'remade-game-2005' },
      { type: 'game-title', title: 'Remade Game', premiereYear: 2023, criticScoreSummary: { score: 93 }, slug: 'remade-game' },
    ] } }))

    const result = await fetchMetacriticRating('950')
    expect(result.score).toBe(93)
    expect(result.url).toBe('https://www.metacritic.com/game/remade-game/')
  })

  it('picks the Pixel Remaster over the older same-named game (FINAL FANTASY VI)', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '1173820': { success: true, data: { name: 'FINAL FANTASY VI', release_date: { date: '23 Feb, 2022' } } } })
    )
    mockFetch.mockResolvedValueOnce(makeResponse({ data: { items: [
      { type: 'game-title', title: 'Final Fantasy VI Pixel Remaster', premiereYear: 2022, criticScoreSummary: { score: 87 }, slug: 'final-fantasy-vi-pixel-remaster' },
      { type: 'game-title', title: 'Final Fantasy VI', premiereYear: 2007, criticScoreSummary: { score: 92 }, slug: 'final-fantasy-vi' },
    ] } }))

    const result = await fetchMetacriticRating('1173820')
    expect(result.score).toBe(87)
    expect(result.url).toBe('https://www.metacritic.com/game/final-fantasy-vi-pixel-remaster/')
  })

  it('matches a title Steam suffixes with "(year)" by that year', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '42680': { success: true, data: { name: 'Call of Duty®: Modern Warfare® 3 (2011)', release_date: { date: '8 Nov, 2011' } } } })
    )
    mockFetch.mockResolvedValueOnce(makeResponse({ data: { items: [
      { type: 'game-title', title: 'Call of Duty: Modern Warfare III', premiereYear: 2023, criticScoreSummary: { score: 56 }, slug: 'mw3-2023' },
      { type: 'game-title', title: 'Call of Duty: Modern Warfare 3', premiereYear: 2011, criticScoreSummary: { score: 78 }, slug: 'call-of-duty-modern-warfare-3' },
    ] } }))
    const result = await fetchMetacriticRating('42680')
    expect(result.score).toBe(78)
  })

  it('accepts a one-letter slip in the fallback title only when premiereYear matches', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse({ '960': { success: true, data: { name: 'Typo Chronicle', release_date: { date: '1 Jan, 2024' } } } })
    )
    mockFetch.mockResolvedValueOnce(makeResponse({ data: { items: [
      { type: 'game-title', title: 'Typo Chronicles', premiereYear: 2015, criticScoreSummary: { score: 60 }, slug: 'old' },
      { type: 'game-title', title: 'Typo Chronicles', premiereYear: 2024, criticScoreSummary: { score: 81 }, slug: 'typo-chronicles' },
    ] } }))

    const result = await fetchMetacriticRating('960')
    expect(result.score).toBe(81)
    expect(result.url).toBe('https://www.metacritic.com/game/typo-chronicles/')
  })

  it('searches by the library name when the game has no store page (delisted)', async () => {
    setLibraryName('9930', 'Test Drive Unlimited 2')
    mockFetch.mockResolvedValueOnce(makeResponse({ '9930': { success: false } }))
    mockFetch.mockResolvedValueOnce(makeResponse({ data: { items: [
      { type: 'game-title', title: 'Test Drive Unlimited 2', premiereYear: 2011, criticScoreSummary: { score: 72 }, slug: 'test-drive-unlimited-2' },
    ] } }))
    const result = await fetchMetacriticRating('9930')
    expect(result.score).toBe(72)
    expect(result.url).toBe('https://www.metacritic.com/game/test-drive-unlimited-2/')
  })
})
