<script setup lang="ts">
import { shortId } from '@/lib/format'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import StatusChip from '@/components/StatusChip.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableActions from '@/components/table/DataTableActions.vue'
import DataTableGroupRow from '@/components/table/DataTableGroupRow.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import SystemActionsMenu from '@/components/systems/SystemActionsMenu.vue'
import SystemMark from '@/components/systems/SystemMark.vue'
import type { SystemListItem } from '@/data'
import { formatDate, formatDateTime } from '@/lib/format'
import { systemStatus, systemTypeLabel } from '@/lib/systemPresentation'
import { useActivityTime } from '@/lib/useActivityTime'

/**
 * A participant's systems on its detail page: the active and suspended ones first, then the archived ones under an
 * "Inactive" line, greyed. Each row has the systems list's name, type and status, when it last did something, and a ⋮
 * menu: suspend or lift the suspension, its activity, and the system in the systems list.
 *
 * @apiNote while the participant is suspended, lifting a system's suspension is off: the system would still be
 * blocked by its participant.
 */
const props = defineProps<{
  systems: readonly SystemListItem[]
  participantSuspended: boolean
  /** A terminated participant's systems: shown, without their actions menu. */
  readonly?: boolean
}>()

const emit = defineEmits<{
  suspend: [system: SystemListItem]
  lift: [system: SystemListItem]
  open: [system: SystemListItem]
}>()

const { t, locale } = useI18n()
const activityTime = useActivityTime()

const current = computed(() => props.systems.filter((system) => system.status !== 'ARCHIVED'))
const inactive = computed(() => props.systems.filter((system) => system.status === 'ARCHIVED'))

const KIND_MARK = { CLIENT: 'client', GENERAL: 'general' } as const
</script>

<template>
  <DataTable grid="grid-cols-(--participant-system-cols)" data-testid="participant-systems-table">
    <DataTableHeader>
      <span role="columnheader">{{ t('participantDetail.systems.columns.system') }}</span>
      <span role="columnheader">{{ t('participantDetail.systems.columns.type') }}</span>
      <span role="columnheader">{{ t('participantDetail.systems.columns.status') }}</span>
      <span role="columnheader">{{ t('participantDetail.systems.columns.validFrom') }}</span>
      <span role="columnheader">{{ t('participantDetail.systems.columns.activity') }}</span>
      <span role="columnheader" class="sr-only">{{ t('participantDetail.systems.columns.actions') }}</span>
    </DataTableHeader>

    <template v-for="group in [current, inactive]" :key="group === current ? 'current' : 'inactive'">
      <DataTableGroupRow v-if="group === inactive && inactive.length > 0" data-testid="participant-systems-inactive">
        {{ t('participantDetail.systems.inactive') }}
      </DataTableGroupRow>
      <DataTableRow v-for="system in group" :key="system.id" data-testid="participant-system-row" :data-status="system.status" openable>
        <span role="cell" class="flex min-w-0 flex-col">
          <DataTableRowLink
            data-testid="participant-system-name"
            :muted="system.status === 'ARCHIVED'"
            :title="system.name ?? undefined"
            :label="t('participantDetail.systems.openDetails', { name: system.name || system.id })"
            @open="emit('open', system)"
            >{{ system.name || system.id }}</DataTableRowLink
          >
          <span v-if="system.clientId" class="truncate font-mono text-note text-ink-muted" :title="system.clientId">{{
            shortId(system.clientId)
          }}</span>
        </span>
        <span role="cell" class="flex min-w-0 text-meta text-ink-secondary">
          <SystemMark v-if="system.kind" :mark="KIND_MARK[system.kind]">{{ systemTypeLabel(system, t) }}</SystemMark>
          <span v-else class="truncate">{{ systemTypeLabel(system, t) }}</span>
        </span>
        <span role="cell" class="whitespace-nowrap"><StatusChip :status="systemStatus(system)" /></span>
        <span role="cell" class="relative z-10 justify-self-start whitespace-nowrap text-meta text-ink-muted" :title="formatDateTime(system.validFrom, locale)">{{
          formatDate(system.validFrom, locale)
        }}</span>
        <span role="cell" class="whitespace-nowrap text-meta text-ink-muted">
          <span v-if="system.lastActivityAt" class="relative z-10" :title="formatDateTime(system.lastActivityAt, locale)">{{
            activityTime(system.lastActivityAt)
          }}</span>
          <template v-else>—</template>
        </span>
        <DataTableActions>
          <SystemActionsMenu
            v-if="!props.readonly"
            :system="system"
            :participant-suspended="props.participantSuspended"
            show-in-list
            @suspend="emit('suspend', $event)"
            @lift="emit('lift', $event)"
            @open="emit('open', $event)"
          />
        </DataTableActions>
      </DataTableRow>
    </template>
  </DataTable>
</template>
