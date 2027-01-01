import { adminOnboardingRequest, identifier } from './wire'
import type { MockQueueRow } from './fixtures'
import { eHerkenning, mandate, registerExtract, signedTerms, uploadedExtract, type ReviewAnswersSeed } from './reviewScenarios'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS

/** ISO timestamp the given distance before `now`. */
const ago = (now: number, days: number, hours = 0): string => new Date(now - days * DAY_MS - hours * HOUR_MS).toISOString()

interface SeedRow {
  readonly n: string
  readonly status: MockQueueRow['status']
  readonly legalName: string
  readonly applicantName: string
  readonly applicantEmail: string
  readonly country: 'NL' | 'BE' | 'DE'
  readonly street: string
  readonly houseNumber: string
  readonly postalCode: string
  readonly city: string
  /** The identifier as the seed stores it: scheme, value and the label the portals show. */
  readonly identifier: { readonly scheme: string; readonly value: string; readonly label: string }
  readonly days: number
  readonly hours?: number
  readonly note?: string
}

/**
 * The companies the dev preview's demo seed puts in the admin queue
 * (`asr-service/.../dev-seed/onboarding-demo-data.sql`, requests a01–a09), so the mock queue reads like the
 * environment the testers and the Playwright suites use. Same names, countries, statuses and identifiers; the
 * requests owned by the participant test user stay out, so the participant portal's mock is unchanged.
 */
const SEED: readonly SeedRow[] = [
  {
    n: 'a01',
    status: 'NeedsReview',
    legalName: 'Rotterdam Cargo Solutions B.V.',
    applicantName: 'Jan de Vries',
    applicantEmail: 'j.devries@rotterdamcargo.example',
    country: 'NL',
    street: 'Waalhaven Zuidzijde',
    houseNumber: '21',
    postalCode: '3089 JH',
    city: 'Rotterdam',
    identifier: { scheme: 'urn:iso6523:0106', value: '68750111', label: 'KvK 68750111' },
    days: 0,
    hours: 2,
  },
  {
    n: 'a02',
    status: 'NeedsReview',
    legalName: 'Veluwe Transport & Logistiek V.O.F.',
    applicantName: 'Marieke Bakker',
    applicantEmail: 'm.bakker@veluwetrans.example',
    country: 'NL',
    street: 'Industrieweg',
    houseNumber: '8',
    postalCode: '7331 EN',
    city: 'Apeldoorn',
    identifier: { scheme: 'urn:iso6523:0106', value: '69599076', label: 'KvK 69599076' },
    days: 3,
  },
  {
    n: 'a03',
    status: 'NeedsReview',
    legalName: 'Flevo Data Platform B.V.',
    applicantName: 'Pieter Jansen',
    applicantEmail: 'p.jansen@flevoplatform.example',
    country: 'NL',
    street: 'Larserpoortweg',
    houseNumber: '30',
    postalCode: '8218 NK',
    city: 'Lelystad',
    identifier: { scheme: 'urn:iso6523:0106', value: '73920485', label: 'KvK 73920485' },
    days: 5,
  },
  {
    n: 'a04',
    status: 'NeedsReview',
    legalName: 'Antwerp Freight Analytics BV',
    applicantName: 'Sofie Peeters',
    applicantEmail: 's.peeters@antwerpfreight.example',
    country: 'BE',
    street: 'Noorderlaan',
    houseNumber: '147',
    postalCode: '2030',
    city: 'Antwerpen',
    identifier: { scheme: 'urn:iso6523:0208', value: '0314595873', label: 'BCE 0314.595.873' },
    days: 6,
  },
  {
    n: 'a06',
    status: 'Declined',
    legalName: 'Snelkoerier Utrecht',
    applicantName: 'Ahmed Yilmaz',
    applicantEmail: 'info@snelkoerier.example',
    country: 'NL',
    street: 'Atoomweg',
    houseNumber: '99',
    postalCode: '3542 AB',
    city: 'Utrecht',
    identifier: { scheme: 'urn:iso6523:0106', value: '32649810', label: 'KvK 32649810' },
    days: 20,
    note: 'The KvK register lists this company as dissolved, so we cannot admit it.',
  },
  {
    n: 'a07',
    status: 'NeedsReview',
    legalName: 'Rheinland Spedition GmbH',
    applicantName: 'Dieter Beispiel',
    applicantEmail: 'd.beispiel@rheinland.example',
    country: 'DE',
    street: 'Hafenstraße',
    houseNumber: '5',
    postalCode: '50678',
    city: 'Köln',
    identifier: { scheme: 'urn:bdi:legal-id:euid', value: 'DEK1101R.HRB12345', label: 'EUID DEK1101R.HRB12345' },
    days: 1,
  },
  {
    n: 'a09',
    status: 'NeedsReview',
    legalName: 'Storingsdienst Demo B.V.',
    applicantName: 'Femke Storing',
    applicantEmail: 'f.storing@enrichfail.example',
    country: 'NL',
    street: 'Foutlaan',
    houseNumber: '13',
    postalCode: '1013 XX',
    city: 'Amsterdam',
    identifier: { scheme: 'urn:iso6523:0106', value: '90004973', label: 'KvK 90004973' },
    days: 0,
    hours: 1,
  },
]

