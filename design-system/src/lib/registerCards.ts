import type { DataCardRow } from '@/components/DataCard.vue'
import { formatDate } from '@/lib/format'
import type { ReviewTone } from '@/lib/reviewTone'

/**
 * The rows of the register's two cards, the extract and the fetched identifiers, built once for every page that shows
 * them (a request's review, a participant's detail), so the two pages cannot drift apart (designer: "it needs to be the
 * same thing").
 */

type Translate = (key: string, named?: Record<string, unknown>) => string

/** The register's own data, as the extract evidence carries it. */
export interface ExtractDetails {
  registrationNumber?: string
  statutoryName?: string
  officialName?: string
  legalForm?: string
  establishmentNumber?: string
  address?: string
  registrationStartDate?: string
  registrationEndDate?: string | null
}

/**
 * The register's structured data from an extract's details; empty for an uploaded extract, which is a file rather
 * than data.
 */
export function extractDetailsOf(details: unknown): ExtractDetails {
  const all = (details ?? {}) as ExtractDetails & { documentId?: string }
  return all.documentId ? {} : all
}

/**
 * The extract card's rows, as the KvK's own site lists them: name, number, legal form, registration status (a
 * strike-off in bold), the establishment number when there is one, and the address. None without a name or number.
 */
export function registerExtractRows<T = unknown>(
  t: Translate,
  locale: string,
  extract: ExtractDetails,
  registerIdLabel: string,
): DataCardRow<T>[] {
  if (!extract.registrationNumber && !extract.statutoryName) return []
  const date = (iso: string) => formatDate(iso, locale)
  return [
    { label: t('details.review.field.statutoryName'), value: extract.statutoryName ?? '—' },
    { label: registerIdLabel, value: extract.registrationNumber ?? '—' },
    { label: t('details.review.field.legalForm'), value: extract.legalForm ?? '—' },
    {
      strong: !!extract.registrationEndDate,
      label: t('details.review.field.registrationStatus'),
      value: extract.registrationEndDate
        ? t('details.review.field.deregisteredOn', { date: date(extract.registrationEndDate) })
        : extract.registrationStartDate
          ? t('details.review.field.registeredOn', { date: date(extract.registrationStartDate) })
          : t('details.review.field.registered'),
    },
    ...(extract.establishmentNumber
      ? [{ label: t('details.review.field.establishmentNumber'), value: extract.establishmentNumber }]
      : []),
    { label: t('details.review.field.address'), value: extract.address ?? '—' },
  ]
}

/** The identifiers card's rows, in order: the KBO number (only where no extract shows it), EUID, LEI, btw. */
export const IDENTIFIER_KEYS = ['kbo', 'euid', 'lei', 'vat'] as const
export type IdentifierKey = (typeof IDENTIFIER_KEYS)[number]

/** Where a fetched number stands. */
export type IdentifierState = 'verified' | 'invalid' | 'pending' | 'notFound'

/**
 * One row of the identifiers card: the number, and a pill saying whether it holds. Hovering the pill names where the
 * number came from or, when it does not hold, what is wrong (`reason` when the page knows it), on one line.
 */
export function identifierRow(
  t: Translate,
  row: { key: IdentifierKey; number: string | undefined; state: IdentifierState; tone: ReviewTone; reason?: string },
): DataCardRow {
  const source = t(`details.review.identifier.source.${row.key}`)
  const tip =
    row.state === 'verified'
      ? t('details.review.identifier.sourceLine', { source })
      : row.reason || t(`details.review.identifier.why.${row.state}`, { source })
  return {
    label: t(`details.review.minor.${row.key}`),
    value: row.number ?? '—',
    status: { tone: row.tone, label: t(`details.review.identifier.state.${row.state}`), tip },
  }
}
