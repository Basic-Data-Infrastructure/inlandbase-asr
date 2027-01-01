<script setup lang="ts" generic="Row extends UsersTableRow">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import RequestMarkers from '../RequestMarkers.vue'
import StatusChip from '../StatusChip.vue'
import SortHeader from '../filters/SortHeader.vue'
import DataTable from '../table/DataTable.vue'
import DataTableActions from '../table/DataTableActions.vue'
import DataTableHeader from '../table/DataTableHeader.vue'
import DataTableMessage from '../table/DataTableMessage.vue'
import DataTableRow from '../table/DataTableRow.vue'
import DataTableRowHeading from '../table/DataTableRowHeading.vue'
import DataTableRowLink from '../table/DataTableRowLink.vue'
import { sortRows, useListSort, type SortState } from '../../lib/listSort'
import type { ColumnKey, UsersTableColumn, UsersTableRow } from './usersTable'

const props = defineProps<{
  rows: readonly Row[]
  columns: readonly UsersTableColumn<Row>[]
  layout: 'organization' | 'member' | 'participant-detail'
  openable?: boolean
  loading?: boolean
  initialSort?: SortState<ColumnKey>
}>()
const emit = defineEmits<{ open: [row: Row] }>()
defineSlots<{
  actions?: (props: { row: Row }) => unknown
  empty?: () => unknown
  footer?: () => unknown
}>()

const { t } = useI18n()
const { sortState, toggleSort, ariaSort } = useListSort(props.initialSort)
const sortedRows = computed(() => {
  const column = props.columns.find(({ key }) => key === sortState.value?.key)
  return sortRows(props.rows, sortState.value, (row) => column?.sortValue?.(row) ?? null)
})

/**
 * Where each layout's columns come from, and below which width its rows stack. Written out in full: Tailwind only
 * builds the classes it can read. `member` is `organization` without signals and menu.
 */
const usersPage = {
  stack: '3xl',
  columnOnly: '@3xl/list:flex',
  name: '@3xl/list:truncate',
  email: '@max-3xl/list:mt-1 @max-3xl/list:wrap-anywhere @3xl/list:truncate',
} as const

const layouts = {
  organization: { ...usersPage, grid: '@3xl/list:grid-cols-(--org-user-cols)' },
  member: { ...usersPage, grid: '@3xl/list:grid-cols-(--org-user-cols-member)' },
  'participant-detail': {
    grid: '@lg/list:grid-cols-(--participant-people-cols)',
    stack: 'lg',
    columnOnly: '@lg/list:flex',
    name: '@lg/list:truncate',
    email: '@max-lg/list:mt-1 wrap-anywhere',
  },
} as const

const tableLayout = computed(() => layouts[props.layout])
/** Someone without access, now or ever: their name is faded. */
const isMuted = ({ status }: Row) => status === 'Inactive' || status === 'Revoked' || status === 'NoAccess'
const showStatus = computed(() => props.columns.some(({ key }) => key === 'status'))
const showSignals = computed(() => props.columns.some(({ key }) => key === 'signals'))
</script>

<template>
  <DataTable data-testid="users-table" :grid="tableLayout.grid" :stack="tableLayout.stack">
    <DataTableHeader>
      <template v-for="column in columns" :key="column.key">
        <SortHeader
          v-if="column.sortValue"
          :data-testid="`column-header-${column.key}`"
          :label="column.label"
          :sort="ariaSort(column.key)"
          @toggle="toggleSort(column.key)"
        />
        <div v-else role="columnheader" :data-testid="`column-header-${column.key}`">{{ column.label }}</div>
      </template>
      <span v-if="$slots.actions" role="columnheader" class="sr-only">{{ t('usersList.columns.actions') }}</span>
    </DataTableHeader>

    <DataTableMessage v-if="loading" kind="loading" data-testid="users-loading">{{ t('usersList.loading') }}</DataTableMessage>
    <DataTableMessage v-else-if="!sortedRows.length" kind="empty" data-testid="no-results">
      <slot name="empty">{{ t('usersList.noResults') }}</slot>
    </DataTableMessage>
    <template v-else>
      <DataTableRow
        v-for="row in sortedRows"
        :key="row.id"
        data-testid="user-row"
        :data-status="row.status?.toUpperCase()"
        :openable="openable"
      >
        <template v-for="column in columns" :key="column.key">
          <span v-if="column.key === 'user'" role="cell" class="flex w-full min-w-0 flex-col">
            <DataTableRowHeading>
              <!-- The name opens details from the keyboard and its hit area covers the row. -->
              <DataTableRowLink
                v-if="openable"
                data-testid="user-row-name"
                :muted="isMuted(row)"
                :class="tableLayout.name"
                :label="t('participant.users.details.open', { name: row.name })"
                wrap
                @open="emit('open', row)"
              >
                {{ row.name }}
              </DataTableRowLink>
              <span v-else data-testid="user-row-name" class="min-w-0 wrap-anywhere text-body font-semibold" :class="[tableLayout.name, isMuted(row) ? 'text-ink-secondary' : 'text-ink']">{{ row.name }}</span>
              <span v-if="row.isSelf" data-testid="user-row-you" class="shrink-0 text-note text-ink-muted">{{ t('participant.users.you') }}</span>
              <template v-if="(showStatus && row.status) || (showSignals && (row.deactivated || row.resetPending))" #stacked>
                <StatusChip v-if="showStatus && row.status" :status="row.status" />
                <RequestMarkers
                  v-if="showSignals && (row.deactivated || row.resetPending)"
                  class="relative z-10"
                  :overdue="false"
                  :deactivated="row.deactivated"
                  :reset-pending="row.resetPending"
                />
              </template>
            </DataTableRowHeading>
            <span
              v-if="row.email != null"
              data-testid="user-row-email"
              class="text-note text-ink-muted"
              :class="tableLayout.email"
              :title="row.email"
            >{{ row.email }}</span>
          </span>

          <span
            v-else-if="column.key === 'signals'"
            role="cell"
            class="relative z-10 hidden items-center justify-self-start"
            :class="tableLayout.columnOnly"
          >
            <RequestMarkers
              data-testid="user-row-signals"
              :overdue="false"
              :deactivated="row.deactivated"
              :reset-pending="row.resetPending"
            />
          </span>

          <span v-else-if="column.key === 'role'" role="cell" data-testid="user-row-roles" class="min-w-0 text-meta text-ink">{{ row.roles }}</span>

          <span v-else-if="column.key === 'status'" role="cell" data-testid="user-row-status" class="hidden items-center" :class="tableLayout.columnOnly">
            <StatusChip v-if="row.status" :status="row.status" />
            <span v-else class="text-meta text-ink-muted">—</span>
          </span>

          <span v-else-if="column.key === 'joined'" role="cell" data-testid="user-row-joined" class="truncate whitespace-nowrap text-meta text-ink-muted">
            {{ row.joined }}
          </span>

          <span v-else-if="column.key === 'lastSignIn'" role="cell" data-testid="user-row-last-sign-in" class="min-w-0 text-meta text-ink-muted">
            {{ row.lastSignIn ?? '—' }}
          </span>
        </template>

        <DataTableActions v-if="$slots.actions">
          <slot name="actions" :row="row" />
        </DataTableActions>
      </DataTableRow>
    </template>
    <slot name="footer" />
  </DataTable>
</template>
