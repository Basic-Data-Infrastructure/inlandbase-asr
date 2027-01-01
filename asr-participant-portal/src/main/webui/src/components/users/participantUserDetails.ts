import type { ActivityCardItem } from '@/components/ActivityCard.vue'
import type { DetailsCardRow } from '@/components/DetailsCard.vue'
import type { ParticipantUser } from '@/data'
import { formatDate } from '@/lib/format'

const CHIP = { ACTIVE: 'Active', INVITED: 'Invited', EXPIRED: 'Expired', REVOKED: 'Revoked', INACTIVE: 'Inactive' } as const

export const participantUserChip = (user: ParticipantUser) => CHIP[user.status]

export const participantUserRoles = (user: ParticipantUser, t: (key: string) => string) =>
  user.roles.map((role) => t(`usersList.roles.${role}`)).join(', ')

/**
 * Why a participant admin cannot force a password reset for this user, as a `usersList.actions` text (`byAssociation`: the
 * participant's own text), or null when they can. A user their own admin deactivated can still sign in elsewhere, so can be reset; one the association
 * deactivated cannot.
 */
export function passwordResetBlockedBy(user: ParticipantUser, isSelf: boolean) {
  if (user.status === 'INACTIVE' && user.deactivatedByAssociation) return 'byAssociation'
  if (user.status !== 'ACTIVE' && user.status !== 'INACTIVE') return 'notForInvited'
  if (isSelf) return 'ownAccount'
  return user.externalLogin ? 'externalLogin' : null
}

/** Whether a forced password reset still waits for the user to set a new password. */
export const passwordResetOpen = (user: ParticipantUser) => (user.status === 'ACTIVE' || user.status === 'INACTIVE') && !!user.passwordResetAt

/**
 * The fixed moments of a user's access, newest first: how they came in (invited, or set up during onboarding), when
 * they accepted or the invitation ran out or was revoked, only the LAST deactivation or reactivation, and a forced
 * password reset while it is open, without who forced it. Not a change history: participants get none, only the
 * association admin keeps an audit log (refinement Q11), so role changes and earlier deactivations never show.
 */
export function participantUserActivity(user: ParticipantUser, t: (key: string) => string, locale: string): ActivityCardItem[] {
  const moments: { at: string; item: ActivityCardItem }[] = []
  const add = (event: string, at: string, item: Pick<ActivityCardItem, 'actor' | 'reason' | 'dot'>) =>
    moments.push({ at, item: { label: t(`participant.users.details.events.${event}`), date: formatDate(at, locale), ...item } })

  if (user.invitedAt) {
    add('INVITED', user.invitedAt, { actor: user.invitedBy, dot: 'bg-accent' })
    if (user.joinedAt) add('ACCEPTED', user.joinedAt, { dot: 'bg-status-approved' })
  } else if (user.joinedAt) {
    add('ONBOARDED', user.joinedAt, { dot: 'bg-status-approved' })
  }
  if (user.status === 'EXPIRED' && user.invitationExpiresAt) {
    add('EXPIRED', user.invitationExpiresAt, { dot: 'bg-status-review' })
  } else if (user.status === 'REVOKED' && user.revokedAt) {
    add('REVOKED', user.revokedAt, { actor: user.revokedBy, dot: 'bg-status-review' })
  } else if (user.status === 'INACTIVE' && user.deactivatedAt) {
    add('DEACTIVATED', user.deactivatedAt, { reason: user.deactivationReason ?? undefined, actor: user.deactivatedByAssociation ? t('systemsList.owner.association') : user.deactivatedBy, dot: 'bg-status-review' })
  } else if (user.status === 'ACTIVE' && user.reactivatedAt) {
    add('REACTIVATED', user.reactivatedAt, { reason: user.reactivationReason ?? undefined, actor: user.reactivatedBy, dot: 'bg-status-approved' })
  }
  if (passwordResetOpen(user) && user.passwordResetAt) add('PASSWORD_RESET', user.passwordResetAt, { dot: 'bg-status-review' })
  // Reversed first, so moments with the same time also show the later one on top.
  return moments.reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(({ item }) => item)
}

export function participantUserDetails(user: ParticipantUser, isSelf: boolean, t: (key: string) => string, locale: string) {
  const roles = participantUserRoles(user, t)
  const rows: DetailsCardRow[] = [
    { label: t('participant.users.details.name'), value: user.fullName, desktopOnly: !isSelf },
    { label: t('participant.users.details.email'), value: user.email, breakAll: true },
    { label: t('participant.users.details.role'), value: roles },
    { label: t('participant.users.details.status'), value: t(`usersList.status.${user.status}`), desktopOnly: true },
  ]

  return {
    title: isSelf ? t('participant.users.you') : user.fullName,
    subtitle: `${user.email} · ${roles}`,
    subtitleDesktopOnly: true,
    status: participantUserChip(user),
    rows,
    activity: {
      title: t('participant.users.details.history'),
      items: participantUserActivity(user, t, locale),
      emptyLabel: t('participant.users.details.noActivity'),
    },
  }
}
