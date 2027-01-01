import type { ParticipantListItem, UserCredential, UserListItem, UserRole, UserStatus } from '../types'

/**
 * The mock's users for the admin users page, built from the names the participants listing carries.
 *
 * @implNote no endpoint sends users yet (a backend ask). Building them from `ParticipantListAsks.userNames` keeps the
 * participants list's Users column in step, and one name under two participants becomes one user with two memberships.
 * Everything else is derived from the name, so a user stays the same across reloads and tests. The named sets below
 * give the page the states it has to show.
 */

/** Invited, never signed in. The first has not given a name yet, so the page shows the address alone. */
const INVITED = ['Sem Peters', 'Fleur Jansen', 'Gijs Postma', 'Sanne Bakker']
const INVITED_WITHOUT_NAME = 'Sem Peters'
/** Switched off: left the company, or the participant asked for it. */
const INACTIVE = ['Bram Willems', 'Paul Weber', 'Rob Smit']
/**
 * A forced password reset the user has not finished yet. Elise Maes is also at three participants, so her row shows
 * both signals at once.
 */
const RESET_PENDING = ['Thijs de Boer', 'Elise Maes']
/** Signs in through an external identity provider, so has no password to reset here. */
const EXTERNAL_LOGIN = ['Jonas Becker']

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

/** A small stable number per text, so derived values do not change between reads. */
function seedOf(text: string): number {
  let hash = 7
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash
}

/** Lowercase ASCII, letters only: "Kühltransporte" → "kuhltransporte". */
const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[^a-zA-Z ]/g, '')
    .toLowerCase()

/** "Jonas Becker" at "Rheinhafen Logistik GmbH" (DE) → "jonas.becker@rheinhafen.de". */
function emailOf(name: string, participant: ParticipantListItem): string {
  const domain = slug(participant.legalName ?? 'participant').split(' ')[0] || 'participant'
  return `${slug(name).trim().split(/\s+/).join('.')}@${domain}.${(participant.countryCode ?? 'nl').toLowerCase()}`
}

/** A user's roles by their place in the participant's list: the first runs it and signs, the second runs the IT. */
function rolesAt(index: number): UserRole[] {
  if (index === 0) return ['PARTICIPANT_ADMIN', 'SIGNATORY']
  if (index === 1) return ['IT_RESPONSIBLE']
  return index % 2 === 0 ? ['SIGNATORY'] : ['IT_RESPONSIBLE']
}

/** The sign-in methods an active user set up; a quarter set up none, which MFA on acceptance and production forbids. */
const CREDENTIAL_SETS: readonly UserCredential[][] = [
  [],
  ['AUTHENTICATOR', 'RECOVERY_CODES'],
  ['PASSKEY', 'RECOVERY_CODES'],
  ['AUTHENTICATOR', 'PASSKEY', 'RECOVERY_CODES'],
]

function statusOf(name: string): UserStatus {
  if (INVITED.includes(name)) return 'INVITED'
  if (INACTIVE.includes(name)) return 'INACTIVE'
  return 'ACTIVE'
}

/** Every user the listing's `userNames` mention, one per name, in the order they first appear. */
export function buildUsers(participants: readonly ParticipantListItem[], now: number = Date.now()): UserListItem[] {
  const users = new Map<string, UserListItem>()
  for (const participant of participants) {
    ;(participant.userNames ?? []).forEach((name, index) => {
      const membership = { participantId: participant.participantId, participantName: participant.legalName, roles: rolesAt(index) }
      const known = users.get(name)
      if (known) {
        known.memberships.push(membership)
        return
      }
      const seed = seedOf(name)
      const status = statusOf(name)
      users.set(name, {
        id: `00000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`,
        fullName: name === INVITED_WITHOUT_NAME ? null : name,
        email: emailOf(name, participant),
        status,
        memberships: [membership],
        lastSignInAt:
          status === 'ACTIVE'
            ? new Date(now - (seed % 45) * DAY_MS - (seed % 9) * HOUR_MS).toISOString()
            : status === 'INACTIVE'
              ? new Date(now - (140 + (seed % 90)) * DAY_MS).toISOString()
              : null,
        invitedAt: status === 'INVITED' ? new Date(now - (1 + (seed % 9)) * DAY_MS).toISOString() : null,
        credentials: status === 'INVITED' ? [] : [...CREDENTIAL_SETS[seed % CREDENTIAL_SETS.length]!],
        passwordResetPending: RESET_PENDING.includes(name),
        externalLogin: EXTERNAL_LOGIN.includes(name),
      })
    })
  }
  return [...users.values()]
}
