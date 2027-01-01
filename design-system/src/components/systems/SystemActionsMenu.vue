<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import type { SystemListItem } from '@/data'

/**
 * A system row's ⋮ menu in the admin portal: suspend or lift the suspension, open its details and activity, and, on a
 * participant's page, find it in the systems list. The systems list and a participant's page share it.
 *
 * @apiNote while the participant is suspended, lifting a system's suspension is off: the system would still be
 * blocked by its participant.
 */
const props = withDefaults(defineProps<{
  system: SystemListItem
  participantSuspended?: boolean
  /** Adds "Show in systems list": only useful away from that list. */
  showInList?: boolean
}>(), { participantSuspended: false, showInList: false })

const emit = defineEmits<{
  suspend: [system: SystemListItem]
  lift: [system: SystemListItem]
  open: [system: SystemListItem]
}>()

const { t } = useI18n()
</script>

<template>
  <MoreActionsMenu
    variant="user-row"
    :label="t('participantDetail.systems.menu.trigger', { name: system.name })"
    trigger-testid="system-menu-trigger"
    menu-testid="system-menu"
  >
    <MoreActionsItem
      v-if="system.status === 'ACTIVE'"
      data-testid="system-menu-suspend"
      tone="destructive"
      @select="emit('suspend', system)"
    >
      {{ t('participantDetail.systems.menu.suspend') }}
    </MoreActionsItem>
    <MoreActionsItem
      v-else-if="system.status === 'SUSPENDED'"
      data-testid="system-menu-lift"
      tone="accent"
      :disabled="props.participantSuspended"
      :hint="props.participantSuspended ? t('participantDetail.systems.menu.liftLocked') : undefined"
      @select="emit('lift', system)"
    >
      {{ t('participantDetail.systems.menu.lift') }}
    </MoreActionsItem>
    <MoreActionsItem data-testid="system-menu-activity" @select="emit('open', system)">
      {{ t('participantDetail.systems.menu.activity') }}
    </MoreActionsItem>
    <MoreActionsItem
      v-if="showInList"
      data-testid="system-menu-open"
      :to="{ name: 'admin-systems', query: { participant: system.participantId, search: system.name ?? undefined } }"
    >
      {{ t('participantDetail.systems.menu.open') }}
    </MoreActionsItem>
  </MoreActionsMenu>
</template>
