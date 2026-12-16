<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import type { System } from '@/data'

/** What a participant can do to one of its systems straight from the list. */
export type MySystemAction = 'suspend' | 'unsuspend' | 'archive'

/**
 * The ⋮ menu at the end of a row on the participant's Systems page: suspend a system or lift its suspension, archive
 * it. The same actions as the system's own page, so the participant acts from the list; the row itself opens the page.
 *
 * @apiNote while the participant is suspended every action is off; a suspension the association imposed can only be
 * lifted by the association. An archived system has no menu.
 */
const props = defineProps<{ system: System; participantSuspended: boolean }>()
const emit = defineEmits<{ action: [action: MySystemAction] }>()

const { t } = useI18n()

const lockedHint = computed(() => {
  if (props.participantSuspended) return t('participant.systemDetail.participantSuspendedTooltip')
  if (props.system.suspended && props.system.suspendedByAssociation) return t('participant.systemDetail.suspend.associationSuspendedTooltip')
  return undefined
})
</script>

<template>
  <MoreActionsMenu
    v-if="!system.archived"
    variant="user-row"
    :label="t('participantDetail.systems.menu.trigger', { name: system.name })"
    trigger-testid="my-system-menu-trigger"
    menu-testid="my-system-menu"
  >
    <MoreActionsItem
      v-if="!system.suspended"
      data-testid="my-system-menu-suspend"
      :tone="lockedHint ? 'neutral' : 'destructive'"
      :disabled="!!lockedHint"
      :hint="lockedHint"
      @select="emit('action', 'suspend')"
    >
      {{ t('participant.systemDetail.suspend.suspendButton') }}
    </MoreActionsItem>
    <MoreActionsItem
      v-else
      data-testid="my-system-menu-unsuspend"
      :tone="lockedHint ? 'neutral' : 'accent'"
      :disabled="!!lockedHint"
      :hint="lockedHint"
      @select="emit('action', 'unsuspend')"
    >
      {{ t('participant.systemDetail.suspend.unsuspendButton') }}
    </MoreActionsItem>
    <MoreActionsItem
      data-testid="my-system-menu-archive"
      :disabled="participantSuspended"
      :hint="participantSuspended ? t('participant.systemDetail.participantSuspendedTooltip') : undefined"
      @select="emit('action', 'archive')"
    >
      {{ t('participant.systemDetail.archive.button') }}
    </MoreActionsItem>
  </MoreActionsMenu>
</template>
