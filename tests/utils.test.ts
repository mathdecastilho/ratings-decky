import { describe, it, expect } from 'vitest'
import { sanitizeName, splitRegionalTitles, stripEdition, searchQuery, nameCandidates, pickMatch, isRerelease, isNearMatch, splitTitleYear, isSeriesDropped, looseMatchYear } from '../src/utils'

describe('sanitizeName', () => {
  it('lowercases the input', () => {
    expect(sanitizeName('Hello World')).toBe('hello world')
  })

  it('removes symbols and punctuation', () => {
    expect(sanitizeName('Elden Ring: Shadow of the Erdtree')).toBe('elden ring shadow of erdtree')
  })

  it('collapses multiple spaces into one', () => {
    expect(sanitizeName('God  of   War')).toBe('god of war')
  })

  it('trims leading and trailing whitespace', () => {
    expect(sanitizeName('  Hades  ')).toBe('hades')
  })

  it('handles names with numbers', () => {
    expect(sanitizeName('Halo 3: ODST')).toBe('halo 3 odst')
  })

  it('handles empty string', () => {
    expect(sanitizeName('')).toBe('')
  })

  it('handles string with only symbols', () => {
    expect(sanitizeName('!@#$%')).toBe('')
  })

  it('preserves alphanumeric characters', () => {
    expect(sanitizeName('GTA5')).toBe('gta5')
  })
})

describe('sanitizeName (real-world Steam names)', () => {
  it('treats punctuation without spaces as a word break', () => {
    expect(sanitizeName('NieR:Automata™')).toBe(sanitizeName('Nier: Automata'))
  })

  it('ignores trademark symbols', () => {
    expect(sanitizeName('DARK SOULS™ III')).toBe(sanitizeName('Dark Souls III'))
  })

  it('treats straight and curly apostrophes alike', () => {
    expect(sanitizeName('Marvel’s Spider-Man')).toBe(sanitizeName("Marvel's Spider-Man"))
  })

  it('strips accents instead of dropping the letter', () => {
    expect(sanitizeName('Pokémon')).toBe('pokemon')
  })
})

describe('stripEdition', () => {
  it('strips a GOTY edition suffix', () => {
    expect(stripEdition('Sekiro™: Shadows Die Twice - GOTY Edition')).toBe('Sekiro™: Shadows Die Twice')
  })

  it("strips a director's cut suffix", () => {
    expect(stripEdition("Ghost of Tsushima DIRECTOR'S CUT")).toBe('Ghost of Tsushima')
  })

  it('strips a Game of the Year Edition suffix', () => {
    expect(stripEdition('Batman: Arkham City - Game of the Year Edition')).toBe('Batman: Arkham City')
  })

  it('returns null when there is no edition suffix', () => {
    expect(stripEdition('Hollow Knight')).toBeNull()
  })
})

describe('searchQuery', () => {
  it('removes characters that break search APIs', () => {
    expect(searchQuery("Who's Lila?")).toBe("Who's Lila")
    expect(searchQuery('NieR:Automata™')).toBe('NieR:Automata')
  })
})

describe('nameCandidates', () => {
  it('returns the full name then the base name', () => {
    expect(nameCandidates('Sekiro: Shadows Die Twice - GOTY Edition')).toEqual([
      'Sekiro: Shadows Die Twice - GOTY Edition',
      'Sekiro: Shadows Die Twice',
    ])
  })

  it('returns only the name when there is no suffix', () => {
    expect(nameCandidates('Celeste')).toEqual(['Celeste'])
  })
})

describe('pickMatch', () => {
  const byName = (r: { name: string }) => r.name
  const byYear = (r: { year?: number }) => r.year

  it('prefers "<name> (<year>)" for a remake that shares the original title', () => {
    const results = [{ name: 'Resident Evil 4' }, { name: 'Resident Evil 4 VR' }, { name: 'Resident Evil 4 (2023)' }]
    expect(pickMatch(results, 'Resident Evil 4', 2023, byName)?.name).toBe('Resident Evil 4 (2023)')
  })

  it("prefers the exact-name result with Steam's release year", () => {
    const results = [{ name: 'Resident Evil 4', year: 2005 }, { name: 'Resident Evil 4', year: 2023 }]
    expect(pickMatch(results, 'Resident Evil 4', 2023, byName, byYear)?.year).toBe(2023)
  })

  it('falls back to the first exact match when no year matches (e.g. later PC port)', () => {
    const results = [{ name: 'Persona 5 Royal', year: 2020 }]
    expect(pickMatch(results, 'Persona 5 Royal', 2022, byName, byYear)?.name).toBe('Persona 5 Royal')
  })

  it('ignores the year when it is unknown', () => {
    const results = [{ name: 'Resident Evil 4' }, { name: 'Resident Evil 4 (2023)' }]
    expect(pickMatch(results, 'Resident Evil 4', null, byName)?.name).toBe('Resident Evil 4')
  })

  it('returns null when nothing matches', () => {
    expect(pickMatch([{ name: 'Resident Evil 5' }], 'Resident Evil 4', 2023, byName)).toBeNull()
  })
})

