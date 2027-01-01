import type { ParticipantActivity, ParticipantListItem, ParticipantProfile, ParticipantSummary } from '../types'

import { legalEntity, participantActivity, participantProfile, participantSummary } from './wire'
import { evidence, participantIdentifier, system } from './wire'
import { NORTH_SEA, northSeaContacts, northSeaLegalEntity, northSeaSystems } from './northSeaFixture'

/**
 * Static fixtures for the participant own-organization profile, on the
 * participant the dev seed promotes (participant `…0f01`, from request
 * `…a05`, "North Sea Logistics B.V."). Its company facts are the design's
 * (`northSeaFixture.ts`), so both portals show the same company; the dev seed's
 * KvK number differs. Kept behind the seam (TDR-CORE-0010) so it
 * is both the vitest fixture and the Playwright fixture point, exactly like
 * {@link ../fixtures}'s onboarding-request fixtures.
 *
 * The shape is the real generated contract, NOT the earlier prototype's: an
 * identifier's own `validationStatus` is `AttributeWithEvidence.Status`
 * (Pending/Verified/Rejected) — a different enum from an evidence row's
 * `validationStatus` (Pending/Approved/Rejected/Expired). Conflating the two
 * (as the throwaway prototype fixture did) is exactly the mistake rewriting
 * for production is supposed to catch.
 */

/** ISO timestamp `days` before the participant fixtures' pinned clock, so their dates never move. */
const daysAgo = (days: number) =>
  new Date(Date.parse('2026-08-04T09:00:00Z') - days * 86_400_000).toISOString()

export const PARTICIPANT_ID = NORTH_SEA.participantId
export const SECOND_PARTICIPANT_ID = '00000000-0000-4000-8000-000000000f02'


/**
 * The common case: an admitted NL participant with an anchor KvK identifier
 * (Verified), a second LEI identifier that has lapsed (Rejected), a signed
 * T&C and two contacts. `SanctionScreening` is a deliberate evidence type with
 * NO i18n key, exercising the unmapped-type fallback (D2).
 */
export const PARTICIPANT_PROFILE_FIXTURE: ParticipantProfile = participantProfile({
  participantId: PARTICIPANT_ID,
  status: 'Active',
  createdAt: NORTH_SEA.createdAt,
  admittedAt: NORTH_SEA.admittedAt,
  legalEntity: northSeaLegalEntity(),
  identifiers: [
    participantIdentifier({
      id: '00000000-0000-4000-8000-000000000b05',
      identifierUri: `urn:iso6523:0106:${NORTH_SEA.kvk}`,
      primary: true,
      validationStatus: 'Verified',
      evidence: [
        evidence({
          id: 'e1',
          type: 'KvkCheck',
          validationStatus: 'Approved',
          source: 'Automatic',
          reason: `KvK number ${NORTH_SEA.kvk} resolved to North Sea Logistics B.V., status active.`,
          createdAt: daysAgo(12),
          updatedAt: daysAgo(12),
        }),
        evidence({
          id: 'e2',
          type: 'RegisterExtract',
          validationStatus: 'Approved',
          source: 'Automatic',
          reason: 'Handelsregister extract retrieved; registration end date not set.',
          details: { legalForm: 'Besloten Vennootschap' },
          createdAt: daysAgo(12),
          updatedAt: daysAgo(12),
        }),
        evidence({
          id: 'e3',
          type: 'OnboardingApproval',
          validationStatus: 'Approved',
          source: 'ByAdmin',
          reason:
            'Extract and eHerkenning both name North Sea Logistics B.V. Accepted as submitted.',
          createdAt: daysAgo(10),
          updatedAt: daysAgo(10),
        }),
      ],
    }),
    participantIdentifier({
      id: '00000000-0000-4000-8000-000000000b06',
      identifierUri: `urn:iso6523:0199:${NORTH_SEA.lei}`,
      validationStatus: 'Rejected',
      evidence: [
        evidence({
          id: 'e4',
          type: 'LeiCheck',
          validationStatus: 'Expired',
          source: 'Automatic',
          reason: 'GLEIF registration lapsed on 2026-06-30; the LEI must be renewed.',
          createdAt: daysAgo(12),
          // Deliberately the newest date in the fixture, so a min/max slip in the
          // "oldest verification" computation fails a test that only checked the
          // last row.
          updatedAt: daysAgo(3),
        }),
        evidence({
          id: 'e5',
          type: 'Mandate',
          validationStatus: 'Approved',
          source: 'ByParticipant',
          reason: 'Signed authorisation (volmacht) uploaded during the application.',
          details: { documentId: '00000000-0000-4000-8000-000000000101', documentKind: 'signing-authority' },
          createdAt: daysAgo(11),
          updatedAt: daysAgo(11),
        }),
        evidence({
          // No i18n key maps this type — the unmapped-type fallback must render
          // evidence.type.unknown, never the raw constant.
          id: 'e6',
          // Not a type any i18n key maps — the open type space makes this
          // routine: any plugin can record a kind core does not enumerate.
          type: 'SanctionScreening',
          validationStatus: 'Pending',
          source: 'Automatic',
          createdAt: daysAgo(2),
          updatedAt: daysAgo(2),
        }),
      ],
    }),
  ],
  termsAndConditions: {
    validationStatus: 'Verified',
    signedAt: NORTH_SEA.termsSignedAt,
    evidence: [
      evidence({
        id: 'e7',
        type: 'TermsAndConditionsSignature',
        validationStatus: 'Approved',
        source: 'ByParticipant',
        reason: 'Terms & conditions v1.0.0 (nl) accepted by Arda Yilmaz.',
        details: { documentId: '66666666-0000-4000-8000-000000000002', documentKind: 'other' },
        createdAt: daysAgo(11),
        updatedAt: daysAgo(11),
      }),
    ],
  },
  contacts: northSeaContacts(),
  linkedSystems: {
    endpoints: [],
    m2mClients: northSeaSystems(),
  },
})

