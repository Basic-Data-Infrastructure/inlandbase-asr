<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import { passwordResetBlockedBy } from '@/components/users/participantUserDetails'
import type { ParticipantUser } from '@/data'

/** What a participant admin can do to one user of their organisation, by the user's account state. */
export type OrgUserAction = 'changeRole' | 'passwordReset' | 'deactivate' | 'resendInvitation' | 'revokeInvitation' | 'inviteAgain' | 'reactivate'

/**
 * The ⋮ menu at the end of a row on the participant Users page, for the participant admin only: the actions on that
 * user, each with a line on what it does. The admin portal's users menu, with the participant's own actions, so the
 * admin acts from the list without a user's detail page.
 *
 * An active user can get another role or be deactivated, an invited one gets the invitation again or loses it, an
 * expired one only gets it again (its link already stopped), a revoked one can be invited again, an inactive one can be
 * reactivated, unless the association deactivated them. Deactivation is disabled for the viewer and the last active
 * participant admin. A forced password reset shows for everyone, off with its reason where the user has no password to
 * reset here or the association deactivated them.
 * The viewer changes their own roles through the account menu. While the participant is suspended, every action is
 * locked with that reason: the self-service phase is read-only then.
 */
const props = defineProps<{ user: ParticipantUser; lastAdmin: boolean; isSelf?: boolean; suspended?: boolean }>()
const emit = defineEmits<{ action: [action: OrgUserAction] }>()

const { t } = useI18n()

const ACTIONS: Record<ParticipantUser['status'], OrgUserAction[]> = {
  ACTIVE: ['changeRole', 'passwordReset', 'deactivate'],
  INVITED: ['resendInvitation', 'passwordReset', 'revokeInvitation'],
  EXPIRED: ['resendInvitation', 'passwordReset'],
  REVOKED: ['inviteAgain', 'passwordReset'],
  INACTIVE: ['reactivate', 'passwordReset'],
}

const TONE: Partial<Record<OrgUserAction, 'destructive' | 'accent'>> = {
  deactivate: 'destructive',
  revokeInvitation: 'destructive',
  reactivate: 'accent',
}

const actions = computed(() => ACTIONS[props.user.status])
/** Why a password reset is off for this user, in the admin portal's words, or null when it is on. */
const resetBlockedBy = computed(() => passwordResetBlockedBy(props.user, props.isSelf))
const blockedFor = (action: OrgUserAction) =>
  (action === 'reactivate' && !!props.user.deactivatedByAssociation) ||
  (action === 'passwordReset' && resetBlockedBy.value !== null) ||
  (action === 'changeRole' && props.isSelf) || (action === 'deactivate' && (props.lastAdmin || props.isSelf))
const blocked = (action: OrgUserAction) => props.suspended || blockedFor(action)
const hintFor = (action: OrgUserAction) => {
  if (props.suspended) return t('participant.users.actions.suspended')
  if (props.user.deactivatedByAssociation && blockedFor(action)) return t('participant.users.actions.byAssociation')
  if (action === 'passwordReset') return t(`usersList.actions.${resetBlockedBy.value ?? 'passwordResetHint'}`)
  return t(`participant.users.actions.${blockedFor(action) ? (props.isSelf ? 'self' : 'lastAdmin') : `${action}Hint`}`)
}
</script>

<template>
  <MoreActionsMenu
    variant="user-row"
    :label="t('usersList.actions.trigger', { name: props.user.fullName })"
    trigger-testid="user-menu-trigger"
    menu-testid="user-menu"
  >
    <MoreActionsItem
      v-for="action in actions"
      :key="action"
      :data-testid="`user-menu-${action}`"
      :tone="blocked(action) ? 'neutral' : TONE[action]"
      :disabled="blocked(action)"
      :hint="hintFor(action)"
      @select="emit('action', action)"
    >
      {{ t(action === 'passwordReset' ? 'usersList.actions.passwordReset' : `participant.users.actions.${action}`) }}
    </MoreActionsItem>
  </MoreActionsMenu>
</template>
