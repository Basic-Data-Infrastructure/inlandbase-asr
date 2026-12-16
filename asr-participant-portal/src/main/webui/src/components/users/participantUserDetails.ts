import type { DetailsCardRow } from '@/components/DetailsCard.vue'
import type { ParticipantUser } from '@/data'
import { formatDate } from '@/lib/format'

const CHIP = { ACTIVE: 'Active', INVITED: 'Invited', INACTIVE: 'Inactive' } as const

export const participantUserChip = (user: ParticipantUser) => CHIP[user.status]

export const participantUserRoles = (user: ParticipantUser, t: (key: string) => string) =>
  user.roles.map((role) => t(`usersList.roles.${role}`)).join(', ')

export function participantUserDetails(user: ParticipantUser, isSelf: boolean, t: (key: string) => string, locale: string) {
  const day = (iso: string) => formatDate(iso, locale)
  const roles = participantUserRoles(user, t)
  const rows: DetailsCardRow[] = [
    { label: t('participant.users.details.name'), value: user.fullName, desktopOnly: !isSelf },
    { label: t('participant.users.details.email'), value: user.email, breakAll: true },
    { label: t('participant.users.details.role'), value: roles },
    { label: t('participant.users.details.status'), value: t(`usersList.status.${user.status}`), desktopOnly: true },
  ]
  if (user.invitedBy) rows.push({ label: t('participant.users.details.invitedBy'), value: user.invitedBy })
  if (user.invitedAt) rows.push({ label: t('participant.users.details.invitedOn'), value: day(user.invitedAt) })
  if (user.joinedAt && user.invitedAt) rows.push({ label: t('participant.users.details.acceptedOn'), value: day(user.joinedAt) })
  if (user.deactivatedAt) rows.push({ label: t('participant.users.details.deactivatedOn'), value: day(user.deactivatedAt) })

  return {
    title: isSelf ? t('participant.users.you') : user.fullName,
    subtitle: `${user.email} · ${roles}`,
    subtitleDesktopOnly: true,
    status: participantUserChip(user),
    rows,
  }
}
