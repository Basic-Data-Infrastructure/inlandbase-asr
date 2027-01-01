import { adminOnboardingRequest, identifier } from './wire'
import type { MockQueueRow } from './fixtures'
import { applicantTaggedEvidence, signedTerms, type ApplicantUpload } from './reviewScenarios'

const HOUR_MS = 60 * 60_000

/**
 * Three requests as the participant wizard sends them, one per country, so both portals show the same request: the
 * participant sees it under her requests, the administrator reviews it. The applicant went the document route, tagged
 * every upload herself, signs herself and added a copy of her ID in its own slot.
 *
 * MOCK DESIGN: the two portals keep their own mock data, so this is the same request seeded in both, not one request
 * travelling from the wizard to the review.
 */
interface TaggedRequest {
  readonly id: string
  readonly legalName: string
  readonly tradeName: string
  readonly country: 'NL' | 'BE' | 'DE'
  readonly identifier: { readonly scheme: string; readonly value: string; readonly label: string }
  readonly street: string
  readonly houseNumber: string
  readonly postalCode: string
  readonly city: string
  readonly website: string
  readonly applicantName: string
  readonly applicantEmail: string
  readonly role: string
  readonly phone: string
  readonly hoursAgo: number
  /** An LEI the system fetched but GLEIF has not confirmed yet, so the identifiers card shows a pending row. */
  readonly lei?: string
  readonly uploads: readonly ApplicantUpload[]
}

const REQUESTS: readonly TaggedRequest[] = [
  {
    id: 'a1a1a1a1-0000-4000-8000-000000000001',
    legalName: 'Rotterdam Trade B.V.',
    tradeName: 'Rotterdam Trade',
    country: 'NL',
    identifier: { scheme: 'urn:iso6523:0106', value: '11223344', label: 'KvK 11223344' },
    street: 'Wilhelminakade',
    houseNumber: '909',
    postalCode: '3072 AP',
    city: 'Rotterdam',
    website: 'https://www.rotterdamtrade.example',
    applicantName: 'Arda Yilmaz',
    applicantEmail: 'arda@rotterdamtrade.example',
    role: 'Operations Director',
    phone: '+31 10 214 5500',
    hoursAgo: 3,
    lei: '724500VKKSH9QOLTFR81',
    uploads: [
      {
        fileName: 'statuten-rotterdam-trade.pdf',
        kind: 'articles',
        title: 'Statuten Rotterdam Trade B.V.',
        lines: ['Artikel 1. Naam en zetel', 'De vennootschap draagt de naam Rotterdam Trade B.V.', 'Artikel 14. Vertegenwoordiging'],
      },
      {
        fileName: 'bestuursbesluit-aansluiting.pdf',
        kind: 'signing-authority',
        title: 'Bestuursbesluit',
        lines: ['Het bestuur van Rotterdam Trade B.V. besluit tot aansluiting bij het associatieregister.', 'Arda Yilmaz tekent namens de vennootschap.'],
      },
    ],
  },
  {
    id: 'a1a1a1a1-0000-4000-8000-000000000002',
    legalName: 'Scheldt Freight NV',
    tradeName: 'Scheldt Freight',
    country: 'BE',
    identifier: { scheme: 'urn:iso6523:0208', value: '0478123490', label: 'KBO 0478.123.490' },
    street: 'Noorderlaan',
    houseNumber: '147',
    postalCode: '2030',
    city: 'Antwerpen',
    website: 'https://www.scheldtfreight.example',
    applicantName: 'Arda Yilmaz',
    applicantEmail: 'arda@scheldtfreight.example',
    role: 'Zaakvoerder',
    phone: '+32 3 456 7890',
    hoursAgo: 20,
    uploads: [
      {
        fileName: 'statuten-scheldt-freight.pdf',
        kind: 'articles',
        title: 'Statuten Scheldt Freight NV',
        lines: ['Artikel 1. Rechtsvorm en naam', 'De vennootschap draagt de naam Scheldt Freight NV.', 'Artikel 20. Vertegenwoordiging'],
      },
      {
        fileName: 'besluit-raad-van-bestuur.pdf',
        kind: 'signing-authority',
        title: 'Besluit van de raad van bestuur',
        lines: ['De raad van bestuur besluit tot aansluiting bij het associatieregister.', 'Arda Yilmaz tekent namens de vennootschap.'],
      },
    ],
  },
  {
    id: 'a1a1a1a1-0000-4000-8000-000000000003',
    legalName: 'Rhein-Kontor Logistik GmbH',
    tradeName: 'Rhein-Kontor',
    country: 'DE',
    identifier: { scheme: 'urn:bdi:legal-id:euid', value: 'DER3306.HRB45678', label: 'EUID DER3306.HRB45678' },
    street: 'Deutz-Mülheimer Straße',
    houseNumber: '30',
    postalCode: '51063',
    city: 'Köln',
    website: 'https://www.rhein-kontor.example',
    applicantName: 'Arda Yilmaz',
    applicantEmail: 'arda@rhein-kontor.example',
    role: 'Geschäftsführerin',
    phone: '+49 221 555 0130',
    hoursAgo: 28,
    uploads: [
      {
        fileName: 'handelsregisterauszug-hrb45678.pdf',
        kind: 'register-extract',
        title: 'Handelsregister B (Amtsgericht Köln)',
        lines: ['Nummer der Firma: HRB 45678', 'Firma: Rhein-Kontor Logistik GmbH', 'Geschäftsführerin: Arda Yilmaz'],
      },
      {
        fileName: 'gesellschaftsvertrag.pdf',
        kind: 'articles',
        title: 'Gesellschaftsvertrag der Rhein-Kontor Logistik GmbH',
        lines: ['§ 1 Firma und Sitz', '§ 8 Vertretung der Gesellschaft'],
      },
    ],
  },
]

