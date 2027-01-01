import { systemAuditPayload } from '../../lib/systemAuditPresentation'

import type { ParticipantActivityItem, ParticipantDetailAsks, ParticipantProfile, ParticipantUserEvent, ProfileFieldChange, System, SystemAuditEntry, UserListItem } from '../types'

import { MOCK_ADMIN_USER_ID } from './fixtures'
import { NORTH_SEA, NORTH_SEA_PEOPLE, northSeaContacts, northSeaLegalEntity, northSeaSystem, northSeaSystems } from './northSeaFixture'
import { PARTICIPANT_ID } from './participantFixtures'
import { evidence, participantActivity, participantIdentifier, participantProfile, systemAuditEntry } from './wire'

/**
 * The admin participant detail's design data: one participant with every block filled, as the one-page detail is
 * designed with. The mock toolbar seeds it over {@link PARTICIPANT_ID}; tests that read the plain fixture never see it.
 *
 * @implNote fixed dates, in the spring and autumn of 2026, so the page reads like the design.
 */

const ADMIN_NAME = 'Anneke Boekeloo-van der Smit'
const ARDA = '00000000-0000-4000-8000-0000000a0d01'
const JOOST = '00000000-0000-4000-8000-0000000a0d02'

const LEGAL_NAME = NORTH_SEA.legalName

/** The register the participant came through: its notes are the notes on the participant's documents. */
export const DESIGN_ONBOARDING_REQUEST_ID = '44444444-4444-4444-4444-444444444444'

/** Evidence ids the design's notes and "proves" labels refer to. */
export const DESIGN_EVIDENCE = {
  extract: 'design-e-extract',
  mandate: 'design-e-mandate',
  articles: 'design-e-articles',
  terms: 'design-e-terms',
} as const

/** Six more active systems, for the "many systems" state. */
export function manyDesignSystems(): System[] {
  return ['Route API', 'Planning export', 'Shipment data', 'Stock feed', 'Returns link', 'Status endpoint'].map((name, index) =>
    northSeaSystem(String(20 + index * 2 + 1), name, { validFrom: '2026-10-02T09:00:00Z' }),
  )
}

/** When each design system last did something; a backend ask. */
export const DESIGN_SYSTEM_ACTIVITY: Record<string, string> = {
  '00000000-0000-4000-8000-000000000c11': '2026-11-20T07:12:00Z',
  '00000000-0000-4000-8000-000000000c12': '2026-11-18T15:40:00Z',
  '00000000-0000-4000-8000-000000000c13': '2026-11-13T10:05:00Z',
  '00000000-0000-4000-8000-000000000c14': '2026-11-15T08:30:00Z',
  '00000000-0000-4000-8000-000000000c15': '2026-07-21T11:00:00Z',
}