/**
 * When each seeded system was created. The detail read (`GET /v1/systems/{id}`) sends this date;
 * the list item a profile and `GET /v1/systems` carry does not, so it is kept beside the systems
 * rather than on them. The mock's detail read takes it from here.
 */
export const SYSTEM_CREATED_AT: Record<string, string> = Object.fromEntries(
  northSeaSystems().map((linked) => [linked.id, linked.validFrom]),
)

/**
 * The production-truthful variant: no writer has landed for contacts or linked
 * systems, so both are `[]` for every real participant today (D1's empty-state
 * requirement). Used as the default mock profile — the populated fixture above
 * is exercised explicitly by tests that need non-empty collections.
 */
export const PARTICIPANT_PROFILE_FIXTURE_EMPTY: ParticipantProfile = {
  ...PARTICIPANT_PROFILE_FIXTURE,
  contacts: [],
  linkedSystems: { endpoints: [], m2mClients: [] },
}

/** The second participant of the multi-holding case, with no attention items and no contacts. */
export const SECOND_PARTICIPANT_PROFILE_FIXTURE: ParticipantProfile = participantProfile({
  participantId: SECOND_PARTICIPANT_ID,
  status: 'Suspended',
  createdAt: daysAgo(45),
  legalEntity: legalEntity({
    primaryLegalName: 'Antwerp Freight Analytics BV',
    street: 'Havenlaan',
    houseNumber: '12',
    postalCode: '2030',
    city: 'Antwerpen',
    countryCode: 'BE',
    verified: true,
  }),
  identifiers: [
    participantIdentifier({
      id: '00000000-0000-4000-8000-000000000b07',
      identifierUri: 'urn:iso6523:0208:0899123456',
      primary: true,
      validationStatus: 'Verified',
      evidence: [
        evidence({
          id: 'e8',
          type: 'RegisterExtract',
          validationStatus: 'Approved',
          source: 'Automatic',
          createdAt: daysAgo(20),
          updatedAt: daysAgo(20),
        }),
      ],
    }),
  ],
  contacts: [],
  linkedSystems: { endpoints: [], m2mClients: [] },
})

/** Every participant the mock's default single-holding caller has. */
export const PARTICIPANT_SUMMARIES_SINGLE: ParticipantSummary[] = [
  participantSummary({
    participantId: PARTICIPANT_ID,
    legalName: NORTH_SEA.legalName,
    status: 'Active',
    city: NORTH_SEA.city,
    countryCode: 'NL',
    createdAt: NORTH_SEA.createdAt,
  }),
]

