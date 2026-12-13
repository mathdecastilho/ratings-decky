const ARTICLES = new Set(['the', 'a', 'an'])

const ROMAN_NUMERALS: Record<string, string> = {
  ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9',
  xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16', xvii: '17', xviii: '18', xix: '19', xx: '20',
}

// Normalizes a game name for comparison: strips accents, trademark symbols and
// apostrophes, turns any other punctuation into a word break, drops articles
// ("the", "a", "an"), writes roman numerals from II up as digits, and lowercases.
// "NieR:Automata™" and "Nier: Automata" both become "nier automata".
export function sanitizeName(name: string): string {
  return name
    // A platform tag on the review site's title: "Danganronpa 2: Goodbye Despair (PC Edition)"
    .replace(/\s*\((?:pc|windows|steam)(?:\s+(?:edition|version))?\)\s*$/i, '')
    .replace(/[™®©'’`]/g, '')
    // "Tales & Tactics" is "Tales And Tactics"
    .replace(/&/g, ' and ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .split(' ')
    // Articles are dropped: OpenCritic lists Steam's "...: Maiden of Black Water" as
    // "...: Maiden of the Black Water"
    .filter((word, _, words) => !ARTICLES.has(word) || words.every((w) => ARTICLES.has(w)))
    // Roman numerals from II up count as numbers: "Wolfenstein II" is "Wolfenstein 2".
    // A lone I, V or X stays a letter ("Mega Man X" is not "Mega Man 10").
    .map((word) => ROMAN_NUMERALS[word] ?? word)
    .join(' ')
}

// Edition/re-release suffixes that Steam often appends but review sites list
// under the base game, e.g. "Sekiro™: Shadows Die Twice - GOTY Edition".
const EDITION_SUFFIX =
  /\s*[-–—:]?\s*(?:the\s+)?(?:game\s+of\s+the\s+year(?:\s+edition)?|goty(?:\s+edition)?|[\w'’]+\s+edition|(?:[\w'’]+\s+){1,2}version|director['’]?s\s+cut|final\s+cut|remastered)\s*$/i

// A generic subtitle some review sites leave out: "Odysseus Kosmos and his Robot Quest:
// Adventure Game" is listed as "Odysseus Kosmos and his Robot Quest".
const GENERIC_SUBTITLE = /\s*[-–—:]\s*(?:the\s+|an?\s+)?(?:adventure\s+|video\s+)?game\s*$/i

// Returns the name without a trailing edition suffix, or null if there is none.
export function stripEdition(name: string): string | null {
  const stripped = name.replace(EDITION_SUFFIX, '').replace(GENERIC_SUBTITLE, '').trim()
  return stripped && stripped !== name.trim() ? stripped : null
}

// Cleans a name for use as a search query: symbols like ™ or a trailing "?"
// make some search APIs return nothing.
export function searchQuery(name: string): string {
  return name.replace(/[™®©]/g, '').replace(/[?!#%/\\]/g, ' ').replace(/\s+/g, ' ').trim()
}

// Steam lists some games under both regional titles: "FATAL FRAME / PROJECT ZERO:
// Maiden of Black Water". Review sites use one: "Fatal Frame: Maiden of Black Water".
// Returns each title on its own (the slash needs spaces, so "Fate/stay night" is kept).
export function splitRegionalTitles(name: string): string[] {
  const colon = name.indexOf(':')
  const head = colon >= 0 ? name.slice(0, colon) : name
  const tail = colon >= 0 ? name.slice(colon) : ''
  const titles = head.split(/\s+\/\s+/)
  return titles.length > 1 ? titles.map((t) => `${t.trim()}${tail}`) : []
}

// Names to try, in order: the full Steam name, each regional title on its own,
// then each of those without an edition suffix.
export function nameCandidates(name: string): string[] {
  const names = [name, ...splitRegionalTitles(name)]
  const all = [...names, ...names.map(stripEdition).filter((n): n is string => n !== null)]
  const seen = new Set<string>()
  return all.filter((n) => {
    const key = sanitizeName(n)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// Re-releases that review sites list separately but Steam may sell under the plain
// title: Steam's 2022 "FINAL FANTASY VI" is the "Final Fantasy VI Pixel Remaster".
// "Remake" is deliberately absent: a remake is a different game (FF VII vs FF VII Remake).
const RERELEASE_SUFFIX = /^(?:pixel remaster|remaster(?:ed)?|hd(?: remaster(?:ed)?)?)$/

// True when `resultName` is `name` plus a re-release suffix ("... Pixel Remaster").
export function isRerelease(resultName: string, name: string): boolean {
  const result = sanitizeName(resultName)
  const base = sanitizeName(name)
  return result.startsWith(base + ' ') && RERELEASE_SUFFIX.test(result.slice(base.length + 1))
}

export const nearYear = (a: number | null | undefined, b: number) =>
  typeof a === 'number' && Math.abs(a - b) <= 1

// Picks the search result for `name`, preferring the same release as on Steam.
// Review sites tell same-titled releases apart by year or by a suffix:
// Steam's 2023 "Resident Evil 4" is OpenCritic's "Resident Evil 4 (2023)", and
// Steam's 2022 "FINAL FANTASY VI" is the "Final Fantasy VI Pixel Remaster".
// Order of preference:
//   1. a result named "<name> (<year>)"
//   2. an exact-name result released within a year of <year>
//   3. a re-release ("<name> Pixel Remaster") released within a year of <year>
//   4. the first exact-name result
// Steps 2-3 need `getYear`; a re-release is never picked without that year evidence,
// so PC ports released years after the console version still match by name.
export function pickMatch<T>(
  results: T[],
  name: string,
  year: number | null,
  getName: (r: T) => string,
  getYear?: (r: T) => number | null | undefined,
): T | null {
  const target = sanitizeName(name)
  if (year !== null) {
    const withYear = sanitizeName(`${name} (${year})`)
    const named = results.find((r) => sanitizeName(getName(r)) === withYear)
    if (named) return named
  }
  const exact = results.filter((r) => sanitizeName(getName(r)) === target)
  if (year !== null && getYear) {
    const sameYear = exact.find((r) => nearYear(getYear(r), year))
    if (sameYear) return sameYear
    const rerelease = results.find((r) => isRerelease(getName(r), name) && nearYear(getYear(r), year))
    if (rerelease) return rerelease
  }
  return exact[0] ?? null
}

// True when a and b differ by at most one inserted, deleted or substituted letter.
function editDistanceAtMost1(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  // Same length: one substitution; otherwise one insertion/deletion
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1)
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

const NUMERAL = /^(?:\d+|[ivx]+)$/

// True when `resultName` is `name` with a one-letter slip in a single word, e.g.
// OpenCritic's "Eiyuden Chronicles: Hundred Heroes" for Steam's "Eiyuden Chronicle:
// Hundred Heroes". Numbers and roman numerals never count ("Final Fantasy V" is not
// "Final Fantasy VI"). Callers must also check the release year before trusting it.
export function isNearMatch(resultName: string, name: string): boolean {
  const a = sanitizeName(resultName).split(' ')
  const b = sanitizeName(name).split(' ')
  if (a.length !== b.length) return false
  const differing = a.map((w, i) => [w, b[i]]).filter(([x, y]) => x !== y)
  if (differing.length !== 1) return false
  const [x, y] = differing[0]
  if (NUMERAL.test(x) || NUMERAL.test(y)) return false
  // Very short words are too ambiguous ("war" vs "wars" is fine, "it" vs "is" is not)
  if (Math.min(x.length, y.length) < 3) return false
  return editDistanceAtMost1(x, y)
}

const TITLE_YEAR = /\s*\(((?:19|20)\d{2})\)\s*$/

// Steam disambiguates some titles with a year: "Call of Duty: Modern Warfare 3 (2011)".
// Returns the title without it and the year, or null.
export function splitTitleYear(name: string): { title: string; year: number } | null {
  const m = name.match(TITLE_YEAR)
  return m ? { title: name.slice(0, m.index).trim(), year: Number(m[1]) } : null
}

// True when `resultName` is `name` without (part of) its series name, the subtitle kept:
// "Zero Escape: Zero Time Dilemma" is OpenCritic's "Zero Time Dilemma", and "The Dark
// Pictures Anthology: Man of Medan" is "The Dark Pictures: Man of Medan". The subtitle
// must be at least two words, and no number may be dropped.
export function isSeriesDropped(resultName: string, name: string): boolean {
  const colon = name.indexOf(':')
  if (colon < 0) return false
  const head = sanitizeName(name.slice(0, colon)).split(' ').filter(Boolean)
  const tail = sanitizeName(name.slice(colon + 1))
  if (tail.split(' ').length < 2) return false
  const rColon = resultName.indexOf(':')
  const rHead = rColon < 0 ? [] : sanitizeName(resultName.slice(0, rColon)).split(' ').filter(Boolean)
  const rTail = sanitizeName(rColon < 0 ? resultName : resultName.slice(rColon + 1))
  if (rTail !== tail || rHead.length >= head.length) return false
  // rHead must be head with some words left out, none of them numbers
  let i = 0
  for (const word of head) {
    if (i < rHead.length && rHead[i] === word) i++
    else if (/\d/.test(word) || NUMERAL.test(word)) return false
  }
  return i === rHead.length
}

// Matches looser than an exact title, trusted only if the result came out in the
// returned year (give or take one): a one-letter slip, a dropped series name, or the
// title without Steam's "(year)". Returns null when `resultName` is none of these, or
// no year is known to check against.
export function looseMatchYear(resultName: string, name: string, steamYear: number | null): number | null {
  const titled = splitTitleYear(name)
  if (titled && sanitizeName(resultName) === sanitizeName(titled.title)) return titled.year
  if (isNearMatch(resultName, name) || isSeriesDropped(resultName, name)) return steamYear
  return null
}
