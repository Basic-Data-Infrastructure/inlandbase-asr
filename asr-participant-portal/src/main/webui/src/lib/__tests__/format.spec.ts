import { describe, expect, it } from 'vitest'

import { activityBucket, formatDate, formatDateTime, formatFileSize, formatFileSizeLimit, initials, regionName, shortRef } from '@/lib/format'

const NOW = new Date('2026-07-14T12:00:00Z')

describe('regionName', () => {
  it('is empty for an undefined code', () => {
    expect(regionName(undefined, 'en-GB')).toBe('')
  })

  it('never returns a stale name from a different locale (the memo key)', () => {
    // The only failure mode a per-locale memoization can introduce: keying
    // the cached Intl.DisplayNames on the wrong locale and reusing another
    // locale's formatter.
    expect(regionName('DE', 'nl-NL')).toBe('Duitsland')
    expect(regionName('DE', 'de-DE')).toBe('Deutschland')
    expect(regionName('DE', 'nl-NL')).toBe('Duitsland')
  })
})

describe('shortRef', () => {
  it('takes the first 8 hex chars of the request UUID (DESIGN-FEEDBACK #3)', () => {
    expect(shortRef('3c9f21ab-1111-2222-3333-444444444444')).toBe('3c9f21ab')
  })

  it('is empty for a missing id', () => {
    expect(shortRef(undefined)).toBe('')
  })
})

describe('initials', () => {
  it('takes the first letter of the first and last word', () => {
    expect(initials('Anneke Boekeloo-van der Smit')).toBe('AS')
  })

  it('handles a single-word name', () => {
    expect(initials('anneke')).toBe('A')
  })

  it('is empty for a blank name', () => {
    expect(initials('  ')).toBe('')
  })
})

describe('formatDate', () => {
  it('formats an instant as a short en-GB date', () => {
    expect(formatDate('2026-07-02T09:14:00Z', 'en-GB')).toBe('2 Jul 2026')
  })

  it('formats per locale', () => {
    expect(formatDate('2026-07-02T09:14:00Z', 'nl-NL')).toBe('2 jul 2026')
  })
})

// Coding standards §2.5: an absolute timestamp names its time zone.
describe('formatDateTime', () => {
  const iso = '2026-10-13T12:05:00Z'
  const zone = (locale: string) =>
    new Intl.DateTimeFormat(locale, { timeZoneName: 'short' })
      .formatToParts(new Date(iso))
      .find((part) => part.type === 'timeZoneName')!.value

  it.each(['en-GB', 'nl-NL', 'de-DE'])('ends a %s date and time with the time zone', (locale) => {
    expect(formatDateTime(iso, locale)).toMatch(new RegExp(`\\d{2}:\\d{2} ${zone(locale)}$`))
  })
})

describe('activityBucket', () => {
  // Design rule: relative while recent (<7 days), absolute date once older.
  it('buckets same-day activity as today', () => {
    expect(activityBucket('2026-07-14T08:00:00Z', NOW)).toEqual({ kind: 'today' })
  })

  it('buckets one day ago as yesterday', () => {
    expect(activityBucket('2026-07-13T10:00:00Z', NOW)).toEqual({ kind: 'yesterday' })
  })

  it('buckets 2-6 days ago as a day count', () => {
    expect(activityBucket('2026-07-11T10:00:00Z', NOW)).toEqual({ kind: 'daysAgo', days: 3 })
  })

  it('falls back to the absolute date from 7 days on', () => {
    expect(activityBucket('2026-07-05T10:00:00Z', NOW)).toEqual({
      kind: 'date',
      iso: '2026-07-05T10:00:00Z',
    })
  })
})

describe('formatFileSize', () => {
  it.each([
    ['en-GB', '1.5 MB'],
    ['nl-NL', '1,5 MB'],
    ['de-DE', '1,5 MB'],
  ])('writes 1.5 MiB with the %s decimal separator', (locale, expected) => {
    expect(formatFileSize(1572864, locale)).toBe(expected)
  })

  it('keeps whole bytes without a fraction and rejects nonsense', () => {
    expect(formatFileSize(512, 'nl-NL')).toBe('512 B')
    expect(formatFileSize(-1, 'nl-NL')).toBe('')
    expect(formatFileSize(Number.NaN, 'nl-NL')).toBe('')
  })
})

describe('formatFileSizeLimit', () => {
  it.each(['en-GB', 'nl-NL', 'de-DE'])('writes 5 MiB without a decimal in %s', (locale) => {
    expect(formatFileSizeLimit(5242880, locale)).toBe('5 MB')
  })

  it('writes a limit a few bytes off a round number without a decimal', () => {
    expect(formatFileSizeLimit(10485759, 'nl-NL')).toBe('10 MB')
  })

  it('keeps one decimal for a fractional limit and rejects nonsense', () => {
    expect(formatFileSizeLimit(1572864, 'nl-NL')).toBe('1,5 MB')
    expect(formatFileSizeLimit(-1, 'nl-NL')).toBe('')
  })
})