/** The multi-holding case (D3): two participants, so the selector must render. */
export const PARTICIPANT_SUMMARIES_MULTI: ParticipantSummary[] = [
  ...PARTICIPANT_SUMMARIES_SINGLE,
  participantSummary({
    participantId: SECOND_PARTICIPANT_ID,
    legalName: 'Antwerp Freight Analytics BV',
    status: 'Suspended',
    city: 'Antwerpen',
    countryCode: 'BE',
    createdAt: daysAgo(45),
  }),
]

export const PARTICIPANT_PROFILES_BY_ID: Record<string, ParticipantProfile> = {
  [PARTICIPANT_ID]: PARTICIPANT_PROFILE_FIXTURE,
  [SECOND_PARTICIPANT_ID]: SECOND_PARTICIPANT_PROFILE_FIXTURE,
}

/**
 * {@link SECOND_PARTICIPANT_ID}'s activity feed (COMP-977/COMP-978): it starts
 * already `Suspended` above, so its feed is seeded with the `suspended` entry
 * that put it there, newest first — exactly what the Suspended-banner facts
 * card (reason/effective date/actor) reads.
 */
export const PARTICIPANT_ACTIVITY_FIXTURE: Record<string, ParticipantActivity[]> = {
  [SECOND_PARTICIPANT_ID]: [
    participantActivity({
      kind: 'suspended',
      actor: '00000000-0000-4000-8000-000000000002',
      actorName: 'Admin User',
      actorResolution: 'Known',
      occurredAt: daysAgo(30),
      reason: 'Repeated late settlement of connectivity fees.',
    }),
  ],
}

/**
 * The register-wide admin listing (GET /v1/participants, COMP-598) — every
 * participant across every organization, not just what one caller holds.
 * Distinct fixture from {@link PARTICIPANT_SUMMARIES_MULTI}, which is scoped
 * to the mock's single caller; this one stands in for the whole register and
 * is what the admin Participants screen renders, oldest first (server order).
 */
export const ALL_PARTICIPANT_SUMMARIES: ParticipantListItem[] = [
  { ...PARTICIPANT_SUMMARIES_MULTI[0]!, primaryIdentifier: `KvK ${NORTH_SEA.kvk}`, userNames: ['Arda Yilmaz', 'Sanne de Wit'] },
  { ...PARTICIPANT_SUMMARIES_MULTI[1]!, primaryIdentifier: 'BCE 0899.123.456', userNames: ['Lotte Peeters'] },
]

/**
 * One participant of the busy register: enough to build its listing row and the profile its detail page reads.
 * `created` is days before now; `systems` how many systems it has connected, `users` who is linked to it (a name
 * under two participants is one user who belongs to both).
 */
interface BusyParticipant {
  readonly n: number
  readonly legalName: string
  readonly country: 'NL' | 'BE' | 'DE'
  readonly city: string
  readonly created: number
  readonly suspended?: boolean
  readonly systems: number
  readonly users: readonly string[]
}

/**
 * A register as an admin meets it a few months in, for the participants list's design: long list, filters, search.
 *
 * @implNote Twenty-odd participants across three countries: a few new this month, a few suspended, some without a
 * system yet.
 */
