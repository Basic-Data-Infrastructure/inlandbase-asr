<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import Alert from '@/components/Alert.vue'
import ParticipantSuspendedBanner from '@/components/ParticipantSuspendedBanner.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import EmptyState from '@/components/EmptyState.vue'
import ControlButton from '@/components/ControlButton.vue'
import FormField from '@/components/FormField.vue'
import FilterButton from '@/components/filters/FilterButton.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import SearchField from '@/components/filters/SearchField.vue'
import MySystemActionDialog from '@/components/systems/MySystemActionDialog.vue'
import MySystemActionsMenu, { type MySystemAction } from '@/components/systems/MySystemActionsMenu.vue'
import SystemIdentityCell from '@/components/systems/SystemIdentityCell.vue'
import StatusChip from '@/components/StatusChip.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableActions from '@/components/table/DataTableActions.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableMessage from '@/components/table/DataTableMessage.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import { isMockBuild } from '@/data/dataSource'
import { areMockSystemCreatesFailing } from '@/data/mock'
import { formatDate, formatDateTime } from '@/lib/format'
import { FIELD_CONTROL } from '@/lib/formField'
import { foldText } from '@/lib/searchText'
import {
  focusFirstProblem,
  requiredFieldProblems,
  type RequiredFieldSpec,
} from '@/lib/requiredFieldValidation'
import { onboardingDataSource } from '@/data'
import type { System } from '@/data'
import { useParticipantsStore } from '@/stores/participants'

const props = defineProps<{ participantId?: string }>()

const { t, locale } = useI18n()
const router = useRouter()
const participants = useParticipantsStore()

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error'
const status = ref<LoadStatus>('loading')
const systems = ref<System[]>([])

const isSuspended = computed(() => participants.isSuspended(props.participantId ?? participants.soleParticipantId))

/**
 * COMP-481: this screen only ever needed the systems list, never the rest of
 * the profile (legal entity, contacts, identifiers, T&C) — {@link
 * onboardingDataSource.listMySystems} reads exactly that through its own
 * dedicated endpoint instead of assembling the whole profile just to reach
 * `linkedSystems.m2mClients`. `undefined` means unknown/not-mine, same
 * 404/403-collapsing convention `getParticipantProfile` uses.
 */
async function load(participantId: string | undefined) {
  await participants.ensureLoaded()
  if (!participantId) {
    status.value = 'not-found'
    systems.value = []
    return
  }
  status.value = 'loading'
  try {
    const found = await onboardingDataSource.listMySystems(participantId)
    systems.value = found ?? []
    status.value = found ? 'ready' : 'not-found'
  } catch {
    status.value = 'error'
  }
}

watch(() => props.participantId, load, { immediate: true })

const search = ref('')
/** A suspend, lift or archive from a row's ⋮ menu, waiting for its reason. */
const systemAction = ref<{ system: System; kind: MySystemAction } | null>(null)