/** The participant with every block filled: company, address, three identifiers, three documents, people, systems. */
export function designParticipantProfile(): ParticipantProfile {
  return participantProfile({
    participantId: PARTICIPANT_ID,
    status: 'Active',
    createdAt: NORTH_SEA.createdAt,
    admittedAt: NORTH_SEA.admittedAt,
    legalEntity: northSeaLegalEntity(),
    identifiers: [
      participantIdentifier({
        id: 'design-id-kvk',
        identifierUri: `urn:iso6523:0106:${NORTH_SEA.kvk}`,
        primary: true,
        validationStatus: 'Verified',
        evidence: [
          evidence({
            id: DESIGN_EVIDENCE.extract,
            type: 'RegisterExtract',
            validationStatus: 'Approved',
            source: 'Automatic',
            reason: 'KvK extract retrieved; North Sea Logistics B.V., registered and active.',
            // The register's data as a request's extract carries it, so the participant page shows the review's rows.
            details: {
              statutoryName: 'North Sea Logistics B.V.',
              registrationNumber: NORTH_SEA.kvk,
              legalForm: 'Besloten Vennootschap',
              establishmentNumber: `0000${NORTH_SEA.kvk}`,
              address: 'Havenweg 12 B, 3089 JB Rotterdam',
              registrationStartDate: '2011-04-05',
            },
            createdAt: '2026-03-10T09:00:00Z',
            updatedAt: '2026-03-10T09:00:00Z',
          }),
          evidence({
            id: DESIGN_EVIDENCE.mandate,
            type: 'Mandate',
            validationStatus: 'Approved',
            source: 'ByParticipant',
            reason: 'Signed authorisation uploaded during the application.',
            details: { documentId: '00000000-0000-4000-8000-000000000101', fileName: 'Signing-authority.pdf', documentKind: 'signing-authority' },
            createdAt: '2026-03-11T09:00:00Z',
            updatedAt: '2026-03-11T09:00:00Z',
          }),
          // The request's own upload stays with the participant, with the tag it got in the review.
          evidence({
            id: DESIGN_EVIDENCE.articles,
            type: 'Document',
            validationStatus: 'Approved',
            source: 'ByParticipant',
            details: { documentId: '00000000-0000-4000-8000-000000000102', fileName: 'statuten-north-sea-logistics.pdf', documentKind: 'articles' },
            createdAt: '2026-03-11T08:30:00Z',
            updatedAt: '2026-03-11T08:30:00Z',
          }),
        ],
      }),
      participantIdentifier({
        id: 'design-id-euid',
        identifierUri: `urn:bdi:legal-id:euid:NLNHR.${NORTH_SEA.kvk}`,
        validationStatus: 'Verified',
      }),
      participantIdentifier({
        id: 'design-id-lei',
        identifierUri: `urn:iso6523:0199:${NORTH_SEA.lei}`,
        validationStatus: 'Rejected',
      }),
    ],
    termsAndConditions: {
      validationStatus: 'Verified',
      signedAt: NORTH_SEA.termsSignedAt,
      evidence: [
        evidence({
          id: DESIGN_EVIDENCE.terms,
          type: 'TermsAndConditionsSignature',
          validationStatus: 'Approved',
          source: 'ByParticipant',
          reason: 'Participant terms v1.0.0 accepted by Arda Yilmaz.',
          details: { documentId: '66666666-0000-4000-8000-000000000002', documentKind: 'other' },
          createdAt: '2026-03-12T09:00:00Z',
          updatedAt: '2026-03-12T09:00:00Z',
        }),
      ],
    },
    contacts: northSeaContacts(),
    linkedSystems: { endpoints: [], m2mClients: northSeaSystems() },
  })
}

/** The people with an account, in the order the users listing names them: admin, IT, the invited one, the one who left. */
export const DESIGN_USER_NAMES = ['Arda Yilmaz', 'Joost de Wit', 'Sanne Bakker', 'Rob Smit']
/** Six more users, for the "many users" state. */
export const MANY_DESIGN_USER_NAMES = ['Noor Bakker', 'Mila de Boer', 'Ilias van Dijk', 'Eva Smit', 'Amir Jansen', 'Lena Vos']

/** Account and membership history for the people in the design scenario. */
export function designParticipantUserActivity(user: UserListItem): ParticipantUserEvent[] {
  const role = user.memberships.find((m) => m.participantId === PARTICIPANT_ID)?.roles[0]
  if (!role) return []
  if (user.fullName === 'Arda Yilmaz') {
    return [{ kind: 'ONBOARDED', at: '2026-03-12T14:00:00Z', by: ADMIN_NAME, role }]
  }
  if ((user.status === 'INVITED' || user.status === 'EXPIRED') && user.invitedAt) {
    return [{ kind: 'INVITED', at: user.invitedAt, by: user.invitedByName ?? 'Arda Yilmaz', role }]
  }
  if (user.fullName === 'Rob Smit') {
    const rob = NORTH_SEA_PEOPLE.rob
    return [
      { kind: 'DEACTIVATED', at: rob.deactivatedAt, by: 'Arda Yilmaz' },
      { kind: 'ACCEPTED', at: rob.joinedAt, by: user.fullName },
      { kind: 'INVITED', at: rob.invitedAt, by: 'Arda Yilmaz', role },
    ]
  }
  const joost = user.fullName === 'Joost de Wit'
  const history: ParticipantUserEvent[] = [
    { kind: 'ACCEPTED', at: NORTH_SEA_PEOPLE.joost.joinedAt, by: user.fullName },
    { kind: 'INVITED', at: NORTH_SEA_PEOPLE.joost.invitedAt, by: 'Arda Yilmaz', role: joost ? 'SIGNATORY' : role },
  ]
  if (joost) {
    history.unshift({
      kind: 'ROLE_CHANGED', at: NORTH_SEA_PEOPLE.joost.roleChangedAt, by: 'Arda Yilmaz', role, previousRole: 'SIGNATORY',
    })
  }
  return history
}

