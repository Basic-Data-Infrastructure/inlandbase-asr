import type { Evidence } from '../types'
import type { MockQueueRow } from './fixtures'
import { APPLICANT_TAGGED_REQUEST_BY_COUNTRY } from './applicantTaggedRequests'
import { registerExtract } from './reviewScenarios'

/** A register the system looks an applicant up in by itself. */
export type CheckedRegister = 'KvK' | 'KBO' | 'VIES' | 'GLEIF'

/**
 * One automatic look-up of an applicant in one register, and what came back.
 * `found`: the register knows them and agrees; `differentName` / `differentAddress`: it knows them under another name or
 * address than they entered; `differentNameAndAddress`: both; `struckOff`: the company is no longer registered; `notFound`: it has no entry (for VIES: the VAT number is not valid); `failed`: it gave no
 * answer.
 */
export interface MockRegisterCheck {
  readonly id: string
  readonly register: CheckedRegister
  readonly result: 'found' | 'differentName' | 'differentAddress' | 'differentNameAndAddress' | 'struckOff' | 'notFound' | 'failed'
  /** When the look-up ran, ISO date-time. */
  readonly ranAt: string
  /** The number that was looked up, or the one the register gave. */
  readonly number?: string
  /** The name the register gave with the number. */
  readonly name?: string
  /** Everything a trade register returned. */
  readonly extract?: Evidence
}

const MINUTE_MS = 60_000

/** The Belgian requests in `fixtures.ts` the review sent back, and declined because no register knew the company. */
const SENT_BACK_REQUEST_ID = '33333333-3333-3333-3333-333333333333'
const DECLINED_REQUEST_ID = '55555555-5555-5555-5555-555555555555'
/** The cancelled request, whose register entry has moved on, and the archived one, whose company was struck off. */
const CANCELLED_REQUEST_ID = '66666666-6666-6666-6666-666666666666'
const ARCHIVED_REQUEST_ID = '77777777-7777-7777-7777-777777777777'

/**
 * The look-ups of a submitted request, newest first. MOCK DESIGN: the service keeps runs for the administrator only; the
 * applicant's own list is a backend ask. A register that answered is not asked again, one that failed is. Germany has
 * no register the system can ask.
 */
export function buildRegisterChecks(row: MockQueueRow): MockRegisterCheck[] {
  const submitted = Date.parse(row.submittedAt ?? '')
  const country = row.intakeCountry
  if (Number.isNaN(submitted) || (country !== 'NL' && country !== 'BE')) return []

  const number = row.identifiers?.[0]?.identifierUri?.value ?? ''
  const checks: MockRegisterCheck[] = []
  const add = (minutes: number, register: CheckedRegister, result: MockRegisterCheck['result'], more: Partial<MockRegisterCheck> = {}) => {
    const ranAt = new Date(submitted + minutes * MINUTE_MS).toISOString()
    checks.unshift({
      id: `${row.id}-${checks.length}`,
      register,
      result,
      ranAt,
      ...more,
      ...(more.extract && { extract: { ...more.extract, createdAt: ranAt } }),
    })
  }
  const extract = (changed: Record<string, string> = {}, state: 'found' | 'dissolved' = 'found') => {
    const answer = registerExtract(row, Date.now(), state)
    return { extract: { ...answer, details: { ...answer.details, ...changed } } }
  }
  const tradeRegister = country === 'NL' ? 'KvK' : 'KBO'
  const vat = { number: `BE${number}`, name: row.legalName ?? undefined }

  switch (row.id) {
    case APPLICANT_TAGGED_REQUEST_BY_COUNTRY.NL:
      add(1, 'KvK', 'failed')
      add(1, 'GLEIF', 'found', { number: '724500VKKSH9QOLTFR81' })
      add(42, 'KvK', 'found', extract())
      break
    case APPLICANT_TAGGED_REQUEST_BY_COUNTRY.BE:
      add(1, 'KBO', 'found', extract())
      for (const minutes of [1, 38, 190, 325]) add(minutes, 'VIES', 'failed')
      add(960, 'VIES', 'found', vat)
      break
    case SENT_BACK_REQUEST_ID:
      add(1, 'KBO', 'differentAddress', extract({ address: 'Noorderlaan 87, 2030 Antwerpen' }))
      add(1, 'VIES', 'found', vat)
      break
    case DECLINED_REQUEST_ID:
      add(1, 'KBO', 'notFound', { number })
      add(1, 'VIES', 'notFound', { number: vat.number })
      break
    case CANCELLED_REQUEST_ID:
      add(1, tradeRegister, 'differentNameAndAddress', extract({ statutoryName: 'Withdrawn Holding B.V.', address: 'Stationsplein 45, 3013 AK Rotterdam' }))
      break
    case ARCHIVED_REQUEST_ID:
      add(1, tradeRegister, 'struckOff', extract({}, 'dissolved'))
      break
    default:
      add(1, tradeRegister, 'found', extract())
  }
  return checks
}
