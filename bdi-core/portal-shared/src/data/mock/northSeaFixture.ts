import type { ParticipantProfile, System } from '../types'

import { contact, legalEntity, system } from './wire'

/**
 * North Sea's own facts, as both portals show them: the participant's own page reads them from
 * the participant fixture, the admin participant detail from its design profile.
 */
export const NORTH_SEA = {
  participantId: '00000000-0000-4000-8000-000000000f01',
  legalName: 'North Sea Logistics B.V.',
  kvk: '54888085',
  lei: '724500ABCD1234567833',
  createdAt: '2026-03-04T10:00:00Z',
  admittedAt: '2026-03-12T14:00:00Z',
  termsSignedAt: '2026-03-12T09:00:00Z',
  street: 'Havenweg',
  houseNumber: '12',
  addition: 'B',
  postalCode: '3089 JB',
  city: 'Rotterdam',
  website: 'https://northsea.nl',
} as const

/** North Sea's address, as its legal entity carries it. */
export function northSeaLegalEntity(): ParticipantProfile['legalEntity'] {
  return legalEntity({
    primaryLegalName: NORTH_SEA.legalName,
    street: NORTH_SEA.street,
    houseNumber: NORTH_SEA.houseNumber,
    addition: NORTH_SEA.addition,
    postalCode: NORTH_SEA.postalCode,
    city: NORTH_SEA.city,
    countryCode: 'NL',
    verified: true,
    website: NORTH_SEA.website,
  })
}

/** North Sea's contacts: who runs it, who runs its IT, and who pays. */
export function northSeaContacts(): NonNullable<ParticipantProfile['contacts']> {
  return [
    contact({ contactType: 'Primary', fullName: 'Arda Yilmaz', email: 'arda.yilmaz@north.nl', phone: '06 1234 5678' }),
    contact({ contactType: 'Technical', fullName: 'Joost de Wit', email: 'joost.de.wit@north.nl' }),
    contact({ contactType: 'Billing', fullName: 'Peter Jansen', phone: '010 555 1234', otherContact: 'Available on weekdays' }),
  ]
}

/**
 * North Sea's people with an account, as both portals list them: the admin builds them from these names
 * (`userFixtures.ts`), the participant users page from `participantUserFixtures.ts`. Arda runs the organisation,
 * Joost its IT, Sanne was invited to sign, and Rob left the company.
 */
export const NORTH_SEA_PEOPLE = {
  joost: { invitedAt: '2026-04-06T08:30:00Z', joinedAt: '2026-04-07T10:20:00Z', roleChangedAt: '2026-06-08T13:45:00Z' },
  sanne: { invitedAt: '2026-11-10T09:00:00Z', invitedBy: 'Arda Yilmaz', invitationExpiresAt: '2026-11-17T09:00:00Z' },
  rob: {
    invitedAt: '2026-03-16T09:00:00Z',
    joinedAt: '2026-03-17T08:45:00Z',
    deactivatedAt: '2026-10-02T15:20:00Z',
    deactivationReason: 'Left the company',
  },
} as const

/** One of North Sea's systems: its id ends in `c<n>`, and the client id is derived from it. */
export function northSeaSystem(n: string, name: string, given: Partial<System> & Pick<System, 'validFrom'>): System {
  return system({
    id: `00000000-0000-4000-8000-000000000c${n}`,
    participantId: NORTH_SEA.participantId,
    participantName: NORTH_SEA.legalName,
    name,
    clientId: `system-00000000-0000-4000-8000-000000000c${n}`,
    keycloakClientId: `00000000-0000-4000-8000-000000000c${n}`,
    archived: false,
    suspended: false,
    status: 'ACTIVE',
    relationshipType: 'OWN',
    ...given,
  })
}

/**
 * North Sea's systems, as both portals list them: three active, one suspended by the association (so the member sees
 * Unsuspend locked), one archived. The last digit of an id sets its kind in the mock (a multiple of three is general),
 * so the customs gateway is the one general system.
 */
export function northSeaSystems(): System[] {
  return [
    northSeaSystem('11', 'TMS link', { validFrom: '2026-03-12T09:00:00Z' }),
    northSeaSystem('12', 'Planning API', { validFrom: '2026-04-02T09:00:00Z' }),
    northSeaSystem('13', 'Customs gateway', { validFrom: '2026-06-09T09:00:00Z' }),
    northSeaSystem('14', 'Track & Trace feed', {
      validFrom: '2026-05-03T09:00:00Z',
      suspended: true,
      suspendedByAssociation: true,
      status: 'SUSPENDED',
    }),
    northSeaSystem('15', 'Legacy EDI', {
      validFrom: '2026-03-12T09:00:00Z',
      validUntil: '2026-11-02T09:00:00Z',
      archived: true,
      status: 'ARCHIVED',
    }),
  ]
}