const BUSY_PARTICIPANTS: readonly BusyParticipant[] = [
  { n: 1, legalName: 'Maasvlakte Container Services B.V.', country: 'NL', city: 'Rotterdam', created: 3, systems: 0, users: ['Fleur Jansen'] },
  { n: 2, legalName: 'Rheinhafen Logistik GmbH', country: 'DE', city: 'Duisburg', created: 9, systems: 1, users: ['Jonas Becker', 'Mia Schulz'] },
  { n: 3, legalName: 'Brabant Distributie B.V.', country: 'NL', city: 'Tilburg', created: 16, systems: 2, users: ['Daan Smits', 'Eva Mulder', 'Ruben Bos'] },
  { n: 4, legalName: 'Gentse Haven Logistiek NV', country: 'BE', city: 'Gent', created: 27, systems: 0, users: ['Wout Claes'] },
  { n: 5, legalName: 'Twentse Transport Groep B.V.', country: 'NL', city: 'Enschede', created: 33, systems: 3, users: ['Sophie Meijer', 'Thijs de Boer'] },
  { n: 6, legalName: 'Hanse Cargo Bremen GmbH', country: 'DE', city: 'Bremen', created: 41, systems: 2, users: ['Lukas Wagner'] },
  { n: 7, legalName: 'Limburg Koel- en Vrieshuis B.V.', country: 'NL', city: 'Venlo', created: 48, suspended: true, systems: 1, users: ['Noor Hendriks', 'Bram Willems'] },
  { n: 8, legalName: 'Antwerp Tank Terminals NV', country: 'BE', city: 'Antwerpen', created: 55, systems: 4, users: ['Elise Maes', 'Arne Jacobs', 'Lien Wouters'] },
  { n: 9, legalName: 'Zeeland Bulk Shipping B.V.', country: 'NL', city: 'Vlissingen', created: 63, systems: 1, users: ['Jesse van Dijk'] },
  { n: 10, legalName: 'Westfalen Spedition GmbH', country: 'DE', city: 'Dortmund', created: 70, systems: 0, users: ['Hannah Fischer', 'Paul Weber'] },
  { n: 11, legalName: 'Holland Fresh Logistics B.V.', country: 'NL', city: 'Barendrecht', created: 80, systems: 2, users: ['Lisa Visser', 'Milan de Groot', 'Julia Kok', 'Sem Peters'] },
  { n: 12, legalName: 'Liège Air Cargo SA', country: 'BE', city: 'Liège', created: 92, suspended: true, systems: 1, users: ['Camille Dubois', 'Elise Maes'] },
  { n: 13, legalName: 'Amsterdam Port Services B.V.', country: 'NL', city: 'Amsterdam', created: 104, systems: 3, users: ['Lars Dekker', 'Anouk Brouwer', 'Sanne de Wit'] },
  { n: 14, legalName: 'Groningen Seaports Logistics B.V.', country: 'NL', city: 'Delfzijl', created: 118, systems: 1, users: ['Tim Vos'] },
  { n: 15, legalName: 'Mosel Kühltransporte GmbH', country: 'DE', city: 'Trier', created: 131, systems: 0, users: ['Lea Hoffmann'] },
  { n: 16, legalName: 'Flanders Inland Shipping BV', country: 'BE', city: 'Mechelen', created: 146, systems: 2, users: ['Jens Mertens', 'Ine Goossens', 'Elise Maes'] },
  { n: 17, legalName: 'Utrecht Stadsdistributie B.V.', country: 'NL', city: 'Utrecht', created: 159, systems: 1, users: ['Nina Bakker'] },
  { n: 18, legalName: 'Moerdijk Chemie Opslag B.V.', country: 'NL', city: 'Moerdijk', created: 173, suspended: true, systems: 2, users: ['Koen Kuipers', 'Iris Prins'] },
  { n: 19, legalName: 'Zeebrugge Ro-Ro Terminal NV', country: 'BE', city: 'Brugge', created: 204, systems: 3, users: ['Pieter Lambrechts'] },
  { n: 20, legalName: 'Nijmegen Waal Overslag B.V.', country: 'NL', city: 'Nijmegen', created: 236, systems: 1, users: ['Femke Huisman', 'Gijs Postma'] },
]

const BUSY_PARTICIPANT_ID = (n: number) => `00000000-0000-4000-8000-0000000f1${String(n).padStart(3, '0')}`

/** The primary identifier as people write it, and as the register stores it, per country. */
function busyIdentifier(row: BusyParticipant): { label: string; uri: string } {
  const number = String(70000000 + row.n * 1129)
  if (row.country === 'BE') {
    const enterprise = `0${String(700000000 + row.n * 1129)}`
    return { label: `BCE ${enterprise.slice(0, 4)}.${enterprise.slice(4, 7)}.${enterprise.slice(7)}`, uri: `urn:iso6523:0208:${enterprise}` }
  }
  if (row.country === 'DE') return { label: `EUID DEK1101R.HRB${row.n}7720`, uri: `urn:bdi:legal-id:euid:DEK1101R.HRB${row.n}7720` }
  return { label: `KvK ${number}`, uri: `urn:iso6523:0106:${number}` }
}

