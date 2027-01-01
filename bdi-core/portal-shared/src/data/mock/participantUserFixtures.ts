import type { ParticipantUser, ParticipantUsers, UserRole } from '../types'

import { NORTH_SEA, NORTH_SEA_PEOPLE } from './northSeaFixture'

/**
 * The mock's users of North Sea Logistics B.V. (the participant in `participantFixtures.ts`), for the participant
 * users page: the four people the admin portal lists for it (`DESIGN_USER_NAMES`), with the same addresses, roles and
 * dates, and two invitations only this page lists. They cover every state: active users with each role, an open, an
 * expired and a revoked invitation, and an inactive user. Arda Yilmaz, the mock's signed-in person, is the requester who became its admin, and its only active one, so
 * the last-admin block shows on their own row.
 *
 * @implNote the dates are fixed, so the list's order and its "joined" column never move between reloads. Only the open
 * invitation counts back from today, or it would run out.
 */

const DAY_MS = 86_400_000
/** How long an invitation link works. */
const INVITATION_DAYS = 7

/** When an invitation sent at this moment runs out. */
export const invitationExpiry = (sentAt: number) => new Date(sentAt + INVITATION_DAYS * DAY_MS).toISOString()

const LOTTE_INVITED = Date.now() - 2 * DAY_MS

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
  user({
    id: 'pu-lotte',
    fullName: 'Lotte Peters',
    email: 'lotte.peters@north.nl',
    roles: ['IT_RESPONSIBLE'],
    status: 'INVITED',
    invitedAt: new Date(LOTTE_INVITED).toISOString(),
    invitedBy: VIEWER_NAME,
    invitationExpiresAt: invitationExpiry(LOTTE_INVITED),
  }),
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
    status: 'EXPIRED',
    invitedAt: NORTH_SEA_PEOPLE.sanne.invitedAt,
    invitedBy: NORTH_SEA_PEOPLE.sanne.invitedBy,
    invitationExpiresAt: NORTH_SEA_PEOPLE.sanne.invitationExpiresAt,
  }),
  user({
    id: 'pu-daan',
    fullName: 'Daan Visser',
    email: 'daan.visser@north.nl',
    roles: ['IT_RESPONSIBLE'],
    status: 'REVOKED',
    invitedAt: '2026-10-19T08:15:00Z',
    invitedBy: VIEWER_NAME,
    revokedAt: '2026-10-21T13:40:00Z',
    revokedBy: VIEWER_NAME,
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
    deactivatedBy: VIEWER_NAME,
    deactivationReason: NORTH_SEA_PEOPLE.rob.deactivationReason,
  }),
]

/**
 * Who the mock's signed-in person is on the users page: the participant admin, a signatory without the admin role (who
 * has the same rights), or a user without either.
 */
export type MockViewer = 'admin' | 'signatory' | 'user'

/** The participant admin when the viewer does not have that role. */
const OTHER_ADMIN = 'pu-joost'

/** The role the viewer holds in each mock state; a normal user here runs the IT. */
const VIEWER_ROLES: Record<MockViewer, UserRole[]> = {
  admin: ['PARTICIPANT_ADMIN', 'SIGNATORY'],
  signatory: ['SIGNATORY'],
  user: ['IT_RESPONSIBLE'],
}

/**
 * The users as the server would send them to the viewer: a participant admin or signatory gets every row, anyone else
 * every row but the inactive users. `onlyViewer` leaves the viewer alone in the organisation, for the page's empty state; the invitations
 * sent since the last reset still show.
 */
export function participantUsersFor(viewer: MockViewer, onlyViewer: boolean, invited: readonly ParticipantUser[] = []): ParticipantUsers {
  const all = [...PARTICIPANT_USERS, ...invited].map((row) => {
    if (row.id === VIEWER_ID) return { ...row, roles: VIEWER_ROLES[viewer] }
    // When the viewer is not the admin, Joost is: a participant always keeps an active participant admin.
    if (viewer !== 'admin' && row.id === OTHER_ADMIN) return { ...row, roles: [...row.roles, 'PARTICIPANT_ADMIN' as const] }
    return row
  })
  const sent = new Set(invited.map((row) => row.id))
  const team = onlyViewer ? all.filter((row) => row.id === VIEWER_ID || sent.has(row.id)) : all
  const users = viewer === 'user' ? team.filter((row) => row.status !== 'INACTIVE') : team
  return { viewerId: VIEWER_ID, users }
}