/** Whether a request is one of the dev preview's demo companies: they get the three-step review like the fixtures. */
export const isDevSeedRequest = (id: string | undefined): boolean => SEED.some((row) => id === seedRequestId(row.n))

const seedRequestId = (n: string) => `00000${n}-0000-4000-8000-000000000${n}`

/** The dev preview's demo companies as mock queue rows, dated relative to `now` like the seed. */
export function buildDevSeedRequests(now: number = Date.now()): MockQueueRow[] {
  return SEED.map((row) => {
    const at = ago(now, row.days, row.hours ?? 0)
    const decided = row.status === 'Declined' ? ago(now, row.days - 2) : undefined
    return adminOnboardingRequest({
      id: seedRequestId(row.n),
      status: row.status,
      legalName: row.legalName,
      applicantName: row.applicantName,
      applicantEmail: row.applicantEmail,
      intakeCountry: row.country,
      countryCode: row.country,
      street: row.street,
      houseNumber: row.houseNumber,
      postalCode: row.postalCode,
      city: row.city,
      createdAt: at,
      submittedAt: at,
      updatedAt: decided ?? at,
      ...(decided ? { lastDecidedAt: decided } : {}),
      ...(row.note ? { lastDecisionNote: row.note } : {}),
      identifiers: [
        identifier({
          primary: true,
          id: `00000000-0000-4000-8000-000000000${row.n.replace('a', 'b')}`,
          label: row.identifier.label,
          identifierUri: { scheme: { value: row.identifier.scheme }, value: row.identifier.value },
          validationStatus: 'Pending',
          evidences: [],
        }),
      ],
    })
  })
}

/** Storingsdienst Demo (a09): the KvK test environment's forced-error number, so its register lookup fails. */
export const DEV_SEED_FAILED_ENRICHMENT_ID = seedRequestId('a09')

/**
 * What the seed records on each demo company beyond the request itself, as `onboarding-demo-data.sql` holds it:
 * the signature on the terms and its verdict, the eHerkenning and mandate evidence, and the decisions answered.
 * Antwerp (a04) has no signature on purpose: the seed keeps it as the case of an override at Accept. The register
 * extract is not in the seed (the service fetches it on opening), except for the declined Snelkoerier (a06), whose
 * register lists it as dissolved.
 */
export function applyDevSeedReview(row: MockQueueRow, now: number): ReviewAnswersSeed | undefined {
  const n = SEED.find((seed) => row.id === seedRequestId(seed.n))?.n
  if (!n) return undefined
  const identifier = row.identifiers![0]!
  const nothing: ReviewAnswersSeed = { decisions: {}, judgements: {} }
  switch (n) {
    case 'a03':
      // Mid-review: the administrator verified the signed terms and rejected the company registration.
      row.termsAndConditionsSigned = signedTerms(row, now, 'Approved')
      return { decisions: { 'valid-registered-company': 'Rejected', 'terms-and-conditions-accepted': 'Verified' }, judgements: {} }
    case 'a04':
      identifier.evidences = [eHerkenning(row, now), mandate(row, now, 'Pending')]
      row.termsAndConditionsSigned = null
      return nothing
    case 'a07':
      // Germany has no register the service can query: the applicant uploaded the Handelsregister extract to judge.
      identifier.evidences = [uploadedExtract(row, now, 'Pending')]
      row.termsAndConditionsSigned = signedTerms(row, now, 'Pending')
      return nothing
    case 'a06':
      identifier.evidences = [registerExtract(row, now, 'dissolved')]
      row.termsAndConditionsSigned = signedTerms(row, now, 'Pending')
      return nothing
    default:
      row.termsAndConditionsSigned = signedTerms(row, now, 'Pending')
      return nothing
  }
}
