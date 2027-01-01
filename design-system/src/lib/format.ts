/**
 * Presentation formatting for the admin screens. The reference is the request
 * UUID's first 8 hex chars (DESIGN-FEEDBACK #3 — no invented numeric refs);
 * activity timestamps read relative while recent and absolute once older,
 * exactly the design's rule (relative < 7 days).
 */

const RELATIVE_WINDOW_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

export function shortRef(requestId: string | undefined): string {
  return requestId?.slice(0, 8) ?? ''
}

const FILE_SIZE_UNITS = ['B', 'KB', 'MB', 'GB'] as const

function scaleBytes(bytes: number): { value: number; unit: (typeof FILE_SIZE_UNITS)[number] } {
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < FILE_SIZE_UNITS.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return { value, unit: FILE_SIZE_UNITS[unitIndex] }
}

function writeSize(bytes: number, locale: string, fractionDigits: (value: number, unit: string) => number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  const { value, unit } = scaleBytes(bytes)
  const digits = fractionDigits(value, unit)
  const rounded = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(value)
  return `${rounded} ${unit}`
}

/** A byte count as a one-decimal, unit-scaled string in the active locale (`1536`, `nl-NL` -> `1,5 KB`). */
/** A long id cut to its start and end (`00000000-00…000f01`), for a row that only needs to tell ids apart. */
export function shortId(id: string): string {
  return id.length > 18 ? `${id.slice(0, 11)}…${id.slice(-6)}` : id
}

export function formatFileSize(bytes: number, locale: string): string {
  return writeSize(bytes, locale, (_value, unit) => (unit === 'B' ? 0 : 1))
}

/** A size limit, without a decimal when it is a whole number of its unit (`5242880` -> `5 MB`). */
export function formatFileSizeLimit(bytes: number, locale: string): string {
  return writeSize(bytes, locale, (value, unit) => (unit === 'B' || Number.isInteger(Math.round(value * 10) / 10) ? 0 : 1))
}

const DATE_PARTS: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
const TIME_PARTS: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: false }

export function formatDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, DATE_PARTS).format(new Date(iso))
}

/**
 * An ISO instant's date, 24-hour clock time and time zone in the active locale,
 * e.g. "13 Oct 2026, 14:05 CEST".
 */
export function formatDateTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { ...DATE_PARTS, ...TIME_PARTS, timeZoneName: 'short' }).format(
    new Date(iso),
  )
}

/** The 24-hour clock time of an ISO instant in the active locale, e.g. "10:00". */
export function formatTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, TIME_PARTS).format(new Date(iso))
}

// One Intl.DisplayNames per locale, reused rather than reconstructed on every
// call — the queue's country sort comparator (COMP-497) calls regionName once
// per pairwise comparison, so an unmemoized formatter would allocate O(n log n)
// instances during a single sort.
const REGION_DISPLAY_NAMES = new Map<string, Intl.DisplayNames>()

/** Localized country name for an ISO 3166-1 alpha-2 code (e.g. intakeCountry). */
export function regionName(code: string | null | undefined, locale: string): string {
  if (!code) return ''
  let displayNames = REGION_DISPLAY_NAMES.get(locale)
  if (!displayNames) {
    displayNames = new Intl.DisplayNames([locale], { type: 'region' })
    REGION_DISPLAY_NAMES.set(locale, displayNames)
  }
  return displayNames.of(code) ?? code
}

export type ActivityBucket =
  | { kind: 'today' }
  | { kind: 'yesterday' }
  | { kind: 'daysAgo'; days: number }
  | { kind: 'date'; iso: string }

/** Avatar initials from a display name: first letter of the first and last word. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const first = words[0][0]
  return (words.length === 1 ? first : first + words[words.length - 1][0]).toUpperCase()
}

/** Buckets an instant for display; the caller translates the bucket. */
export function activityBucket(iso: string, now: Date): ActivityBucket {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(new Date(iso))) / DAY_MS)
  if (days <= 0) return { kind: 'today' }
  if (days === 1) return { kind: 'yesterday' }
  if (days < RELATIVE_WINDOW_DAYS) return { kind: 'daysAgo', days }
  return { kind: 'date', iso }
}