/** The ids of the requests the wizard sent with every document tagged. */
export const APPLICANT_TAGGED_REQUEST_IDS: readonly string[] = REQUESTS.map((request) => request.id)

/** Each onboarding country's request, sent from the wizard: the one both portals show for that country. */
export const APPLICANT_TAGGED_REQUEST_BY_COUNTRY = Object.fromEntries(
  REQUESTS.map((request) => [request.country, request.id]),
) as Readonly<Record<TaggedRequest['country'], string>>

/** The three requests as mock queue rows, submitted a few hours before `now`. */
export function buildApplicantTaggedRequests(now: number = Date.now()): MockQueueRow[] {
  return REQUESTS.map((request) => {
    const at = new Date(now - request.hoursAgo * HOUR_MS).toISOString()
    const row: MockQueueRow = adminOnboardingRequest({
      id: request.id,
      status: 'NeedsReview',
      legalName: request.legalName,
      applicantName: request.applicantName,
      applicantEmail: request.applicantEmail,
      representativeRole: request.role,
      representativePhone: request.phone,
      intakeCountry: request.country,
      countryCode: request.country,
      street: request.street,
      houseNumber: request.houseNumber,
      postalCode: request.postalCode,
      city: request.city,
      website: request.website,
      createdAt: at,
      submittedAt: at,
      updatedAt: at,
      rollup: 'ATTENTION',
      identifiers: [
        identifier({
          primary: true,
          id: `a1a1a1a1-1111-4000-8000-00000000000${request.id.slice(-1)}`,
          label: request.identifier.label,
          identifierUri: { scheme: { value: request.identifier.scheme }, value: request.identifier.value },
          validationStatus: 'Pending',
          evidences: [],
        }),
      ],
    })
    row.tradeName = request.tradeName
    // As the real enrichers do: a Dutch and a Belgian EUID are derived from the register number.
    const euid =
      request.country === 'NL'
        ? `NLNHR.${request.identifier.value}`
        : request.country === 'BE'
          ? `BEKBOBCE.${request.identifier.value.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1.$2.$3')}`
          : undefined
    if (euid) {
      row.identifiers!.push({
        id: `a1a1a1a1-2222-4000-8000-00000000000${request.id.slice(-1)}`,
        label: `EUID ${euid}`,
        identifierUri: { scheme: { value: 'urn:bdi:legal-id:euid' }, value: euid },
        validationStatus: 'Verified',
        primary: false,
        evidences: [],
      })
    }
    if (request.lei) {
      row.identifiers!.push({
        id: `a1a1a1a1-3333-4000-8000-00000000000${request.id.slice(-1)}`,
        label: `LEI ${request.lei}`,
        identifierUri: { scheme: { value: 'urn:iso6523:0199' }, value: request.lei },
        validationStatus: 'Pending',
        primary: false,
        evidences: [],
      })
    }
    row.identifiers![0]!.evidences = applicantTaggedEvidence(row, now, request.uploads)
    row.termsAndConditionsSigned = signedTerms(row, now, 'Pending')
    row.evidenceDetails = null
    return row
  })
}
