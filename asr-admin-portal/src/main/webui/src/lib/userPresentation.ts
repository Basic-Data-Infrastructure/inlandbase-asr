import type { ActivityCardItem } from '@/components/ActivityCard.vue'
import type { UserListItem, UserRole, UserStatus } from '@/data'
import { ACTIVITY_KIND } from '@/lib/activityPresentation'
import { formatDate } from '@/lib/format'

/**
 * How a user shows in the admin portal, shared by the users page and the users tab on a participant's detail, so the
 * two show the same thing under the same labels.
 */

/** The support actions an admin can take on one user's account. */
export const USER_SUPPORT_ACTIONS = ['passwordReset', 'credentialsReset'] as const
/** The actions on a user's access to one participant, offered where that participant is on screen. */
export const USER_ACCESS_ACTIONS = ['resendInvitation', 'revokeAccess'] as const
export type UserAccessAction = (typeof USER_ACCESS_ACTIONS)[number]
export type UserSupportAction = (typeof USER_SUPPORT_ACTIONS)[number] | UserAccessAction

/** Why a support action is off for a user: a key under `usersList.actions`. */
export type ActionBlock = 'notForInvited' | 'notForInactive' | 'noCredentials' | 'onlyInvited' | 'ownAccount' | 'externalLogin'

/** Whether the user has not accepted their invitation yet, still open or expired. */
export const waitsOnInvitation = (user: Pick<UserListItem, 'status'>) => user.status === 'INVITED' || user.status === 'EXPIRED'

/**
 * Why the action cannot run for this user, or null when it can. An invited user has no password or sign-in methods
 * yet, and an inactive one cannot sign in at all; resetting sign-in methods needs at least one to remove.
 * An admin resets their own password on the sign-in page, and an external identity provider manages its own.
 */
export function actionBlockedBy(user: UserListItem, action: UserSupportAction, isSelf = false): ActionBlock | null {
  if (action === 'resendInvitation') return waitsOnInvitation(user) ? null : 'onlyInvited'
  if (action === 'revokeAccess') return null
  if (waitsOnInvitation(user)) return 'notForInvited'
  if (user.status === 'INACTIVE') return 'notForInactive'
  if (action === 'passwordReset' && isSelf) return 'ownAccount'
  if (action === 'passwordReset' && user.externalLogin) return 'externalLogin'
  if (action === 'credentialsReset' && user.credentials.length === 0) return 'noCredentials'
  return null
}

const CHIP: Record<UserStatus, 'Active' | 'Invited' | 'Expired' | 'Inactive'> = { ACTIVE: 'Active', INVITED: 'Invited', EXPIRED: 'Expired', INACTIVE: 'Inactive' }

/** The status chip's label for a user's account state. */
export const userChipStatus = (user: Pick<UserListItem, 'status'>) => CHIP[user.status]

/** The name a user goes by: their full name, or their email address while they have not given a name. */
export const userDisplayName = (user: Pick<UserListItem, 'fullName' | 'email'>) => user.fullName ?? user.email

/** A membership's roles as one line of labels, in the order the user holds them. */
export const rolesText = (roles: readonly UserRole[], t: (key: string) => string) => roles.map((role) => t(`usersList.roles.${role}`)).join(', ')

/**
 * A user's activity, newest first, from the two dated events the users listing carries: the invitation and the last
 * sign-in. Dated and dotted as the request feed is; both are ordinary progress, so both take its `created` dot. A
 * pending password reset carries no date, so it is no event here.
 */
export function userActivity(user: UserListItem, t: (key: string) => string, locale: string): ActivityCardItem[] {
  const events = [
    { at: user.lastSignInAt, label: t('usersList.columns.lastSignIn') },
    { at: user.invitedAt, label: t('usersList.status.INVITED') },
  ].filter((event): event is { at: string; label: string } => event.at !== null)
  return events
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((event) => ({ label: event.label, date: formatDate(event.at, locale), dot: ACTIVITY_KIND.created!.dot }))
}