describe('isRerelease', () => {
  it.each([
    ['Final Fantasy VI Pixel Remaster', true],
    ['FINAL FANTASY VI REMASTERED', true],
    ['Final Fantasy VI HD', true],
    ['Final Fantasy VI Remake', false],
    ['Final Fantasy VII', false],
    ['Final Fantasy VI', false],
  ])('%s -> %s', (result, expected) => {
    expect(isRerelease(result, 'FINAL FANTASY VI')).toBe(expected)
  })
})

describe('pickMatch (re-releases)', () => {
  const byName = (r: { name: string }) => r.name
  const byYear = (r: { year?: number }) => r.year

  it('picks the Pixel Remaster when it matches the Steam year and the plain entry does not', () => {
    const results = [
      { name: 'Final Fantasy VI', year: 2007 },
      { name: 'Final Fantasy VI Pixel Remaster', year: 2022 },
    ]
    expect(pickMatch(results, 'FINAL FANTASY VI', 2022, byName, byYear)?.name).toBe('Final Fantasy VI Pixel Remaster')
  })

  it('keeps the plain entry when its year matches Steam (original PC port)', () => {
    const results = [
      { name: 'Final Fantasy VII', year: 2013 },
      { name: 'Final Fantasy VII Remastered', year: 2014 },
    ]
    expect(pickMatch(results, 'Final Fantasy VII', 2013, byName, byYear)?.name).toBe('Final Fantasy VII')
  })

  it('keeps the plain entry when the re-release year does not match Steam either', () => {
    const results = [
      { name: 'Final Fantasy VIII', year: 1999 },
      { name: 'Final Fantasy VIII Remastered', year: 2019 },
    ]
    expect(pickMatch(results, 'Final Fantasy VIII', 2013, byName, byYear)?.name).toBe('Final Fantasy VIII')
  })

  it('never picks a re-release without year information', () => {
    const results = [{ name: 'Final Fantasy VI' }, { name: 'Final Fantasy VI Pixel Remaster' }]
    expect(pickMatch(results, 'FINAL FANTASY VI', 2022, byName)?.name).toBe('Final Fantasy VI')
  })
})

describe('isNearMatch', () => {
  it.each([
    ['Eiyuden Chronicles: Hundred Heroes', 'Eiyuden Chronicle: Hundred Heroes', true],
    ['Star Wars Outlaw', 'Star Wars Outlaws', true],
    ['Colour Quest', 'Color Quest', true],
    ['Final Fantasy V', 'Final Fantasy VI', false],
    ['Portal', 'Portal 2', false],
    ['Hades', 'Hades II', false],
    ['Persona 4 Golden', 'Persona 5 Golden', false],
    ['Dark Souls', 'Dark Soul', true],
    ['Dark Soul Remastered', 'Dark Souls Remastered Edition', false],
    ['Mega Man X', 'Mega Man Z', false],
    ['It Takes Two', 'Is Takes Two', false],
    ['Eiyuden Chronicle: Hundred Heroes', 'Eiyuden Chronicle: Hundred Heroes', false],
    ['Eiyuden Chronicles: Hundred Hero', 'Eiyuden Chronicle: Hundred Heroes', false],
  ])('%s vs %s -> %s', (result, name, expected) => {
    expect(isNearMatch(result, name)).toBe(expected)
  })
})

describe('sanitizeName (articles)', () => {
  it('ignores "the", "a" and "an"', () => {
    expect(sanitizeName('Fatal Frame: Maiden of the Black Water')).toBe(sanitizeName('Fatal Frame: Maiden of Black Water'))
    expect(sanitizeName('A Plague Tale: Innocence')).toBe('plague tale innocence')
  })

  it('keeps a title made only of articles', () => {
    expect(sanitizeName('The')).toBe('the')
  })
})

describe('splitRegionalTitles', () => {
  it('splits "A / B: Subtitle" into each regional title', () => {
    expect(splitRegionalTitles('FATAL FRAME / PROJECT ZERO: Maiden of Black Water')).toEqual([
      'FATAL FRAME: Maiden of Black Water',
      'PROJECT ZERO: Maiden of Black Water',
    ])
  })

  it('leaves a slash without spaces alone', () => {
    expect(splitRegionalTitles('Fate/stay night REMASTERED')).toEqual([])
  })

  it('returns nothing when there is no slash', () => {
    expect(splitRegionalTitles('Hades')).toEqual([])
  })
})

describe('nameCandidates (regional titles)', () => {
  it('tries the full name, then each regional title', () => {
    expect(nameCandidates('FATAL FRAME / PROJECT ZERO: Maiden of Black Water')).toEqual([
      'FATAL FRAME / PROJECT ZERO: Maiden of Black Water',
      'FATAL FRAME: Maiden of Black Water',
      'PROJECT ZERO: Maiden of Black Water',
    ])
  })
})