const ago = (now: number, days: number) => new Date(now - days * 86_400_000).toISOString()

/** The busy register's listing rows, newest last, as the server orders them (oldest `createdAt` first). */
export function buildBusyRegisterSummaries(now: number = Date.now()): ParticipantListItem[] {
  return [...BUSY_PARTICIPANTS]
    .sort((a, b) => b.created - a.created)
    .map((row) => ({
      ...participantSummary({
        participantId: BUSY_PARTICIPANT_ID(row.n),
        legalName: row.legalName,
        status: row.suspended ? 'Suspended' : 'Active',
        city: row.city,
        countryCode: row.country,
        createdAt: ago(now, row.created),
      }),
      primaryIdentifier: busyIdentifier(row).label,
      userNames: row.users,
    }))
}

/** The busy register's profiles, so a row opens a detail page with its identifier and systems. */
export function buildBusyRegisterProfiles(now: number = Date.now()): Record<string, ParticipantProfile> {
  return Object.fromEntries(
    BUSY_PARTICIPANTS.map((row) => {
      const participantId = BUSY_PARTICIPANT_ID(row.n)
      const createdAt = ago(now, row.created)
      const profile = participantProfile({
        participantId,
        status: row.suspended ? 'Suspended' : 'Active',
        createdAt,
        admittedAt: createdAt,
        legalEntity: legalEntity({ primaryLegalName: row.legalName, city: row.city, countryCode: row.country, verified: true }),
        identifiers: [
          participantIdentifier({
            id: `00000000-0000-4000-8000-0000000f2${String(row.n).padStart(3, '0')}`,
            identifierUri: busyIdentifier(row).uri,
            primary: true,
            validationStatus: 'Verified',
          }),
        ],
        linkedSystems: {
          endpoints: [],
          m2mClients: Array.from({ length: row.systems }, (_, index) => {
            const id = `00000000-0000-4000-8000-0000000f3${String(row.n).padStart(2, '0')}${index}`
            return system({
              id,
              participantId,
              participantName: row.legalName,
              name: `${row.legalName.split(' ')[0]} system ${index + 1}`,
              clientId: `system-${id}`,
              keycloakClientId: id,
              status: 'ACTIVE',
              relationshipType: 'OWN',
              validFrom: createdAt,
            })
          }),
        },
      })
      return [participantId, profile]
    }),
  )
}

/** The association's own participant entry, which operates the association's systems in the busy systems fleet. */
export const ASSOCIATION_PARTICIPANT_ID = '00000000-0000-4000-8000-0000000fa000'

/** The association's own systems: what the systems list's Owner filter and Association card single out. */
const ASSOCIATION_SYSTEMS = [
  { name: 'Register sync', created: 240 },
  { name: 'Onboarding checks runner', created: 180 },
  { name: 'Network monitor', created: 61, suspended: true },
] as const

/**
 * The association as a participant of its own register, with the systems it operates. For the systems list's
 * design; only the mock knows which systems are the association's (the `operatedByAssociation` backend ask).
 */
export function buildAssociationProfile(now: number = Date.now()): ParticipantProfile {
  const createdAt = ago(now, 250)
  return participantProfile({
    participantId: ASSOCIATION_PARTICIPANT_ID,
    status: 'Active',
    createdAt,
    admittedAt: createdAt,
    legalEntity: legalEntity({ primaryLegalName: 'BDI Association', city: 'Delft', countryCode: 'NL', verified: true }),
    linkedSystems: {
      endpoints: [],
      m2mClients: ASSOCIATION_SYSTEMS.map((row, index) => {
        const id = `00000000-0000-4000-8000-0000000fa10${index}`
        return system({
          id,
          participantId: ASSOCIATION_PARTICIPANT_ID,
          participantName: 'BDI Association',
          name: row.name,
          clientId: `system-${id}`,
          keycloakClientId: id,
          status: 'suspended' in row ? 'SUSPENDED' : 'ACTIVE',
          relationshipType: 'OWN',
          validFrom: ago(now, row.created),
        })
      }),
    },
  })
}