/** Reads the systems again after an action, without the loading state, so the table stays put. */
async function systemActionDone() {
  systemAction.value = null
  if (!props.participantId) return
  try {
    systems.value = (await onboardingDataSource.listMySystems(props.participantId)) ?? []
  } catch {
    status.value = 'error'
  }
}
const STATUSES = ['ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const
type StatusKey = (typeof STATUSES)[number]
const statusFilter = ref<Set<StatusKey>>(new Set())
const statusMenuOpen = ref(false)
const statusOrder = { Active: 0, Suspended: 1, Archived: 2 }
const systemStatus = (system: System) => system.archived ? 'Archived' : system.suspended ? 'Suspended' : 'Active'
const statusKey = (system: System) => systemStatus(system).toUpperCase() as StatusKey
const matchesSearch = (system: System) => {
  const query = foldText(search.value.trim())
  return !query || [system.name, system.clientId].some((value) => !!value && foldText(value).includes(query))
}
/** How many systems the search leaves with this status: the Status filter's count. */
const statusCount = (key: StatusKey) => systems.value.filter((system) => matchesSearch(system) && statusKey(system) === key).length
function toggleStatus(key: StatusKey, on: boolean) {
  const next = new Set(statusFilter.value)
  if (on) next.add(key)
  else next.delete(key)
  statusFilter.value = next
}
const dateOrDash = (iso: string | null | undefined) => (iso ? formatDate(iso, locale.value) : '—')
const visibleSystems = computed(() => {
  return systems.value
    .filter((system) => matchesSearch(system) && (statusFilter.value.size === 0 || statusFilter.value.has(statusKey(system))))
    .sort((a, b) => statusOrder[systemStatus(a)] - statusOrder[systemStatus(b)] ||
      (a.name ?? '').localeCompare(b.name ?? '', locale.value))
})

const showAddSystemModal = ref(false)
const newSystemName = ref('')
const newSystemNote = ref('')
const isCreatingSystem = ref(false)
const addSystemError = ref<string | null>(null)
const formEl = ref<HTMLFormElement | null>(null)

/** The system-name field: its test id, the input's element id and its marker's id derive from this. */
const ADD_SYSTEM_FIELD = 'add-system-name'

const fieldSpecs = computed<RequiredFieldSpec[]>(() => [
  {
    name: ADD_SYSTEM_FIELD,
    labelKey: 'participant.profile.addSystemModal.nameLabel',
    value: newSystemName.value,
  },
])

const localProblems = computed(() => requiredFieldProblems(fieldSpecs.value))

const pressFailed = ref(false)
const showNameError = computed(() => pressFailed.value && localProblems.value.length > 0)
watch(newSystemName, () => {
  pressFailed.value = false
})

const dialogTitleId = useId()
const nameErrorId = `${ADD_SYSTEM_FIELD}-error`

function openAddSystemModal() {
  newSystemName.value = ''
  newSystemNote.value = ''
  pressFailed.value = false
  addSystemError.value = null
  showAddSystemModal.value = true
}

function closeAddSystemModal() {
  showAddSystemModal.value = false
  newSystemName.value = ''
  newSystemNote.value = ''
  pressFailed.value = false
  addSystemError.value = null
}

async function addSystem() {
  if (isCreatingSystem.value || isSuspended.value) return
  if (localProblems.value.length > 0) {
    pressFailed.value = true
    await nextTick()
    focusFirstProblem(formEl.value ?? document, localProblems.value)
    return
  }
  const participantId = props.participantId
  if (!participantId) return
  isCreatingSystem.value = true
  addSystemError.value = null
  try {
    const note = newSystemNote.value.trim()
    const system = await onboardingDataSource.createMySystem(
      participantId,
      newSystemName.value.trim(),
      note === '' ? undefined : note,
    )
    closeAddSystemModal()
    router.push({ name: 'system-detail', params: { systemId: system.id } })
  } catch {
    // The generic sentence only: a raw backend message is not copy a participant can act on.
    addSystemError.value = t('participant.profile.systemsPage.actionFailed')
  } finally {
    isCreatingSystem.value = false
  }
}

if (isMockBuild(import.meta.env)) {
  const route = useRoute()
  watch([status, () => route.query.addSystem], async ([loadStatus, scenario]) => {
    if (loadStatus !== 'ready' || isSuspended.value || !scenario) return
    openAddSystemModal()
    if (scenario === 'failed' && areMockSystemCreatesFailing()) {
      newSystemName.value = 'TMS Rotterdam'
      await addSystem()
    } else if (scenario === 'invalid') {
      await addSystem()
    }
  })
}
</script>

<template>
  <div data-testid="participant-systems" class="px-3 py-5 desktop:px-7 desktop:py-7 wide:px-10 wide:py-8">
    <ParticipantSuspendedBanner :participant-id="props.participantId ?? participants.soleParticipantId" />
    <div
      v-if="status === 'loading'"
      data-testid="participant-systems-loading"
      class="py-14 text-center text-body-sm text-ink-secondary"
    >
      {{ t('participant.profile.loading') }}
    </div>

    <ServiceUnavailable v-else-if="status === 'error'" @retry="load(props.participantId)" />

    <div
      v-else-if="status === 'not-found'"
      data-testid="participant-systems-not-found"
      class="rounded-card border border-line bg-white px-6 py-8"
    >
      <h1 class="text-modal-title font-semibold text-ink">{{ t('participant.profile.notFound.title') }}</h1>
      <p class="mt-2 max-w-[52ch] text-body-sm leading-relaxed text-ink-secondary">
        {{ t('participant.profile.notFound.body') }}
      </p>
    </div>

    <section v-else-if="status === 'ready'" data-testid="participant-panel-systems">
      <div class="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-detail-title font-bold tracking-title text-ink">{{ t('participant.profile.systemsPage.title') }}</h1>
          <p class="mt-1 text-body text-ink-secondary">{{ t('participant.profile.systemsPage.lead') }}</p>
        </div>
        <ControlButton
          v-if="!isSuspended"
          data-testid="add-system-button"
          class="w-full desktop:w-auto"
          variant="primary"
          size="md"
          @click="openAddSystemModal"
        >
          {{ t('participant.profile.addSystem') }}
        </ControlButton>
      </div>

      <div v-if="systems.length === 0" class="rounded-card border border-line bg-white">
        <EmptyState
          data-testid="participant-systems-empty"
          :heading="t('participant.profile.empty.systemsHeading')"
          :hint="t('participant.profile.empty.systems')"
        />
      </div>
      <template v-else>
        <div class="mb-4 flex items-center gap-2" data-testid="filter-bar">
          <SearchField
            v-model="search"
            class="min-w-0 flex-1 desktop:w-64 desktop:flex-none"
            :placeholder="t('participant.profile.systemsPage.search')"
            :label="t('systemsList.searchLabel')"
          />
          <FilterButton
            v-model:open="statusMenuOpen"
            :label="t('systemsList.filters.status')"
            :count="statusFilter.size"
            data-testid="filter-status"
          >
            <FilterOption
              v-for="key in STATUSES"
              :key="key"
              :checked="statusFilter.has(key)"
              :count="statusCount(key)"
              @change="toggleStatus(key, $event)"
            >
              {{ t(`systemsList.status.${key}`) }}
            </FilterOption>
          </FilterButton>
        </div>
        <DataTable
          data-testid="participant-systems-table"
          grid="grid-cols-(--my-system-cols-narrow) @max-lg/list:gap-2 @max-lg/list:px-4 @lg/list:grid-cols-(--my-system-cols)"
          :aria-label="t('participant.profile.systemsPage.title')"
        >
          <DataTableHeader>
            <span role="columnheader">{{ t('systemsList.columns.system') }}</span>
            <span role="columnheader">{{ t('systemsList.columns.status') }}</span>
            <span role="columnheader" class="@max-lg/list:hidden">{{ t('systemsList.columns.validFrom') }}</span>
            <span role="columnheader" class="@max-lg/list:hidden">{{ t('systemsList.columns.validUntil') }}</span>
            <span role="columnheader" class="sr-only">{{ t('usersList.columns.actions') }}</span>
          </DataTableHeader>
          <DataTableMessage v-if="visibleSystems.length === 0" kind="empty">
            {{ t('systemsList.noResults') }}
          </DataTableMessage>
          <DataTableRow
            v-for="system in visibleSystems"
            :key="system.id"
            openable
            data-testid="participant-system-row"
            :data-status="systemStatus(system).toUpperCase()"
          >
            <SystemIdentityCell
              :name="system.name"
              :client-id="system.clientId"
              :archived="system.archived"
              wrap-name
              always-show-copy
              :open-label="t('participantDetail.systems.openDetails', { name: system.name || system.id })"
              @open="router.push({ name: 'system-detail', params: { systemId: system.id } })"
            />
            <span role="cell" class="flex items-center">
              <StatusChip data-testid="participant-system-status" :status="systemStatus(system)" />
            </span>
            <span
              role="cell"
              data-testid="participant-system-valid-from"
              class="whitespace-nowrap text-meta text-ink-muted @max-lg/list:hidden"
              :title="formatDateTime(system.validFrom, locale)"
            >{{ dateOrDash(system.validFrom) }}</span>
            <span role="cell" data-testid="participant-system-valid-until" class="whitespace-nowrap text-meta text-ink-muted @max-lg/list:hidden">
              {{ dateOrDash(system.validUntil) }}
            </span>
            <DataTableActions class="@max-lg/list:[&_button[aria-haspopup=menu]]:size-(--control-h-lg)">
              <MySystemActionsMenu
                :system="system"
                :participant-suspended="isSuspended"
                @action="systemAction = { system, kind: $event }"
              />
            </DataTableActions>
          </DataTableRow>
        </DataTable>
      </template>
    </section>

    <MySystemActionDialog :action="systemAction" @cancel="systemAction = null" @done="systemActionDone" />

    <Dialog
      :visible="showAddSystemModal"
      modal dismissable-mask append-to="self"
      :draggable="false" :show-header="false"
      :aria-labelledby="dialogTitleId"
      data-testid="add-system-modal"
      class="w-full max-w-modal overflow-hidden rounded-modal bg-white shadow-modal"
      :pt="{
        mask: { class: 'px-4', 'data-testid': 'add-system-modal-mask' },
        content: { class: 'p-0' },
      }"
      @update:visible="(visible: boolean) => { if (!visible) closeAddSystemModal() }"
    >
      <div class="px-5 pt-6 desktop:px-8 desktop:pt-8">
        <h2 :id="dialogTitleId" class="text-modal-title font-semibold text-ink">{{ t('participant.profile.addSystemModal.title') }}</h2>
        <p class="mt-2 text-body-sm leading-relaxed text-ink-secondary">
          {{ t('participant.profile.addSystemModal.body') }}
        </p>
      </div>

      <form ref="formEl" @submit.prevent="addSystem">
        <div data-testid="add-system-form-body" class="flex flex-col gap-4 px-5 pb-6 pt-5 desktop:px-8 desktop:pb-8 desktop:pt-6">
          <FormField
            :label="t('participant.profile.addSystemModal.nameLabel')"
            :error="showNameError ? t('common.errors.fieldRequired') : undefined"
            :error-id="nameErrorId"
            error-testid="add-system-name-error"
          >
            <input
              v-model="newSystemName"
              type="text"
              aria-required="true"
              :aria-invalid="showNameError || undefined"
              :aria-describedby="showNameError ? nameErrorId : undefined"
              :class="FIELD_CONTROL"
              :placeholder="t('participant.profile.addSystemModal.namePlaceholder')"
              data-testid="field-add-system-name"
              autofocus
            />
          </FormField>

          <FormField :label="t('participant.profile.addSystemModal.noteLabel')" optional>
            <input
              v-model="newSystemNote"
              type="text"
              :class="FIELD_CONTROL"
              :placeholder="t('participant.profile.addSystemModal.notePlaceholder')"
              data-testid="add-system-note-input"
            />
          </FormField>

          <Alert v-if="addSystemError" :message="addSystemError" test-id="add-system-error" />
        </div>

        <div class="flex flex-wrap gap-2.5 border-t border-line bg-canvas px-5 py-4 desktop:px-8">
          <ControlButton size="md" data-testid="add-system-cancel" @click="closeAddSystemModal">
            {{ t('participant.profile.addSystemModal.cancel') }}
          </ControlButton>
          <ControlButton
            type="submit"
            size="md"
            variant="primary"
            :disabled="isCreatingSystem"
            data-testid="add-system-submit"
          >
            {{ isCreatingSystem ? t('participant.profile.addSystemModal.submitting') : t('participant.profile.addSystemModal.submit') }}
          </ControlButton>
        </div>
      </form>
    </Dialog>
  </div>
</template>