describe('platform tags and Final Cut', () => {
  it('ignores a platform tag at the end of a title', () => {
    expect(sanitizeName('Danganronpa 2: Goodbye Despair (PC Edition)')).toBe(sanitizeName('Danganronpa 2: Goodbye Despair'))
    expect(sanitizeName('Some Game (PC)')).toBe(sanitizeName('Some Game'))
    expect(sanitizeName('Some Game (Steam Edition)')).toBe(sanitizeName('Some Game'))
  })

  it('keeps other parentheses', () => {
    expect(sanitizeName('Resident Evil 4 (2005)')).not.toBe(sanitizeName('Resident Evil 4'))
  })

  it('treats "Final Cut" as an edition suffix', () => {
    expect(stripEdition('Tunguska: The Visitation - Final Cut')).toBe('Tunguska: The Visitation')
    expect(stripEdition('Disco Elysium - The Final Cut')).toBe('Disco Elysium')
  })
})

describe('numerals, "&", "Version" and generic subtitles', () => {
  it('writes roman numerals from II up as digits', () => {
    expect(sanitizeName('Wolfenstein II: The New Colossus')).toBe(sanitizeName('Wolfenstein 2: The New Colossus'))
    expect(sanitizeName('Ni no Kuni™ II: Revenant Kingdom')).toBe(sanitizeName('Ni no Kuni 2: Revenant Kingdom'))
    expect(sanitizeName('FINAL FANTASY VIII')).toBe('final fantasy 8')
  })

  it('keeps a lone I, V or X as a letter', () => {
    expect(sanitizeName('Mega Man X')).toBe('mega man x')
    expect(sanitizeName('Final Fantasy V')).not.toBe(sanitizeName('Final Fantasy 5 something'))
    expect(sanitizeName('Final Fantasy VI')).not.toBe(sanitizeName('Final Fantasy VII'))
  })

  it('reads "&" as "and"', () => {
    expect(sanitizeName('Tales & Tactics')).toBe(sanitizeName('Tales And Tactics'))
    expect(sanitizeName('Swords & Soldiers HD')).toBe(sanitizeName('Swords and Soldiers HD'))
  })

  it('strips a "... Version" suffix', () => {
    expect(stripEdition('METAL GEAR SOLID 3: Snake Eater - Master Collection Version')).toBe('METAL GEAR SOLID 3: Snake Eater')
  })

  it('strips a generic subtitle only after a separator', () => {
    expect(stripEdition('Odysseus Kosmos and his Robot Quest: Adventure Game')).toBe('Odysseus Kosmos and his Robot Quest')
    expect(stripEdition('Stick Fight: The Game')).toBe('Stick Fight')
    expect(stripEdition('The Game')).toBeNull()
    expect(stripEdition('Card Game')).toBeNull()
  })
})

describe('year-checked loose matches', () => {
  it('splits a year off the title', () => {
    expect(splitTitleYear('Call of Duty®: Modern Warfare® 3 (2011)')).toEqual({ title: 'Call of Duty®: Modern Warfare® 3', year: 2011 })
    expect(splitTitleYear('Risk of Rain')).toBeNull()
  })

  it('matches a title with its series name dropped', () => {
    expect(isSeriesDropped('Zero Time Dilemma', 'Zero Escape: Zero Time Dilemma')).toBe(true)
    expect(isSeriesDropped('The Dark Pictures: Man of Medan', 'The Dark Pictures Anthology: Man of Medan')).toBe(true)
  })

  it('does not drop a subtitle, a number, or leave a one-word title', () => {
    expect(isSeriesDropped('Half-Life', 'Half-Life: Opposing Force')).toBe(false)
    expect(isSeriesDropped('Alyx', 'Half-Life: Alyx')).toBe(false)
    expect(isSeriesDropped('Wild Terra: New Lands', 'Wild Terra 2: New Lands')).toBe(false)
    expect(isSeriesDropped('Zero Escape: Zero Time Dilemma', 'Zero Escape: Zero Time Dilemma')).toBe(false)
  })

  it('returns the year a loose match must have', () => {
    expect(looseMatchYear('Risk of Rain', 'Risk of Rain (2013)', 2013)).toBe(2013)
    expect(looseMatchYear('Call of Duty: Modern Warfare 3', 'Call of Duty: Modern Warfare 3 (2011)', null)).toBe(2011)
    expect(looseMatchYear('Zero Time Dilemma', 'Zero Escape: Zero Time Dilemma', 2016)).toBe(2016)
    expect(looseMatchYear('Zero Time Dilemma', 'Zero Escape: Zero Time Dilemma', null)).toBeNull()
    expect(looseMatchYear('Hotline Miami Collection', 'Hotline Miami', 2012)).toBeNull()
  })
})