/** Audit fixtures use the same event dates and reasons as the participant feed. */
export function designSystemAuditTrail(system: System, activity: readonly ParticipantActivityItem[]): SystemAuditEntry[] {
  const trail = activity.flatMap((event) => {
    if (event.systemName !== system.name || !event.occurredAt) return []
    const action = event.kind === 'system-suspended' ? 'Suspended' : event.kind === 'system-archived' ? 'Deleted' : undefined
    if (!action) return []
    return [systemAuditEntry({
      id: `${system.id}-${action}-${event.occurredAt}`,
      entityKey: system.id,
      action,
      createdAt: event.occurredAt,
      performedByAdmin: action === 'Suspended',
      performedBy: event.actor,
      performedByName: event.actorName,
      performedByResolution: event.actorResolution,
      reason: event.reason,
      payload: event.reason ? systemAuditPayload({ reason: event.reason }) : null,
    })]
  })
  const tmsLink = system.name === 'TMS link'
  if (tmsLink) {
    // One edit of each kind, so Recent activity shows every edit label: note only, name only, both.
    trail.push(
      systemAuditEntry({
        id: `${system.id}-Modified-note`,
        entityKey: system.id,
        action: 'Modified',
        createdAt: '2026-11-19T10:30:00Z',
        performedByAdmin: false,
        performedBy: JOOST,
        performedByName: 'Joost de Wit',
        performedByResolution: 'Known',
        payload: systemAuditPayload({ note: { from: 'PO-1001', to: null } }),
      }),
      systemAuditEntry({
        id: `${system.id}-Modified-name`,
        entityKey: system.id,
        action: 'Modified',
        createdAt: '2026-08-18T09:00:00Z',
        performedByAdmin: true,
        performedBy: MOCK_ADMIN_USER_ID,
        performedByName: ADMIN_NAME,
        performedByResolution: 'Known',
        payload: systemAuditPayload({ name: { from: 'TMS test link', to: system.name } }),
      }),
      systemAuditEntry({
        id: `${system.id}-Modified-both`,
        entityKey: system.id,
        action: 'Modified',
        createdAt: '2026-05-20T14:15:00Z',
        performedByAdmin: true,
        performedBy: MOCK_ADMIN_USER_ID,
        performedByName: ADMIN_NAME,
        performedByResolution: 'Known',
        payload: systemAuditPayload({ name: { from: 'TMS pilot', to: 'TMS test link' }, note: { from: null, to: 'PO-1001' } }),
      }),
    )
  }
  if (system.validFrom) {
    trail.push(systemAuditEntry({
      id: `${system.id}-Added`,
      entityKey: system.id,
      action: 'Added',
      createdAt: system.validFrom,
      performedByAdmin: false,
      performedBy: JOOST,
      performedByName: 'Joost de Wit',
      performedByResolution: 'Known',
      payload: tmsLink ? systemAuditPayload({ name: 'TMS pilot' }) : null,
    }))
  }
  return trail
}

