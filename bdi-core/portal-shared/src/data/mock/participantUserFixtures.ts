import type { ParticipantUser, ParticipantUsers, UserRole } from '../types'

import { NORTH_SEA, NORTH_SEA_PEOPLE } from './northSeaFixture'

/**
 * The mock's users of North Sea Logistics B.V. (the participant in `participantFixtures.ts`), for the participant
 * users page: the same four people the admin portal lists for it (`DESIGN_USER_NAMES`), with the same addresses,
 * roles and dates. They cover every account state: active users with each role, an open invitation and an inactive
 * user. Arda Yilmaz, the mock's signed-in person, is the requester who became its admin, and its only active one, so
 * the last-admin block shows on their own row.
 *
 * @implNote the dates are fixed, so the list's order and its "joined" column never move between reloads.
 */

export const VIEWER_ID = 'pu-arda'
export const VIEWER_NAME = 'Arda Yilmaz'

function user(partial: Partial<ParticipantUser> & Pick<ParticipantUser, 'id' | 'fullName' | 'email' | 'roles'>): ParticipantUser {
  return {
    status: 'ACTIVE',
    joinedAt: null,
    invitedAt: null,
    deactivatedAt: null,
    deactivationReason: null,
    ...partial,
  }
}

const PARTICIPANT_USERS: readonly ParticipantUser[] = [
  user({ id: VIEWER_ID, fullName: VIEWER_NAME, email: 'arda.yilmaz@north.nl', roles: ['PARTICIPANT_ADMIN', 'SIGNATORY'], joinedAt: NORTH_SEA.admittedAt }),
  user({
    id: 'pu-joost',
    fullName: 'Joost de Wit',
    email: 'joost.de.wit@north.nl',
    roles: ['IT_RESPONSIBLE'],
    joinedAt: NORTH_SEA_PEOPLE.joost.joinedAt,
    invitedAt: NORTH_SEA_PEOPLE.joost.invitedAt,
    invitedBy: VIEWER_NAME,
  }),
  user({
    id: 'pu-sanne',
    fullName: 'Sanne Bakker',
    email: 'sanne.bakker@north.nl',
    roles: ['SIGNATORY'],
    status: 'INVITED',
    invitedAt: NORTH_SEA_PEOPLE.sanne.invitedAt,
    invitedBy: NORTH_SEA_PEOPLE.sanne.invitedBy,
    invitationExpiresAt: NORTH_SEA_PEOPLE.sanne.invitationExpiresAt,
  }),
  user({
    id: 'pu-rob',
    fullName: 'Rob Smit',
    email: 'rob.smit@north.nl',
    roles: ['IT_RESPONSIBLE'],
    status: 'INACTIVE',
    joinedAt: NORTH_SEA_PEOPLE.rob.joinedAt,
    invitedAt: NORTH_SEA_PEOPLE.rob.invitedAt,
    invitedBy: VIEWER_NAME,
    deactivatedAt: NORTH_SEA_PEOPLE.rob.deactivatedAt,
    deactivationReason: NORTH_SEA_PEOPLE.rob.deactivationReason,
  }),
]

/** Who the mock's signed-in person is on the users page: the participant admin, or a user without that role. */
export type MockViewer = 'admin' | 'user'

/** The role the viewer holds in each mock state; a normal user here runs the IT. */
const VIEWER_ROLES: Record<MockViewer, UserRole[]> = { admin: ['PARTICIPANT_ADMIN', 'SIGNATORY'], user: ['IT_RESPONSIBLE'] }

/**
 * The users as the server would send them to the viewer: a participant admin gets every row, anyone else only the
 * active users. `onlyViewer` leaves the viewer alone in the organisation, for the page's empty state; the invitations
 * sent since the last reset still show.
 */
export function participantUsersFor(viewer: MockViewer, onlyViewer: boolean, invited: readonly ParticipantUser[] = []): ParticipantUsers {
  const all = [...PARTICIPANT_USERS, ...invited].map((row) =>
    row.id === VIEWER_ID ? { ...row, roles: VIEWER_ROLES[viewer] } : row,
  )
  const sent = new Set(invited.map((row) => row.id))
  const team = onlyViewer ? all.filter((row) => row.id === VIEWER_ID || sent.has(row.id)) : all
  const users = viewer === 'admin' ? team : team.filter((row) => row.status === 'ACTIVE')
  return { viewerId: VIEWER_ID, users }
}
