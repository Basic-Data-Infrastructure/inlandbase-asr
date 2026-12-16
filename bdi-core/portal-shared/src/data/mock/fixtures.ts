import type { AdminOnboardingRequest, OnboardingRequestAsks } from '../types'

import { adminOnboardingRequest, evidence, identifier } from './wire'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** ISO timestamp the given distance before `now`. */
const ago = (now: number, days: number, hours = 0, minutes = 0): string =>
  new Date(now - days * DAY_MS - hours * HOUR_MS - minutes * MINUTE_MS).toISOString()

/**
 * A row of the mock queue: the admin view plus the one applicant-side marker
 * the mock keeps on the row, which the owner's reads surface.
 */
export type MockQueueRow = AdminOnboardingRequest & OnboardingRequestAsks & {
  /** Whether the request was filed against the caller's claimed account and waits for their answer. */
  awaitingHolderConfirmation?: boolean
}

/**
 * A `Created` request filed against the caller's own claimed account, waiting
 * for their confirmation. `n` tells several of them apart (id, organisation,
 * KvK number).
 */
export function buildAwaitingHolderRequest(n: number, now: number = Date.now()): MockQueueRow {
  const kvk = String(70000000 + n)
  const suffix = String(n).padStart(12, '0')
  const request = adminOnboardingRequest({
    id: `aaaa0000-0000-4000-8000-${suffix}`,
    status: 'Created',
    legalName: `Holder Request ${n} B.V.`,
    applicantName: 'Someone Else',
    applicantEmail: 'holder@example.test',
    intakeCountry: 'NL',
    countryCode: 'NL',
    createdAt: ago(now, 1, 0, 0),
    updatedAt: ago(now, 1, 0, 0),
    identifiers: [
      identifier({
        id: `bbbb0000-0000-4000-8000-${suffix}`,
        label: `KvK ${kvk}`,
        primary: true,
        identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: kvk },
        validationStatus: 'Pending',
      }),
    ],
  })
  return { ...request, awaitingHolderConfirmation: true }
}

/**
 * A `Cancelled` request the owner of the claimed account refused: the state
 * {@link buildAwaitingHolderRequest} reaches once its owner declines it. `n`
 * tells several of them apart.
 */
