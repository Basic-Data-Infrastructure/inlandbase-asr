<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import type { ParticipantUser } from '@/data'

/** What a participant admin can do to one user of their organisation, by the user's account state. */
export type OrgUserAction = 'changeRole' | 'deactivate' | 'resendInvitation' | 'revokeInvitation' | 'reactivate'

/**
 * The ⋮ menu at the end of a row on the participant Users page, for the participant admin only: the actions on that
 * user, each with a line on what it does. The admin portal's users menu, with the participant's own actions, so the
 * admin acts from the list without a user's detail page.
 *
 * An active user can get another role or be deactivated, an invited one gets the invitation again or loses it, an
 * inactive one can be reactivated. Deactivation is disabled for the viewer and the last active participant admin.
 * The viewer changes their own roles through the account menu.
 */
const props = defineProps<{ user: ParticipantUser; lastAdmin: boolean; isSelf?: boolean }>()
const emit = defineEmits<{ action: [action: OrgUserAction] }>()

const { t } = useI18n()

const ACTIONS: Record<ParticipantUser['status'], OrgUserAction[]> = {
  ACTIVE: ['changeRole', 'deactivate'],
  INVITED: ['resendInvitation', 'revokeInvitation'],
  INACTIVE: ['reactivate'],
}

const TONE: Partial<Record<OrgUserAction, 'destructive' | 'accent'>> = {
  deactivate: 'destructive',
  revokeInvitation: 'destructive',
  reactivate: 'accent',
}

const actions = computed(() => ACTIONS[props.user.status])
const blocked = (action: OrgUserAction) =>
  (action === 'changeRole' && props.isSelf) || (action === 'deactivate' && (props.lastAdmin || props.isSelf))
const hintFor = (action: OrgUserAction) =>
  t(`participant.users.actions.${blocked(action) ? (props.isSelf ? 'self' : 'lastAdmin') : `${action}Hint`}`)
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
      {{ t(`participant.users.actions.${action}`) }}
    </MoreActionsItem>
  </MoreActionsMenu>
</template>
