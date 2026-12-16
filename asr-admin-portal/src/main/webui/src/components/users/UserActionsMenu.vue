<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import type { UserListItem } from '@/data'
import { actionBlockedBy, userDisplayName, USER_SUPPORT_ACTIONS, type UserAccessAction, type UserSupportAction } from '@/lib/userPresentation'

/**
 * The ⋮ menu at the end of a user's row: the support actions, each saying what it does or why it is off.
 *
 * @apiNote changing the email address has its place here, off until the admin is allowed to do it.
 */
const props = defineProps<{
  user: UserListItem
  /** Set on a participant's page: the menu adds the actions on the user's access to that participant. */
  participantId?: string
}>()
const emit = defineEmits<{ action: [action: UserSupportAction] }>()

const { t } = useI18n()

const ACTION_TEXT: Record<UserSupportAction, { label: string; hint: string }> = {
  passwordReset: { label: 'usersList.actions.passwordReset', hint: 'usersList.actions.passwordResetHint' },
  credentialsReset: { label: 'usersList.actions.credentialsReset', hint: 'usersList.actions.credentialsResetHint' },
  resendInvitation: { label: 'usersList.actions.resendInvitation', hint: 'usersList.actions.resendInvitationHint' },
  revokeAccess: { label: 'usersList.actions.revokeAccess', hint: 'usersList.actions.revokeAccessHint' },
}

/** An invited user can only get a new invitation; everyone can lose access to this participant. */
const accessActions = (): UserAccessAction[] =>
  props.user.status === 'INVITED' ? ['resendInvitation', 'revokeAccess'] : ['revokeAccess']

function hintFor(action: UserSupportAction): string {
  const blocked = actionBlockedBy(props.user, action)
  return t(blocked ? `usersList.actions.${blocked}` : ACTION_TEXT[action].hint)
}
</script>

<template>
  <MoreActionsMenu
    variant="user-row"
    :label="t('usersList.actions.trigger', { name: userDisplayName(props.user) })"
    trigger-testid="user-menu-trigger"
    menu-testid="user-menu"
  >
    <MoreActionsItem
      v-for="action in USER_SUPPORT_ACTIONS"
      :key="action"
      :data-testid="`user-menu-${action}`"
      :disabled="actionBlockedBy(props.user, action) !== null"
      :hint="hintFor(action)"
      @select="emit('action', action)"
    >
      {{ t(ACTION_TEXT[action].label) }}
    </MoreActionsItem>
    <MoreActionsItem data-testid="user-menu-change-email" disabled :hint="t('usersList.actions.notYet')">
      {{ t('usersList.actions.changeEmail') }}
    </MoreActionsItem>
    <template v-if="props.participantId">
      <MoreActionsItem
        v-for="action in accessActions()"
        :key="action"
        :data-testid="`user-menu-${action}`"
        :tone="action === 'revokeAccess' ? 'destructive' : 'neutral'"
        :hint="hintFor(action)"
        @select="emit('action', action)"
      >
        {{ t(ACTION_TEXT[action].label) }}
      </MoreActionsItem>
    </template>
  </MoreActionsMenu>
</template>