/** What the design reads that no endpoint sends yet. */
export const DESIGN_ASKS: ParticipantDetailAsks = {
  tradeName: 'NSL',
  businessKind: 'Carrier',
  onboardingRequestId: DESIGN_ONBOARDING_REQUEST_ID,
  registerExtractRetrievedAt: '2026-03-10T09:00:00Z',
  proves: {
    [DESIGN_EVIDENCE.extract]: 'registrationNumber',
    [DESIGN_EVIDENCE.mandate]: 'signingAuthority',
    [DESIGN_EVIDENCE.terms]: 'terms',
  },
}

/** The note on the KvK extract, as the reviewer left it during onboarding. */
export const DESIGN_EXTRACT_NOTE_TEXT = 'KvK number matches the registration.'

const event = ({ systemName, changes, ...given }: Parameters<typeof participantActivity>[0] & { systemName?: string; changes?: ProfileFieldChange[] }): ParticipantActivityItem => ({
  ...participantActivity({ actorResolution: 'Known', ...given }),
  systemName: systemName ?? null,
  ...(changes ? { changes } : {}),
})

/** The address the participant gave itself after admission, in the "own address" state; the register still has the old one. */
export const DESIGN_OWN_ADDRESS = { street: 'Waalhaven Zuidzijde', houseNumber: '19', addition: null, postalCode: '3089 JH', city: 'Rotterdam' }

/** The participant's own change to {@link DESIGN_OWN_ADDRESS}, as the activity shows it. */
export function designAddressChange(): ParticipantActivityItem {
  return event({
    kind: 'profile-changed', occurredAt: '2026-12-15T10:05:00Z', actor: ARDA, actorName: 'Arda Yilmaz',
    changes: [{ field: 'address', from: 'Havenweg 12 B, 3089 JB Rotterdam', to: 'Waalhaven Zuidzijde 19, 3089 JH Rotterdam' }],
  })
}

/** The participant's history, newest first; system events name their system (a backend ask). */
export function designParticipantActivity(): ParticipantActivityItem[] {
  return [
    event({
      kind: 'profile-changed', occurredAt: '2026-12-01T13:20:00Z', actor: ARDA, actorName: 'Arda Yilmaz',
      changes: [
        { field: 'tradingName', from: null, to: 'NSL' },
        { field: 'website', from: 'https://northsea-logistics.nl', to: 'https://northsea.nl' },
      ],
    }),
    event({ kind: 'system-suspended', occurredAt: '2026-11-15T08:30:00Z', actor: MOCK_ADMIN_USER_ID, actorName: ADMIN_NAME, reason: 'Certificate expired.', systemName: 'Track & Trace feed' }),
    event({ kind: 'system-archived', occurredAt: '2026-11-02T11:00:00Z', actor: JOOST, actorName: 'Joost de Wit', systemName: 'Legacy EDI' }),
    event({ kind: 'system-created', occurredAt: '2026-06-09T09:00:00Z', actor: JOOST, actorName: 'Joost de Wit', systemName: 'Customs gateway' }),
    event({ kind: 'admitted', occurredAt: '2026-03-12T14:00:00Z', actor: MOCK_ADMIN_USER_ID, actorName: ADMIN_NAME }),
    event({ kind: 'terms-signed', occurredAt: '2026-03-12T09:00:00Z', actor: ARDA, actorName: 'Arda Yilmaz' }),
    event({ kind: 'invited', occurredAt: '2026-03-04T10:30:00Z', actor: MOCK_ADMIN_USER_ID, actorName: ADMIN_NAME }),
    event({ kind: 'request-created', occurredAt: '2026-03-04T10:00:00Z', actor: ARDA, actorName: 'Arda Yilmaz' }),
  ]
}

/** The suspension the "suspended" state shows, and the systems it suspended with it. */
export const DESIGN_SUSPENSION = {
  at: '2026-11-14T09:00:00Z',
  reason: 'Investigation into token misuse.',
  actorName: ADMIN_NAME,
}