export function buildHolderDeclinedRequest(n: number, now: number = Date.now()): MockQueueRow {
  return {
    ...buildAwaitingHolderRequest(n, now),
    id: `cccc0000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    status: 'Cancelled',
    awaitingHolderConfirmation: false,
    cancellationReason: 'HolderDeclined',
    legalName: `Declined Holder Request ${n} B.V.`,
    updatedAt: ago(now, 0, 1, 0),
  }
}

/** Returns a Dutch office address, which the NL evaluator's `address.line1-present` needs before submit. */
const officeAddress = (street: string, houseNumber: string, postalCode: string, city: string) => ({
  street,
  houseNumber,
  postalCode,
  city,
  countryCode: 'NL',
})

/**
 * Returns the signed-terms attribute of a submitted request, which the service's `terms.signed` needs before submit.
 *
 * @apiNote A Pending signature still awaits the admin's verdict, and an Approved one was accepted at approval.
 */
function signedTerms(
  key: string,
  status: 'Pending' | 'Approved',
  createdAt: string,
): NonNullable<AdminOnboardingRequest['termsAndConditionsSigned']> {
  return {
    id: `cccc${key}-0000-0000-0000-000000000001`,
    validationStatus: status === 'Approved' ? 'Verified' : 'Pending',
    evidences: [
      evidence({
        id: `eeee${key}-0000-0000-0000-0000000000c1`,
        type: 'TermsAndConditionsSignature',
        validationStatus: status,
        source: 'ByParticipant',
        details: { version: '2.0.0' },
        createdAt,
      }),
    ],
  }
}

/**
 * Returns a verified register identifier for an admitted request, with the register extract its approval read.
 *
 * @apiNote `eHerkenning` adds the Approved step-up the NL evaluator's `verification.on-file` needs before submit,
 *          which also shows the signatory represents the company.
 */
function admittedIdentifier(
  key: string,
  scheme: string,
  value: string,
  label: string,
  createdAt: string,
  eHerkenning = false,
): NonNullable<AdminOnboardingRequest['identifiers']>[number] {
  return identifier({
    id: `aaaa${key}-0000-0000-0000-000000000001`,
    label,
    primary: true,
    identifierUri: { scheme: { value: scheme }, value },
    validationStatus: 'Verified',
    evidences: [
      evidence({ id: `eeee${key}-0000-0000-0000-000000000001`, type: 'RegisterExtract', validationStatus: 'Approved', source: 'Automatic', createdAt }),
      ...(eHerkenning
        ? [
            evidence({
              id: `eeee${key}-0000-0000-0000-0000000000e1`,
              type: 'EHerkenning',
              validationStatus: 'Approved',
              source: 'Automatic',
              details: { represents: true },
              createdAt,
            }),
          ]
        : []),
    ],
  })
}

/** How far an applicant got with a request they have not sent yet: each stage opens the wizard one step further. */
export type InProgressStage = 'started' | 'details' | 'verified'

/** The countries the in-progress request can be from: Dutch (KvK), Belgian (KBO) or German (Handelsregister). */
export type InProgressCountry = 'NL' | 'BE' | 'DE'

/** What a Belgian in-progress request has instead of the Dutch one's name, country, number and address. */
const BELGIAN_IN_PROGRESS = {
  legalName: 'Scheldt Freight',
  applicantEmail: 'arda@scheldtfreight.example',
  intakeCountry: 'BE',
  countryCode: 'BE',
  label: 'KBO 0478.123.490',
  scheme: 'urn:iso6523:0208',
  number: '0478123490',
  representativePhone: '+32 3 456 7890',
  street: 'Noorderlaan',
  houseNumber: '147',
  postalCode: '2030',
  city: 'Antwerpen',
  website: 'https://www.scheldtfreight.example',
} as const

/** What a German in-progress request has instead of the Dutch one's. No register lookup in Germany, so the name is the legal one. */
const GERMAN_IN_PROGRESS = {
  legalName: 'Rhein-Kontor Logistik GmbH',
  applicantEmail: 'arda@rhein-kontor.example',
  intakeCountry: 'DE',
  countryCode: 'DE',
  label: 'EUID DER3306.HRB45678',
  scheme: 'urn:bdi:legal-id:euid',
  number: 'DER3306.HRB45678',
  representativePhone: '+49 221 555 0130',
  street: 'Deutz-Mülheimer Straße',
  houseNumber: '30',
  postalCode: '51063',
  city: 'Köln',
  website: 'https://www.rhein-kontor.example',
} as const

/** The id of the request {@link buildInProgressRequest} builds, at every stage. */
export const IN_PROGRESS_REQUEST_ID = '99999999-9999-4999-8999-999999999999'

/**
 * An `InProgress` request the applicant has not sent yet. `started` has only what the intake asked for;
 * `details` adds the rest of Step 1, so the wizard can go on to Step 2; `verified` adds a matched eHerkenning
 * step-up, so it can go on to Step 3.
 */
export function buildInProgressRequest(
  stage: InProgressStage,
  now: number = Date.now(),
  country: InProgressCountry = 'NL',
): MockQueueRow {
  // Every field a Belgian or German request does not override stays the Dutch one.
  const abroad = country === 'BE' ? BELGIAN_IN_PROGRESS : country === 'DE' ? GERMAN_IN_PROGRESS : undefined
  const started: MockQueueRow = adminOnboardingRequest({
    id: IN_PROGRESS_REQUEST_ID,
    status: 'InProgress',
    legalName: abroad?.legalName ?? 'Rotterdam Trade B.V.',
    applicantEmail: abroad?.applicantEmail ?? 'arda@rotterdamtrade.example',
    intakeCountry: abroad?.intakeCountry ?? 'NL',
    countryCode: abroad?.countryCode ?? 'NL',
    createdAt: ago(now, 2, 3, 0),
    updatedAt: ago(now, 1, 0, 0),
    rollup: 'WAITING',
    identifiers: [
      identifier({
        id: 'aaaa9999-0000-0000-0000-000000000001',
        label: abroad?.label ?? 'KvK 11223344',
        primary: true,
        identifierUri: { scheme: { value: abroad?.scheme ?? 'urn:iso6523:0106' }, value: abroad?.number ?? '11223344' },
        validationStatus: 'Pending',
      }),
    ],
  })
  if (stage === 'started') return started
  const details: MockQueueRow = {
    ...started,
    applicantName: 'Arda Yilmaz',
    representativeRole: 'Operations Director',
    representativePhone: abroad?.representativePhone ?? '+31 10 214 5500',
    street: abroad?.street ?? 'Wilhelminakade',
    houseNumber: abroad?.houseNumber ?? '909',
    postalCode: abroad?.postalCode ?? '3072 AP',
    city: abroad?.city ?? 'Rotterdam',
    website: abroad?.website ?? 'https://www.rotterdamtrade.example',
  }
  if (stage === 'details') return details
  return {
    ...details,
    evidenceDetails: {
      type: 'EHerkenning',
      matched: true,
      flagged: false,
      status: 'Approved',
      assuranceLevel: 'EH3',
      verifiedAt: ago(now, 0, 20, 0),
      details: {},
    },
  }
}

/**
 * Onboarding-request fixtures for the mock seam (TDR-CORE-0010 Phase 1).
 *
 * Built with the `./wire` builders, so any drift from the generated OpenAPI
 * contract — a renamed field, a status label the backend does not define (e.g.
 * a leftover 'Rejected'), a non-existent property (e.g. a numeric 'reference'),
 * a field the API always sends — is a compile error, not a runtime surprise.
 * A request is created when it is submitted here, so `createdAt` is its
 * `submittedAt`. Statuses use the
 * COMP-410 vocabulary verbatim (ADR-00004): NeedsReview (twice, mirroring the
 * merged Submitted/UnderReview pair), SentBack, Approved, Declined. Created,
 * InProgress has no fixture row yet.
 * The two NeedsReview rows carry identifiers/evidence so the Request-details
 * screen has documents to show before the BFF client lands.
 *
 * Timestamps are relative to `now`, not static: the requests screen hides
 * Approved rows seven days after approval, so a fixed date would silently
 * empty the Approved tab once the calendar moves on. Tests that freeze the
 * clock must call resetMockOnboardingData() *after* vi.setSystemTime so the
 * seeded dates derive from the frozen now.
 */
export function buildOnboardingRequestFixtures(now: number = Date.now()): MockQueueRow[] {
  const rows: MockQueueRow[] = [
    adminOnboardingRequest({
      id: '11111111-1111-1111-1111-111111111111',
      termsAndConditionsSigned: signedTerms('1111', 'Pending', ago(now, 5, 2, 46)),
      status: 'NeedsReview',
      legalName: 'Acme Logistics B.V.',
      applicantName: 'Anneke de Vries',
      applicantEmail: 'anneke@acme.example',
      ...officeAddress('Waalhaven Oostzijde', '85', '3087 BM', 'Rotterdam'),
      intakeCountry: 'NL',
      createdAt: ago(now, 5, 2, 45),
      submittedAt: ago(now, 5, 2, 45),
      updatedAt: ago(now, 5, 2, 45),
      identifiers: [
        identifier({
          id: 'aaaa1111-0000-0000-0000-000000000001',
          label: 'KvK 68750110',
          primary: true,
          identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
          validationStatus: 'Pending',
          evidences: [
            evidence({
              id: 'eeee1111-0000-0000-0000-000000000001',
              type: 'RegisterExtract',
              validationStatus: 'Pending',
              source: 'Automatic',
              createdAt: ago(now, 5, 2, 44),
            }),
            // The step-up behind `verification.on-file`, which blocks submit in NL.
            evidence({
              id: 'eeee1111-0000-0000-0000-0000000000e1',
              type: 'EHerkenning',
              validationStatus: 'Approved',
              source: 'Automatic',
              details: { represents: true },
              createdAt: ago(now, 5, 2, 50),
            }),
          ],
        }),
        // An LEI not yet verified, so identifier.lei.verified reads PENDING until
        // the admin verifies or rejects it.
        identifier({
          id: 'aaaa1111-0000-0000-0000-000000000002',
          label: 'LEI 724500VKKSH9QOLTFR81',
          identifierUri: { scheme: { value: 'urn:iso6523:0199' }, value: '724500VKKSH9QOLTFR81' },
          validationStatus: 'Pending',
          evidences: [],
        }),
      ],
    }),
    // Looks the way preview does when no register lookup is configured — see
    // STUCK_ENRICHMENT_REQUEST_ID in ./index.ts.
    adminOnboardingRequest({
      id: '12121212-1212-4121-8121-121212121212',
      termsAndConditionsSigned: signedTerms('1212', 'Pending', ago(now, 1, 3, 12)),
      status: 'NeedsReview',
      legalName: 'Polder Data Services B.V.',
      applicantName: 'Pieter Jansen',
      applicantEmail: 'p.jansen@polderdata.example',
      ...officeAddress('Stationsplein', '4', '3511 ED', 'Utrecht'),
      intakeCountry: 'NL',
      createdAt: ago(now, 1, 3, 10),
      submittedAt: ago(now, 1, 3, 10),
      updatedAt: ago(now, 0, 1, 5),
      identifiers: [
        identifier({
          id: 'aaaa1212-0000-0000-0000-000000000001',
          label: 'KvK 73920485',
          primary: true,
          identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '73920485' },
          validationStatus: 'Pending',
          // No register extract: no configured step produces one. The
          // eHerkenning step-up is what let it submit.
          evidences: [
            evidence({
              id: 'eeee1212-0000-0000-0000-0000000000e1',
              type: 'EHerkenning',
              validationStatus: 'Approved',
              source: 'Automatic',
              details: { represents: true },
              createdAt: ago(now, 1, 3, 15),
            }),
          ],
        }),
      ],
    }),
    adminOnboardingRequest({
      id: '22222222-2222-2222-2222-222222222222',
      status: 'NeedsReview',
      legalName: 'Nordwind Fracht GmbH',
      applicantName: 'Klaus Bauer',
      applicantEmail: 'klaus@nordwind.example',
      website: 'https://nordwind-fracht.example',
      intakeCountry: 'DE',
      createdAt: ago(now, 4, 0, 30),
      submittedAt: ago(now, 4, 0, 30),
      updatedAt: ago(now, 3, 4, 0),
      identifiers: [
        identifier({
          id: 'aaaa2222-0000-0000-0000-000000000001',
          label: 'HRB 88221 (Amtsgericht Hamburg)',
          identifierUri: { scheme: { value: 'urn:xoev:hrb' }, value: 'HRB88221' },
          validationStatus: 'Verified',
          evidences: [
            evidence({
              id: 'eeee2222-0000-0000-0000-000000000001',
              type: 'RegisterExtract',
              validationStatus: 'Approved',
              source: 'Automatic',
              details: {
                officialName: 'Nordwind Fracht GmbH',
                address: 'Hafenstraße 12, 20457 Hamburg',
                registrationNumber: 'HRB88221',
              },
              createdAt: ago(now, 4, 0, 29),
            }),
            evidence({
              id: 'eeee2222-0000-0000-0000-000000000002',
              type: 'Mandate',
              validationStatus: 'Pending',
              source: 'ByParticipant',
              details: { fileName: 'vollmacht.pdf', documentId: '66666666-0000-4000-8000-000000000003' },
              createdAt: ago(now, 4, 0, 20),
              createdBy: { id: 'c1a0b2c3-0000-4000-8000-0000000000a1', name: 'Klaus Bauer', resolution: 'Known' },
            }),
            // The step-up behind evidenceDetails below: expiring it in the mock turns the summary to Expired.
            evidence({
              id: 'eeee2222-0000-0000-0000-000000000004',
              type: 'EHerkenning',
              validationStatus: 'Approved',
              source: 'Automatic',
              createdAt: ago(now, 4, 0, 24),
            }),
          ],
        }),
        // The EUID is the German primary identifier, which `identifier.alias-scheme` needs before submit.
        identifier({
          id: 'aaaa2222-0000-0000-0000-000000000002',
          label: 'EUID DEK1101R.HRB88221',
          primary: true,
          identifierUri: { scheme: { value: 'urn:bdi:legal-id:euid' }, value: 'DEK1101R.HRB88221' },
          validationStatus: 'Verified',
          evidences: [
            evidence({
              id: 'eeee2222-0000-0000-0000-000000000005',
              type: 'EuidDerivation',
              validationStatus: 'Approved',
              source: 'Automatic',
              createdAt: ago(now, 4, 0, 28),
            }),
          ],
        }),
      ],
      termsAndConditionsSigned: {
        id: 'cccc2222-0000-0000-0000-000000000001',
        validationStatus: 'Verified',
        evidences: [
          evidence({
            id: 'eeee2222-0000-0000-0000-000000000003',
            type: 'TermsAndConditionsSignature',
            validationStatus: 'Approved',
            source: 'ByParticipant',
            details: { version: '2.0.0' },
            createdAt: ago(now, 4, 0, 15),
            createdBy: { id: 'c1a0b2c3-0000-4000-8000-0000000000a1', name: 'Klaus Bauer', resolution: 'Known' },
          }),
        ],
      },
      evidenceDetails: {
        type: 'EHerkenning',
        matched: true,
        flagged: false,
        status: 'Approved',
        assuranceLevel: 'EH3',
        verifiedAt: ago(now, 4, 0, 24),
        details: {},
      },
    }),
    adminOnboardingRequest({
      id: '33333333-3333-3333-3333-333333333333',
      termsAndConditionsSigned: signedTerms('3333', 'Pending', ago(now, 1, 21, 16)),
      status: 'SentBack',
      legalName: '港口物流 Harbourside NV',
      applicantName: 'Marie Dubois',
      applicantEmail: 'marie@harbourside.example',
      representativeRole: 'Operations Director',
      representativePhone: '+32 3 123 4567',
      street: 'Havenlaan',
      houseNumber: '12',
      postalCode: '2030',
      city: 'Antwerpen',
      countryCode: 'BE',
      intakeCountry: 'BE',
      createdAt: ago(now, 1, 21, 15),
      submittedAt: ago(now, 1, 21, 15),
      updatedAt: ago(now, 1, 1, 40),
      lastDecidedAt: ago(now, 1, 1, 40),
      lastDecisionNote: 'Please supply a valid Chamber of Commerce extract.',
      identifiers: [
        identifier({
          id: 'aaaa3333-0000-0000-0000-000000000001',
          label: 'BCE 0776.123.456',
          primary: true,
          identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0776123456' },
          validationStatus: 'Rejected',
          evidences: [
            evidence({
              // A mandate the review rejected: the row the applicant must Replace
              // before the review can continue.
              id: 'eeee3333-0000-0000-0000-000000000001',
              type: 'Mandate',
              validationStatus: 'Rejected',
              source: 'ByParticipant',
              createdAt: ago(now, 2, 0, 0),
              // A colleague of the applicant uploaded the first version, so the
              // Replace below shows two versions from two different people.
              createdBy: { id: 'c1a0b2c3-0000-4000-8000-0000000000a2', name: 'Lotte Peeters', resolution: 'Known' },
              // The extract the register asked to replace, tagged as the applicant tagged it before sending.
              details: {
                documentId: 'eeee3333-0000-4000-8000-00000000000f',
                fileName: 'kbo-uittreksel-harbourside.pdf',
                documentKind: 'register-extract',
              },
            }),
          ],
        }),
      ],
    }),
    adminOnboardingRequest({
      id: '44444444-4444-4444-4444-444444444444',
      termsAndConditionsSigned: signedTerms('4444', 'Approved', ago(now, 16, 4, 56)),
      status: 'Approved',
      legalName: 'Rotterdam Freight Union B.V.',
      applicantName: 'Sven Jansen',
      applicantEmail: 'sven@rfu.example',
      ...officeAddress('Vasteland', '78', '3011 BN', 'Rotterdam'),
      intakeCountry: 'NL',
      createdAt: ago(now, 16, 4, 55),
      submittedAt: ago(now, 16, 4, 55),
      updatedAt: ago(now, 1, 19, 20),
      lastDecidedAt: ago(now, 1, 19, 20),
      // An admitted request carries the register extract its approval read, so
      // its register checks stand SATISFIED, as they would in the service.
      identifiers: [
        admittedIdentifier('4444', 'urn:iso6523:0106', '24387651', 'KvK 24387651', ago(now, 16, 4, 50), true),
      ],
    }),
    adminOnboardingRequest({
      id: '55555555-5555-5555-5555-555555555555',
      termsAndConditionsSigned: signedTerms('5555', 'Pending', ago(now, 21, 0, 1)),
      status: 'Declined',
      legalName: 'Ghost Carrier Ltd',
      applicantName: 'Unknown Applicant',
      applicantEmail: 'contact@ghostcarrier.example',
      intakeCountry: 'BE',
      createdAt: ago(now, 21, 0, 0),
      submittedAt: ago(now, 21, 0, 0),
      updatedAt: ago(now, 18, 2, 30),
      lastDecidedAt: ago(now, 18, 2, 30),
      lastDecisionNote: 'Legal entity could not be verified against any register.',
      identifiers: [
        identifier({
          id: 'aaaa5555-0000-0000-0000-000000000001',
          label: 'KBO 0712345678',
          primary: true,
          identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0712345678' },
          validationStatus: 'Rejected',
          evidences: [
            evidence({
              id: 'eeee5555-0000-0000-0000-000000000001',
              type: 'RegisterExtract',
              validationStatus: 'Rejected',
              source: 'Automatic',
              createdAt: ago(now, 20, 23, 0),
            }),
          ],
        }),
      ],
    }),
    adminOnboardingRequest({
      id: '66666666-6666-6666-6666-666666666666',
      termsAndConditionsSigned: signedTerms('6666', 'Pending', ago(now, 9, 3, 11)),
      status: 'Cancelled',
      legalName: 'Withdrawn Ventures B.V.',
      applicantName: 'Petra Peters',
      applicantEmail: 'petra@withdrawn.example',
      ...officeAddress('Kerkstraat', '1', '1017 GA', 'Amsterdam'),
      intakeCountry: 'NL',
      identifiers: [admittedIdentifier('6666', 'urn:iso6523:0106', '81234567', 'KvK 81234567', ago(now, 9, 3, 5), true)],
      createdAt: ago(now, 9, 3, 10),
      submittedAt: ago(now, 9, 3, 10),
      updatedAt: ago(now, 2, 6, 0),
    }),
    adminOnboardingRequest({
      // Soft-rejected (COMP-572): closed only two days ago, so the 14-day
      // look-back would still call it Recently closed — the `Archived` status
      // itself is what puts it in Archived, which is the half of the tab
      // predicate this row exists to pin.
      id: '77777777-7777-7777-7777-777777777777',
      termsAndConditionsSigned: signedTerms('7777', 'Pending', ago(now, 3, 0, 1)),
      status: 'Archived',
      legalName: 'Frostgate Terminals BV',
      applicantName: 'Ola Nowak',
      applicantEmail: 'ola@frostgate.example',
      ...officeAddress('Ijzerweg', '10', '9723 HT', 'Groningen'),
      intakeCountry: 'NL',
      identifiers: [admittedIdentifier('7777', 'urn:iso6523:0106', '72345678', 'KvK 72345678', ago(now, 3, 0, 5), true)],
      createdAt: ago(now, 3, 0, 0),
      submittedAt: ago(now, 3, 0, 0),
      updatedAt: ago(now, 2, 0, 0),
      lastDecidedAt: ago(now, 2, 0, 0),
      lastDecisionNote: 'Not onboarding this cycle; welcome to re-apply.',
    }),
    adminOnboardingRequest({
      // Auto-archivable by age (COMP-412): closed more than the 14-day
      // look-back ago while still carrying its own terminal status — the
      // requestQueue partition must place this in Archived without any admin
      // action and without the Archived status.
      id: '88888888-8888-8888-8888-888888888888',
      termsAndConditionsSigned: signedTerms('8888', 'Approved', ago(now, 40, 0, 1)),
      status: 'Approved',
      legalName: 'Old Harbour Traders NV',
      applicantName: 'Bram Smit',
      applicantEmail: 'bram@oldharbour.example',
      intakeCountry: 'BE',
      identifiers: [admittedIdentifier('8888', 'urn:iso6523:0208', '0456789123', 'KBO 0456789123', ago(now, 40, 0, 5))],
      createdAt: ago(now, 40, 0, 0),
      submittedAt: ago(now, 40, 0, 0),
      updatedAt: ago(now, 21, 0, 0),
      lastDecidedAt: ago(now, 21, 0, 0),
    }),
    adminOnboardingRequest({
      // COMP-39's my-systems pair, parked on ids no stack hop uses: COMP-411 takes
      // 6666 for its cancelled row and COMP-412 takes 7777/8888 for its archived ones.
      id: 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1',
      termsAndConditionsSigned: signedTerms('f1f1', 'Approved', ago(now, 10, 0, 1)),
      status: 'Approved',
      legalName: 'Logiflow',
      applicantName: 'Arda',
      applicantEmail: 'arda@example.com',
      intakeCountry: 'NL',
      createdAt: ago(now, 10, 0, 0),
      submittedAt: ago(now, 10, 0, 0),
      updatedAt: ago(now, 9, 0, 0),
      lastDecidedAt: ago(now, 9, 0, 0),
      participantId: '00000000-0000-4000-8000-000000000f01',
      ...officeAddress('Europaweg', '20', '3199 LC', 'Rotterdam'),
      identifiers: [admittedIdentifier('f1f1', 'urn:iso6523:0106', '49158372', 'KvK 49158372', ago(now, 10, 0, 5), true)],
    }),
    adminOnboardingRequest({
      id: 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2',
      termsAndConditionsSigned: signedTerms('f2f2', 'Approved', ago(now, 8, 0, 1)),
      status: 'Approved',
      legalName: 'Logiflow Backup',
      applicantName: 'Arda',
      applicantEmail: 'arda@example.com',
      intakeCountry: 'NL',
      createdAt: ago(now, 8, 0, 0),
      submittedAt: ago(now, 8, 0, 0),
      updatedAt: ago(now, 7, 0, 0),
      lastDecidedAt: ago(now, 7, 0, 0),
      participantId: '00000000-0000-4000-8000-000000000f01',
      ...officeAddress('Europaweg', '20', '3199 LC', 'Rotterdam'),
      identifiers: [admittedIdentifier('f2f2', 'urn:iso6523:0106', '49158372', 'KvK 49158372', ago(now, 8, 0, 5), true)],
    }),
  ]
  // What the applicant typed as trading name: the review shows it next to the register's legal name.
  const acme = rows.find((row) => row.id === '11111111-1111-1111-1111-111111111111')
  if (acme) acme.tradeName = 'Acme Logistics'
  return rows
}

/** One extra request of the busy queue: what makes it differ from its neighbours. */
interface BusyRow {
  readonly n: number
  readonly legalName: string
  readonly status: AdminOnboardingRequest['status']
  readonly country: 'NL' | 'BE' | 'DE'
  readonly city: string
  /** Null for an applicant whose account email is no longer known: the list cannot remind them. */
  readonly email: string | null
  /** Days since creation; also the submission for a submitted status. */
  readonly created: number
  /** Days since the last activity, or null when nobody touched it since creation. */
  readonly updated: number | null
  readonly reminded?: number
  readonly flagged?: string
  /** Days since the flag was set; 1 when not given. An old flag lets a row be Flagged and Overdue at once. */
  readonly flaggedDays?: number
  /** Which checks the request carries, and so which rollup the evaluation reads from it. */
  readonly checks: 'green' | 'attention' | 'waiting' | 'red' | 'none'
}

const BUSY_ROWS: readonly BusyRow[] = [
  { n: 1, legalName: 'Maaskade Shipping B.V.', status: 'NeedsReview', country: 'NL', city: 'Rotterdam', email: 'office@maaskade.example', created: 2, updated: 1, checks: 'green' },
  { n: 2, legalName: 'Rheinland Spedition GmbH', status: 'NeedsReview', country: 'DE', city: 'Duisburg', email: 'info@rheinland.example', created: 6, updated: 4, checks: 'green' },
  { n: 3, legalName: 'Scheldt Bulk Terminals NV', status: 'NeedsReview', country: 'NL', city: 'Vlissingen', email: 'ops@scheldtbulk.example', created: 3, updated: 3, checks: 'attention', flagged: 'Signatory differs from the register extract' },
  { n: 4, legalName: 'Delta Freight Forwarding B.V.', status: 'NeedsReview', country: 'NL', city: 'Breda', email: 'ops@deltafreight.example', created: 2, updated: 2, checks: 'red' },
  { n: 5, legalName: 'Veluwe Koeltransport B.V.', status: 'NeedsReview', country: 'NL', city: 'Apeldoorn', email: 'planning@veluwekoel.example', created: 1, updated: 1, checks: 'waiting' },
  { n: 6, legalName: 'Lowlands Parcel Group B.V.', status: 'InProgress', country: 'NL', city: 'Tilburg', email: 'aanmelding@lowlandsparcel.example', created: 4, updated: 2, checks: 'none' },
  { n: 7, legalName: 'Ardennes Logistique SA', status: 'InProgress', country: 'BE', city: 'Liège', email: 'contact@ardennes.example', created: 20, updated: 15, reminded: 11, checks: 'none', flagged: 'Applicant does not answer the phone', flaggedDays: 12 },
  { n: 8, legalName: 'Kempen Warehousing B.V.', status: 'Created', country: 'NL', city: 'Eindhoven', email: 'info@kempenwarehousing.example', created: 12, updated: 12, reminded: 9, checks: 'none' },
  { n: 9, legalName: 'Zuidas Rail Cargo B.V.', status: 'Created', country: 'NL', city: 'Amsterdam', email: 'info@zuidasrail.example', created: 0, updated: null, checks: 'none' },
  { n: 10, legalName: 'Brugge Cargo BV', status: 'Declined', country: 'BE', city: 'Brugge', email: 'info@bruggecargo.example', created: 12, updated: 6, checks: 'none' },
  { n: 11, legalName: 'Noordzee Container Lines B.V.', status: 'Created', country: 'NL', city: 'IJmuiden', email: 'aanmelding@noordzeecl.example', created: 0, updated: null, checks: 'none' },
  { n: 12, legalName: 'Twente Tank Transport B.V.', status: 'Created', country: 'NL', city: 'Hengelo', email: 'info@twentetank.example', created: 12, updated: null, checks: 'none' },
  { n: 13, legalName: 'Gentse Binnenvaart NV', status: 'SentBack', country: 'BE', city: 'Gent', email: null, created: 14, updated: 10, checks: 'none' },
  { n: 14, legalName: 'Limburg Expresse B.V.', status: 'InProgress', country: 'NL', city: 'Venlo', email: 'planning@limburgexpresse.example', created: 9, updated: 3, reminded: 3, checks: 'none' },
  { n: 15, legalName: 'Hanse Kühllogistik GmbH', status: 'NeedsReview', country: 'DE', city: 'Bremen', email: 'onboarding@hansekuehl.example', created: 3, updated: 2, checks: 'attention' },
  { n: 16, legalName: 'Zeeland Bulk Services B.V.', status: 'NeedsReview', country: 'NL', city: 'Terneuzen', email: 'ops@zeelandbulk.example', created: 5, updated: 4, checks: 'green', flagged: 'Board asked for a second look before approval' },
  { n: 17, legalName: 'Brabant Fresh Logistics B.V.', status: 'NeedsReview', country: 'NL', city: 'Tilburg', email: 'info@brabantfresh.example', created: 0, updated: 0, checks: 'waiting' },
  { n: 18, legalName: 'Rijnmond Port Services B.V.', status: 'NeedsReview', country: 'NL', city: 'Rotterdam', email: 'contact@rijnmondport.example', created: 0, updated: 0, checks: 'green' },
  { n: 19, legalName: 'Antwerp Forwarding Group NV', status: 'Cancelled', country: 'BE', city: 'Antwerpen', email: 'admin@antwerpfwd.example', created: 16, updated: 8, checks: 'none' },
  { n: 20, legalName: 'Waal Logistics B.V.', status: 'Archived', country: 'NL', city: 'Nijmegen', email: 'info@waallogistics.example', created: 11, updated: 5, checks: 'none' },
]

/** The deterministic admin id the mock stamps every flag and reminder with. */
export const MOCK_ADMIN_USER_ID = '00000000-0000-4000-8000-000000000002'

/** A Belgian enterprise number the service accepts: ten digits, the last two `97 - (first eight mod 97)`. */
function belgianEnterpriseNumber(n: number): string {
  const base = `0${String(n).padStart(2, '0')}44871`
  return `${base}${String(97 - (Number(base) % 97)).padStart(2, '0')}`
}

/**
 * A fuller queue for the request list's design: at least one request per "Next step" reason the list shows, so every
 * filter option and label has a row. Seeded on top of the default fixtures by the mock toolbar's
 * Requests → Busy queue state only; tests and the default mock never see it.
 *
 * The rollup is not stored: the mock's evaluation reads it from the checks, as the service does. GREEN copies an
 * admitted NL or DE request, ATTENTION a pending signature the admin still judges, WAITING a register extract the
 * lookup has not answered, and RED a KvK number another participant (Logiflow) already holds.
 */
export function buildBusyQueueFixtures(now: number = Date.now()): MockQueueRow[] {
  return BUSY_ROWS.map((row) => {
    const key = `b${String(row.n).padStart(3, '0')}`
    // A RED request applies with the KvK number the Logiflow participant already holds: `identifier.available` fails.
    const kvk = row.checks === 'red' ? '49158372' : String(60000000 + row.n * 1013)
    const submitted = row.status !== 'Created' && row.status !== 'InProgress'
    const createdAt = ago(now, row.created, 2)
    const address = officeAddress('Havenweg', String(row.n), '1000 AA', row.city)
    const belgian = belgianEnterpriseNumber(row.n)
    // The service stamps updatedAt on every write, a reminder and a flag included, so it is never older than either.
    const flaggedDays = row.flaggedDays ?? 1
    const touched = [row.updated, row.reminded, row.flagged ? flaggedDays : undefined].filter((days) => days !== undefined && days !== null)
    const updatedDays = touched.length ? Math.min(...(touched as number[])) : null
    // Sending back, declining and archiving are decisions: the service records when.
    const decided = row.status === 'Declined' || row.status === 'SentBack' || row.status === 'Archived'
    const id =
      row.checks === 'waiting'
        ? identifier({
            id: `aaaa${key}-0000-4000-8000-000000000001`,
            label: `KvK ${kvk}`,
            primary: true,
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: kvk },
            validationStatus: 'Pending',
            evidences: [
              evidence({ id: `eeee${key}-0000-4000-8000-000000000001`, type: 'RegisterExtract', validationStatus: 'Pending', source: 'Automatic', createdAt }),
              evidence({ id: `eeee${key}-0000-4000-8000-0000000000e1`, type: 'EHerkenning', validationStatus: 'Approved', source: 'Automatic', details: { represents: true }, createdAt }),
            ],
          })
        : row.country === 'DE'
          ? identifier({
              id: `aaaa${key}-0000-4000-8000-000000000001`,
              label: `EUID DEK1101R.HRB${row.n}4051`,
              primary: true,
              identifierUri: { scheme: { value: 'urn:bdi:legal-id:euid' }, value: `DEK1101R.HRB${row.n}4051` },
              validationStatus: 'Verified',
              evidences: [evidence({ id: `eeee${key}-0000-4000-8000-000000000001`, type: 'EuidDerivation', validationStatus: 'Approved', source: 'Automatic', createdAt })],
            })
          : row.country === 'BE'
            ? identifier({
                id: `aaaa${key}-0000-4000-8000-000000000001`,
                label: `BCE ${belgian.slice(0, 4)}.${belgian.slice(4, 7)}.${belgian.slice(7)}`,
                primary: true,
                identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: belgian },
                validationStatus: 'Pending',
                evidences: [],
              })
            : admittedIdentifier(key, 'urn:iso6523:0106', kvk, `KvK ${kvk}`, createdAt, true)
    return adminOnboardingRequest({
      id: `b0b0${key}-0000-4000-8000-${String(row.n).padStart(12, '0')}`,
      status: row.status,
      legalName: row.legalName,
      applicantName: 'Example Applicant',
      applicantEmail: row.email,
      ...(row.country === 'NL' ? address : { city: row.city, countryCode: row.country }),
      intakeCountry: row.country,
      createdAt,
      submittedAt: submitted ? createdAt : null,
      updatedAt: updatedDays === null ? null : ago(now, updatedDays, 1),
      lastDecidedAt: decided ? ago(now, row.updated ?? 0, 1) : null,
      lastDecisionNote:
        row.status === 'Declined'
          ? 'Not a transport or logistics company; outside the association\'s scope.'
          : row.status === 'SentBack'
            ? 'Please upload a recent register extract; the one attached is older than three months.'
            : null,
      lastReminderAt: row.reminded === undefined ? null : ago(now, row.reminded, 3),
      lastReminderBy: row.reminded === undefined ? null : MOCK_ADMIN_USER_ID,
      flaggedAt: row.flagged ? ago(now, flaggedDays, 5) : null,
      flaggedBy: row.flagged ? MOCK_ADMIN_USER_ID : null,
      flaggedReason: row.flagged ?? null,
      termsAndConditionsSigned: submitted
        ? signedTerms(key, row.checks === 'green' ? 'Approved' : 'Pending', createdAt)
        : null,
      identifiers: [id],
    })
  })
}
