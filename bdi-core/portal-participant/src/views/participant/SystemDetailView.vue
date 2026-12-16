<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { ApiError, onboardingDataSource } from '@/data'
import type { SystemDetails, SystemAuditEntry } from '@/data'
import ActivityCard, { type ActivityCardItem } from '@/components/ActivityCard.vue'
import Alert from '@/components/Alert.vue'
import CopyNotification from '@/components/CopyNotification.vue'
import CredentialRow from '@/components/CredentialRow.vue'
import ParticipantSuspendedBanner from '@/components/ParticipantSuspendedBanner.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import StatusChip from '@/components/StatusChip.vue'
import { formatDate, formatTime } from '@/lib/format'
import { auditReason, systemAuditActionLabel, systemAuditDot } from '@/lib/systemAuditPresentation'
import { useAuthStore } from '@/stores/auth'
import { useParticipantsStore } from '@/stores/participants'

const props = defineProps<{ systemId: string }>()
const { t, locale } = useI18n()
const router = useRouter()
const authStore = useAuthStore()
const participants = useParticipantsStore()

const system = ref<SystemDetails | undefined>()
const auditTrail = ref<SystemAuditEntry[]>([])

/**
 * The audit trail as `ActivityCard` rows. Who acted is named to an association admin only: a participant sees
 * "by admin" when one acted, and no one otherwise.
 */
const activityItems = computed<ActivityCardItem[]>(() =>
  auditTrail.value.map((record) => ({
    label: systemAuditActionLabel(record, t),
    reason: auditReason(record),
    date: record.createdAt
      ? `${formatDate(record.createdAt, locale.value)} · ${formatTime(record.createdAt, locale.value)}`
      : '—',
    actor: record.performedByAdmin ? t('participant.systemDetail.audit.byAdmin') : null,
    dot: systemAuditDot(record),
  })),
)
const loading = ref(true)
const notFound = ref(false)
const unavailable = ref(false)
const saving = ref(false)
const archiving = ref(false)
const suspending = ref(false)

// The owning participant of the routed system, never the caller's sole participant:
// a caller holding two participants must be gated by the one that owns this system.
const isParticipantSuspended = computed(() => participants.isSuspended(system.value?.participantId))

/** A suspension the association imposed directly; only an association admin can lift it. */
const isSuspendedByAssociation = computed(() => system.value?.suspendedByAssociation === true)
/** The server returns no client secret for a live system while its participant is suspended (TDR-CORE-0063); a missing secret is the withheld state. */
const isSecretWithheld = computed(() => system.value?.archived !== true && system.value?.clientSecret == null)

/** Why the suspend/unsuspend action is locked, or undefined while it is not. */
const suspensionActionTooltip = computed(() => {
  if (isParticipantSuspended.value) return t('participant.systemDetail.participantSuspendedTooltip')
  if (isSuspendedByAssociation.value) return t('participant.systemDetail.suspend.associationSuspendedTooltip')
  return undefined
})

const editName = ref('')
const editNote = ref('')
const isEditing = ref(false)

/**
 * COMP-981 (2026-08-31 design drop): native `confirm()`/`alert()` are gone
 * from this screen. `actionError` is one shared banner (rendered via the
 * presentational {@link Alert}) for every action's failure path — update,
 * suspend, unsuspend, archive — rather than four separate flags, since only
 * one action is ever in flight and the design shows one banner at a time.
 */
const actionError = ref<string | null>(null)

const showSuspendModal = ref(false)
/** Which way the reason modal toggles suspension: both directions are reasoned decisions on the audit record. */
const suspendModalMode = ref<'suspend' | 'unsuspend'>('suspend')
const suspendReason = ref('')
/** The reason modal's copy keys, one set per direction. */
const SUSPEND_MODAL_KEYS = {
  suspend: {
    title: 'participant.systemDetail.suspend.modalTitle',
    lead: 'participant.systemDetail.suspend.activeLead',
    reasonLabel: 'participant.systemDetail.suspend.reasonLabel',
    reasonPlaceholder: 'participant.systemDetail.suspend.reasonPlaceholder',
    confirm: 'participant.systemDetail.suspend.confirmButton',
    confirming: 'participant.systemDetail.suspend.confirming',
    reasonRequired: 'participant.systemDetail.suspend.reasonRequired',
  },
  unsuspend: {
    title: 'participant.systemDetail.suspend.unsuspendModalTitle',
    lead: 'participant.systemDetail.suspend.unsuspendLead',
    reasonLabel: 'participant.systemDetail.suspend.unsuspendReasonLabel',
    reasonPlaceholder: 'participant.systemDetail.suspend.unsuspendReasonPlaceholder',
    confirm: 'participant.systemDetail.suspend.unsuspendButton',
    confirming: 'participant.systemDetail.suspend.unsuspendConfirming',
    reasonRequired: 'participant.systemDetail.suspend.unsuspendReasonRequired',
  },
} as const
/** The archive modal's copy keys, in the same shape as a reason-modal direction above. */
const ARCHIVE_MODAL_KEYS = {
  title: 'participant.systemDetail.archive.modalTitle',
  lead: 'participant.systemDetail.archive.lead',
  reasonLabel: 'participant.systemDetail.archive.reasonLabel',
  reasonPlaceholder: 'participant.systemDetail.archive.reasonPlaceholder',
  confirm: 'participant.systemDetail.archive.confirmButton',
  confirming: 'participant.systemDetail.archive.confirming',
  reasonRequired: 'participant.systemDetail.archive.reasonRequired',
} as const satisfies Record<keyof (typeof SUSPEND_MODAL_KEYS)['suspend'], string>
const suspendModalKeys = computed(() => SUSPEND_MODAL_KEYS[suspendModalMode.value])
/** Set by a confirm press that found the reason blank; openSuspendModal resets it, and the error clears once a reason is typed. */
const suspendSubmitted = ref(false)
const suspendReasonMissing = computed(() => suspendSubmitted.value && suspendReason.value.trim() === '')
const SUSPEND_REASON_ERROR_ID = 'suspend-system-reason-error'
const SUSPEND_REASON_HINT_ID = 'suspend-system-reason-hint'

const showArchiveModal = ref(false)
const archiveReason = ref('')
const archiveAcknowledged = ref(false)
/** Set by a confirm press that found the form incomplete; openArchiveModal resets it, and each error clears as its field is fixed. */
const archiveSubmitted = ref(false)
const archiveReasonMissing = computed(() => archiveSubmitted.value && archiveReason.value.trim() === '')
const archiveAckMissing = computed(() => archiveSubmitted.value && !archiveAcknowledged.value)
const ARCHIVE_REASON_ERROR_ID = 'archive-system-reason-error'
const ARCHIVE_REASON_HINT_ID = 'archive-system-reason-hint'
const ARCHIVE_ACK_ERROR_ID = 'archive-system-ack-error'

async function load() {
  await participants.ensureLoaded()
  loading.value = true
  notFound.value = false
  unavailable.value = false
  secretShown.value = false
  try {
    const [details, trail] = await Promise.all([
      onboardingDataSource.getMySystemDetails(props.systemId),
      onboardingDataSource.getSystemAuditTrail(props.systemId),
    ])
    if (details) {
      system.value = details
      auditTrail.value = trail
    } else {
      notFound.value = true
    }
  } catch (e) {
    console.error('Failed to load system details', e)
    unavailable.value = true
  } finally {
    loading.value = false
  }
}

onMounted(load)

/**
 * The system was archived after this view loaded (another tab, an admin). Archive is terminal, so a retry can
 * never succeed: the caller reloads to show the archived state instead of offering the action again.
 */
function isArchivedConflict(e: unknown): boolean {
  return e instanceof ApiError && e.code === 'system-archived'
}

/**
 * Seeds the name and note inputs from the persisted values on the way in, so no exit path
 * (Cancel, a blank or unchanged no-op save) has to remember to reset them on the way out.
 */
function startEditing() {
  editName.value = system.value?.name ?? ''
  editNote.value = system.value?.note ?? ''
  isEditing.value = true
}

async function saveName() {
  const name = editName.value.trim()
  if (!system.value || !name || isParticipantSuspended.value) {
    isEditing.value = false
    return
  }
  const note = editNote.value.trim()
  if (name === system.value.name && note === (system.value.note ?? '')) {
    isEditing.value = false
    return
  }
  saving.value = true
  actionError.value = null
  try {
    const updated = await onboardingDataSource.updateMySystem(
      props.systemId,
      name,
      note === '' ? undefined : note,
    )
    system.value = { ...system.value, name: updated.name, note: updated.note }
    isEditing.value = false
    // Refresh audit trail
    const trail = await onboardingDataSource.getSystemAuditTrail(props.systemId)
    auditTrail.value = trail
  } catch (e) {
    if (isArchivedConflict(e)) {
      isEditing.value = false
      await load()
      return
    }
    console.error('Failed to update system name', e)
    actionError.value = t('participant.systemDetail.errors.update')
  } finally {
    saving.value = false
  }
}

/** Opens the reason modal in place of the removed `confirm()`, for suspending or unsuspending. */
function openSuspendModal(mode: 'suspend' | 'unsuspend') {
  suspendModalMode.value = mode
  suspendReason.value = ''
  suspendSubmitted.value = false
  actionError.value = null
  showSuspendModal.value = true
}

async function confirmSuspend() {
  if (suspending.value || isParticipantSuspended.value) return
  suspendSubmitted.value = true
  if (suspendReason.value.trim() === '') return
  suspending.value = true
  const mode = suspendModalMode.value
  try {
    if (mode === 'suspend') {
      await onboardingDataSource.suspendMySystem(props.systemId, suspendReason.value.trim())
    } else {
      await onboardingDataSource.unsuspendMySystem(props.systemId, suspendReason.value.trim())
    }
    showSuspendModal.value = false
    await load()
  } catch (e) {
    if (isArchivedConflict(e)) {
      showSuspendModal.value = false
      await load()
      return
    }
    console.error(`Failed to ${mode} system`, e)
    actionError.value = t(`participant.systemDetail.errors.${mode}`)
  } finally {
    suspending.value = false
  }
}

/** Opens the reason+checkbox modal in place of the removed `confirm()`. */
function openArchiveModal() {
  archiveReason.value = ''
  archiveAcknowledged.value = false
  archiveSubmitted.value = false
  actionError.value = null
  showArchiveModal.value = true
}

async function confirmArchive() {
  if (archiving.value || isParticipantSuspended.value) return
  archiveSubmitted.value = true
  if (archiveReason.value.trim() === '' || !archiveAcknowledged.value) return
  archiving.value = true
  try {
    await onboardingDataSource.archiveMySystem(props.systemId, archiveReason.value.trim())
    showArchiveModal.value = false
    // COMP-983: 'my-requests' is the applicant space; a participant belongs
    // back on their own systems list after archiving one of their systems.
    router.push({ name: 'participant-systems' })
  } catch (e) {
    // Already archived (another tab, an admin, or a retry after an archive that did commit). This archive did not
    // happen and its reason was not recorded, so it is neither a failure nor a silent success: reload to show the
    // archived state, whose trail tells who archived it and why.
    if (isArchivedConflict(e)) {
      showArchiveModal.value = false
      await load()
      return
    }
    console.error('Failed to archive system', e)
    actionError.value = t('participant.systemDetail.errors.archive')
  } finally {
    archiving.value = false
  }
}

/**
 * COMP-982: masked by default, same as the credential row's own secretShown
 * toggle governs below — one control, so the curl example never shows the
 * live secret in the DOM (and hence in a `.text()` read) while the row above
 * it is still masked.
 */
const secretShown = ref(false)
const MASKED_SECRET = '••••••••••••••••'

function toggleSecret() {
  secretShown.value = !secretShown.value
}

const secretDisplay = computed(() => {
  if (isSecretWithheld.value) return t('participant.systemDetail.credentials.secretWithheld')
  return secretShown.value ? system.value?.clientSecret : MASKED_SECRET
})

/** Shown when /api/me carries no tokenEndpoint. */
const TOKEN_ENDPOINT_PLACEHOLDER = 'https://<AUTH_SERVER_URL>/realms/<REALM>/protocol/openid-connect/token'

const tokenEndpoint = computed(() => authStore.user?.tokenEndpoint || TOKEN_ENDPOINT_PLACEHOLDER)

/** Stands in for a secret withheld by suspension: masked dots would claim one is there, only hidden. */
const SECRET_PLACEHOLDER = '<CLIENT_SECRET>'

const curlExample = computed(() => {
  if (!system.value) return ''
  const secret = isSecretWithheld.value ? SECRET_PLACEHOLDER : secretShown.value ? system.value.clientSecret : MASKED_SECRET
  return `curl -X POST ${tokenEndpoint.value} \\
  -H "Content-Type: application/x-www-form-urlencoded" \\
  -d "grant_type=client_credentials" \\
  -d "client_id=${system.value.clientId}" \\
  -d "client_secret=${secret}" \\
  -d "scope=legal_identifiers"`
})

const copyMessage = ref('')
let copyTimer: ReturnType<typeof setTimeout> | undefined

onUnmounted(() => clearTimeout(copyTimer))

async function copyToClipboard(text: string | null | undefined, successKey: string) {
  if (!text) return
  clearTimeout(copyTimer)
  copyMessage.value = ''
  try {
    await navigator.clipboard.writeText(text)
    copyMessage.value = t(successKey)
  } catch {
    copyMessage.value = t('participant.systemDetail.credentials.copyFailed')
  }
  copyTimer = setTimeout(() => { copyMessage.value = '' }, 4500)
}

/** Collapsed by default (COMP-981) — the curl example is a "how do I", not part of the primary read. */
const curlExpanded = ref(false)

/** The state line under the name; an unknown date drops its part of the sentence rather than showing a dash. */
const subline = computed(() => {
  if (!system.value) return ''
  const state = system.value.archived ? 'archived' : system.value.suspended ? 'suspended' : 'active'
  const iso = state === 'archived' ? archivedAt.value : state === 'suspended' ? suspendedAt.value : system.value.createdAt
  return iso
    ? t(`participant.systemDetail.subline.${state}`, { date: formatDate(iso, locale.value) })
    : t(`participant.systemDetail.subline.${state}NoDate`)
})

const archivedAt = computed(() => {
  const record = auditTrail.value.find((r) => r.action === 'Deleted')
  return record?.createdAt
})

const suspendedAt = computed(() => {
  const record = auditTrail.value.find((r) => r.action === 'Suspended')
  return record?.createdAt
})
</script>

<template>
  <CopyNotification :message="copyMessage" @dismiss="copyMessage = ''" />
  <div data-testid="system-detail" class="@container/detail px-5 py-5 desktop:px-7 desktop:py-7 wide:px-10 wide:py-8">
    <ParticipantSuspendedBanner :participant-id="system?.participantId" />
    <div v-if="loading" class="py-14 text-center text-[13.5px] text-ink-secondary">
      {{ t('participant.systemDetail.loading') }}
    </div>

    <ServiceUnavailable v-else-if="unavailable" @retry="load" />

    <div v-else-if="notFound" class="rounded-[13px] border border-line bg-white px-6 py-8">
      <h1 class="text-modal-title font-semibold text-ink">{{ t('participant.systemDetail.notFound.title') }}</h1>
      <p class="mt-2 text-[13.5px] text-ink-secondary">{{ t('participant.systemDetail.notFound.body') }}</p>
      <RouterLink :to="{ name: 'participant-systems' }" class="mt-4 inline-block text-[13.5px] text-accent">
        ← {{ t('participant.systemDetail.back') }}
      </RouterLink>
    </div>

    <div v-else-if="system">
      <nav
        data-testid="system-breadcrumb"
        :aria-label="t('common.breadcrumb')"
        class="mb-4 flex items-center gap-2 text-[13px] text-ink-secondary"
      >
        <RouterLink :to="{ name: 'participant-systems' }" class="font-medium text-accent hover:underline">
          {{ t('participant.systemDetail.breadcrumb.systems') }}
        </RouterLink>
        <span aria-hidden="true">/</span>
        <span aria-current="page" class="min-w-0 truncate text-ink">{{ system.name }}</span>
      </nav>

      <div data-testid="system-head" class="mb-6 rounded-card border border-line bg-white px-6 py-5">
        <div data-testid="system-head-row" class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <h1 class="text-[24px] font-bold tracking-[-0.02em] text-ink">
              {{ system.name }}
            </h1>
            <p data-testid="system-subline" class="mt-1 text-[13.5px] text-ink-secondary">{{ subline }}</p>
          </div>
          <StatusChip data-testid="system-detail-status" :status="system.archived ? 'Archived' : system.suspended ? 'Suspended' : 'Active'" />
        </div>
      </div>

      <div
        v-if="system.archived"
        data-testid="system-archived-banner"
        class="mb-6 rounded-[10px] border border-line bg-canvas px-4 py-3 text-[13.5px] text-ink-secondary"
      >
        {{ t('participant.systemDetail.archivedBanner') }}
      </div>

      <Alert
        v-if="actionError"
        :message="actionError"
        test-id="system-detail-action-failed"
        class="mb-6"
      />

      <div data-testid="system-detail-grid" class="grid grid-cols-1 gap-6 @system-detail/detail:grid-cols-3">
        <div data-testid="system-detail-main" class="flex flex-col gap-6 @system-detail/detail:col-span-2">
          <!-- GENERAL INFO -->
          <section
            data-testid="system-general"
            class="rounded-[14px] border border-line bg-white p-6"
            :class="{ 'grayscale opacity-60': system.archived }"
          >
            <div data-testid="system-general-header" class="mb-4 flex items-center justify-between gap-4">
              <h2 class="text-panel-title font-bold text-ink">{{ t('participant.systemDetail.general.title') }}</h2>
              <button
                v-if="!system.archived && !isEditing && !isParticipantSuspended"
                data-testid="edit-system-name-button"
                @click="startEditing"
                class="rounded-[9px] border border-line bg-white px-3 py-1.5 text-[12.5px] font-medium text-ink hover:bg-canvas"
              >
                {{ t('common.edit') }}
              </button>
            </div>

            <dl v-if="!isEditing" class="flex flex-col gap-3">
              <div class="grid grid-cols-1 gap-1 desktop:grid-cols-[190px_minmax(0,1fr)] desktop:gap-3">
                <dt class="text-[13px] text-ink-muted">{{ t('participant.systemDetail.general.nameLabel') }}</dt>
                <dd class="text-[14px] text-ink">{{ system.name }}</dd>
              </div>
              <div class="grid grid-cols-1 gap-1 desktop:grid-cols-[190px_minmax(0,1fr)] desktop:gap-3">
                <dt class="text-[13px] text-ink-muted">{{ t('participant.systemDetail.general.noteLabel') }}</dt>
                <dd class="text-[14px] text-ink" data-testid="system-note-value">{{ system.note || '—' }}</dd>
              </div>
              <div class="grid grid-cols-1 gap-1 desktop:grid-cols-[190px_minmax(0,1fr)] desktop:gap-3">
                <dt class="text-[13px] text-ink-muted">{{ t('participant.systemDetail.general.systemIdLabel') }}</dt>
                <dd class="overflow-x-auto whitespace-nowrap font-mono text-[13px] text-ink-secondary">{{ system.id }}</dd>
              </div>
            </dl>

            <div v-else class="flex flex-col gap-4">
              <div>
                <label for="system-edit-name" class="mb-1 block text-[12px] font-medium text-ink-secondary">
                  {{ t('participant.systemDetail.general.nameLabel') }}
                </label>
                <input
                  id="system-edit-name"
                  v-model="editName"
                  type="text"
                  class="w-full rounded-[8px] border border-line px-3 py-2 text-[14px] focus:border-accent focus:outline-none"
                  :disabled="saving"
                />
              </div>
              <div>
                <label for="system-edit-note" class="mb-1 block text-[12px] font-medium text-ink-secondary">
                  {{ t('participant.systemDetail.general.noteLabel') }}
                </label>
                <input
                  id="system-edit-note"
                  v-model="editNote"
                  type="text"
                  data-testid="system-note-input"
                  class="w-full rounded-[8px] border border-line px-3 py-2 text-[14px] focus:border-accent focus:outline-none"
                  :disabled="saving"
                />
              </div>
              <div class="flex justify-end gap-2">
                <button
                  @click="isEditing = false"
                  :disabled="saving"
                  class="rounded-[8px] border border-line px-4 py-2 text-[13px] font-medium text-ink hover:bg-canvas disabled:opacity-50"
                >
                  {{ t('common.cancel') }}
                </button>
                <button
                  @click="saveName"
                  :disabled="saving"
                  class="rounded-[8px] bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent-dark disabled:opacity-50"
                >
                  {{ saving ? t('common.saving') : t('common.save') }}
                </button>
              </div>
            </div>
          </section>

          <!-- CREDENTIALS -->
          <section
            data-testid="system-credentials"
            class="rounded-[14px] border border-line bg-white p-6"
            :class="{ 'grayscale opacity-60': system.archived }"
          >
            <h2 class="mb-4 text-panel-title font-bold text-ink">{{ t('participant.systemDetail.credentials.title') }}</h2>
            <p v-if="!system.archived" class="mb-6 text-[13.5px] text-ink-secondary">{{ t('participant.systemDetail.credentials.lead') }}</p>
            <p v-else class="mb-6 text-[13.5px] font-medium text-ink-secondary">{{ t('participant.systemDetail.credentials.revoked') }}</p>
            <p
              v-if="system.suspended && !system.archived"
              data-testid="system-credentials-suspended-notice"
              class="mb-6 rounded-[10px] bg-status-review-soft px-4 py-3 text-[13px] text-status-review"
            >
              {{ t('participant.systemDetail.credentials.suspendedNotice') }}
            </p>

            <div v-if="!system.archived" class="flex flex-col gap-4">
              <CredentialRow
                :label="t('participant.systemDetail.credentials.clientId')"
                :display-value="system.clientId"
                :copy-value="system.clientId"
                :copy-label="t('participant.systemDetail.credentials.copyClientId')"
                copy-test-id="client-id-copy"
                @copy="copyToClipboard($event, 'participant.systemDetail.credentials.clientIdCopied')"
              />

              <CredentialRow
                :label="t('participant.systemDetail.credentials.clientSecret')"
                :display-value="secretDisplay"
                :copy-value="system.clientSecret"
                :copy-label="t('participant.systemDetail.credentials.copyClientSecret')"
                :copy-disabled-reason="isSecretWithheld ? t('participant.systemDetail.credentials.secretWithheldCopyReason') : undefined"
                value-test-id="client-secret-value"
                copy-test-id="client-secret-copy"
                @copy="copyToClipboard($event, 'participant.systemDetail.credentials.secretCopied')"
              >
                <template #actions="{ buttonClass }">
                  <button v-if="!isSecretWithheld" data-testid="client-secret-toggle" :class="buttonClass" @click="toggleSecret">
                    {{ secretShown ? t('common.hide') : t('common.reveal') }}
                  </button>
                </template>
                <template v-if="!isSecretWithheld" #hint>
                  <p data-testid="client-secret-hint" class="mt-1.5 text-[12px] text-ink-muted">
                    {{ t('participant.systemDetail.credentials.secretHint') }}
                  </p>
                </template>
              </CredentialRow>

              <CredentialRow
                :label="t('participant.systemDetail.credentials.tokenEndpoint')"
                :display-value="tokenEndpoint"
                :copy-value="tokenEndpoint"
                :copy-label="t('participant.systemDetail.credentials.copyTokenEndpoint')"
                value-test-id="token-endpoint-value"
                copy-test-id="token-endpoint-copy"
                @copy="copyToClipboard($event, 'participant.systemDetail.credentials.tokenEndpointCopied')"
              />
            </div>

            <div v-if="!system.archived" class="mt-8">
              <button
                type="button"
                data-testid="curl-example-toggle"
                class="mb-2 flex cursor-pointer items-center gap-1.5 text-[14px] font-bold text-ink"
                @click="curlExpanded = !curlExpanded"
              >
                <span>{{ curlExpanded ? '▾' : '▸' }}</span>
                {{ t('participant.systemDetail.credentials.exampleTitle') }}
              </button>
              <div v-show="curlExpanded" data-testid="curl-example-content" class="relative">
                <pre class="overflow-x-auto rounded-[10px] bg-[#1e1e1e] p-4 font-mono text-[12px] text-white"><code>{{ curlExample }}</code></pre>
                <button
                  @click="copyToClipboard(curlExample, 'participant.systemDetail.credentials.curlCopied')"
                  class="absolute right-2 top-2 rounded-icon bg-white/10 px-2 py-1 text-xs font-medium text-white/70 hover:bg-white/20 hover:text-white"
                >
                  {{ t('common.copy') }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <div data-testid="system-detail-side" class="flex flex-col gap-6">
          <!-- DATES -->
          <section class="rounded-[14px] border border-line bg-white p-6">
            <h2 class="mb-4 text-panel-title font-bold text-ink">{{ t('participant.systemDetail.dates.title') }}</h2>
            <div class="flex flex-col gap-4">
              <div class="flex items-center justify-between border-b border-line pb-4">
                <span class="text-[13.5px] text-ink-secondary">{{ t('participant.systemDetail.dates.created') }}</span>
                <span class="text-[13.5px] font-medium text-ink">{{ system.createdAt ? formatDate(system.createdAt, locale) : '—' }}</span>
              </div>
              <div v-if="system.suspended || suspendedAt" class="flex items-center justify-between border-b border-line pb-4">
                <span class="text-[13.5px] text-ink-secondary">{{ t('participant.systemDetail.dates.suspended') }}</span>
                <span class="text-[13.5px] font-medium text-ink">{{ suspendedAt ? formatDate(suspendedAt, locale) : '—' }}</span>
              </div>
              <div v-if="system.archived || archivedAt" class="flex items-center justify-between">
                <span class="text-[13.5px] text-ink-secondary">{{ t('participant.systemDetail.dates.archived') }}</span>
                <span class="text-[13.5px] font-medium text-ink">{{ archivedAt ? formatDate(archivedAt, locale) : '—' }}</span>
              </div>
            </div>
          </section>

          <!-- SUSPEND ACTION -->
          <section
            v-if="!system.archived"
            data-testid="system-suspension-card"
            class="rounded-[14px] border border-line bg-white p-6"
          >
            <h2 class="mb-2 text-panel-title font-bold text-ink">
              {{ t('participant.systemDetail.suspend.title') }}
            </h2>
            <p class="mb-6 text-[13px] leading-relaxed text-ink-secondary">
              {{ system.suspended ? t('participant.systemDetail.suspend.suspendedLead') : t('participant.systemDetail.suspend.activeLead') }}
            </p>
            <button
              data-testid="suspend-system-action-button"
              @click="openSuspendModal(system.suspended ? 'unsuspend' : 'suspend')"
              :disabled="suspending || isParticipantSuspended || isSuspendedByAssociation"
              :title="suspensionActionTooltip"
              class="w-full rounded-[10px] border border-line bg-white px-4 py-2.5 text-[14px] font-bold text-ink transition-colors hover:bg-canvas disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {{ suspending ? t('common.loading') : system.suspended ? t('participant.systemDetail.suspend.unsuspendButton') : t('participant.systemDetail.suspend.suspendButton') }}
            </button>
          </section>

          <!-- ARCHIVE ACTION -->
          <section
            data-testid="system-archive-card"
            class="rounded-[14px] border border-line p-6"
            :class="system.archived ? 'bg-canvas/50' : 'bg-white'"
          >
            <h2 class="mb-2 text-panel-title font-bold" :class="system.archived ? 'text-ink-secondary' : 'text-ink'">
              {{ t('participant.systemDetail.archive.title') }}
            </h2>
            <p class="mb-6 text-[13px] leading-relaxed text-ink-secondary">
              {{ system.archived ? t('participant.systemDetail.archive.archivedLead', 'This system is archived and cannot be reactivated.') : t('participant.systemDetail.archive.lead') }}
            </p>
            <button
              v-if="!system.archived"
              data-testid="archive-system-action-button"
              @click="openArchiveModal"
              :disabled="archiving || isParticipantSuspended"
              :title="isParticipantSuspended ? t('participant.systemDetail.participantSuspendedTooltip') : undefined"
              class="w-full rounded-[10px] border border-status-rejected bg-white px-4 py-2.5 text-[14px] font-bold text-status-rejected transition-colors hover:bg-status-rejected-soft disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {{ archiving ? t('common.archiving') : t('participant.systemDetail.archive.button') }}
            </button>
            <div
              v-else
              class="w-full rounded-[10px] border border-line bg-white/50 px-4 py-2.5 text-center text-[14px] font-bold text-ink-secondary"
            >
              {{ t('common.archived', 'Archived') }}
            </div>
          </section>

          <!-- AUDIT LOG -->
          <ActivityCard
            data-testid="system-audit"
            :title="t('participant.systemDetail.audit.title')"
            :items="activityItems"
            :empty-label="t('participant.systemDetail.audit.empty')"
          />
        </div>
      </div>
    </div>

    <!-- SUSPEND MODAL -->
    <div
      v-if="showSuspendModal"
      class="fixed inset-0 z-10 flex items-center justify-center bg-sidebar/50 p-6"
      role="dialog"
      aria-modal="true"
      data-testid="suspend-system-modal"
      @click.self="showSuspendModal = false"
    >
      <div class="w-full max-w-modal overflow-hidden rounded-modal bg-white shadow-modal">
        <div data-testid="system-modal-body" class="p-8">
          <h2 class="text-modal-title font-semibold text-ink">{{ t(suspendModalKeys.title, { name: system?.name ?? '' }) }}</h2>
          <p class="mt-2 text-[13.5px] leading-relaxed text-ink-secondary">
            {{ t(suspendModalKeys.lead) }}
          </p>
          <div class="mt-6 flex flex-col gap-2">
            <label for="suspend-system-reason" class="text-label font-medium text-ink">
              {{ t(suspendModalKeys.reasonLabel) }}
            </label>
            <textarea
              id="suspend-system-reason"
              v-model="suspendReason"
              data-testid="suspend-system-reason-input"
              :placeholder="t(suspendModalKeys.reasonPlaceholder)"
              :aria-invalid="suspendReasonMissing ? 'true' : undefined"
              :aria-describedby="
                suspendReasonMissing
                  ? `${SUSPEND_REASON_ERROR_ID} ${SUSPEND_REASON_HINT_ID}`
                  : SUSPEND_REASON_HINT_ID
              "
              class="min-h-20 rounded-[9px] border px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              :class="suspendReasonMissing ? 'border-status-rejected' : 'border-line'"
            />
            <p
              v-if="suspendReasonMissing"
              :id="SUSPEND_REASON_ERROR_ID"
              data-testid="suspend-system-reason-error"
              class="text-label text-status-rejected"
            >
              {{ t(suspendModalKeys.reasonRequired) }}
            </p>
            <p :id="SUSPEND_REASON_HINT_ID" data-testid="suspend-system-reason-hint" class="text-note text-ink-muted">
              {{ t('participant.systemDetail.reasonHint') }}
            </p>
          </div>
        </div>
        <div data-testid="system-modal-footer" class="flex justify-start gap-3 border-t border-line bg-canvas px-8 py-4">
          <button
            type="button"
            data-testid="system-modal-cancel"
            class="cursor-pointer rounded-[9px] border border-line bg-white px-4 py-2 text-[13.5px] font-medium text-ink-secondary hover:text-ink"
            @click="showSuspendModal = false"
          >
            {{ t('participant.systemDetail.suspend.cancel') }}
          </button>
          <button
            type="button"
            class="flex cursor-pointer items-center justify-center rounded-[9px] bg-status-review px-6 py-2 text-[13.5px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            :disabled="suspending"
            data-testid="suspend-system-confirm"
            @click="confirmSuspend"
          >
            {{ suspending ? t(suspendModalKeys.confirming) : t(suspendModalKeys.confirm) }}
          </button>
        </div>
      </div>
    </div>

    <!-- ARCHIVE MODAL -->
    <div
      v-if="showArchiveModal"
      class="fixed inset-0 z-10 flex items-center justify-center bg-sidebar/50 p-6"
      role="dialog"
      aria-modal="true"
      data-testid="archive-system-modal"
      @click.self="showArchiveModal = false"
    >
      <div class="w-full max-w-modal overflow-hidden rounded-modal bg-white shadow-modal">
        <div data-testid="system-modal-body" class="p-8">
          <h2 class="text-modal-title font-semibold text-ink">{{ t(ARCHIVE_MODAL_KEYS.title, { name: system?.name ?? '' }) }}</h2>
          <p class="mt-2 text-[13.5px] leading-relaxed text-ink-secondary">
            {{ t(ARCHIVE_MODAL_KEYS.lead) }}
          </p>
          <div class="mt-6 flex flex-col gap-2">
            <label for="archive-system-reason" class="text-label font-medium text-ink">
              {{ t(ARCHIVE_MODAL_KEYS.reasonLabel) }}
            </label>
            <textarea
              id="archive-system-reason"
              v-model="archiveReason"
              data-testid="archive-system-reason-input"
              :placeholder="t(ARCHIVE_MODAL_KEYS.reasonPlaceholder)"
              :aria-invalid="archiveReasonMissing ? 'true' : undefined"
              :aria-describedby="
                archiveReasonMissing
                  ? `${ARCHIVE_REASON_ERROR_ID} ${ARCHIVE_REASON_HINT_ID}`
                  : ARCHIVE_REASON_HINT_ID
              "
              class="min-h-20 rounded-[9px] border px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              :class="archiveReasonMissing ? 'border-status-rejected' : 'border-line'"
            />
            <p
              v-if="archiveReasonMissing"
              :id="ARCHIVE_REASON_ERROR_ID"
              data-testid="archive-system-reason-error"
              class="text-label text-status-rejected"
            >
              {{ t(ARCHIVE_MODAL_KEYS.reasonRequired) }}
            </p>
            <p :id="ARCHIVE_REASON_HINT_ID" data-testid="archive-system-reason-hint" class="text-note text-ink-muted">
              {{ t('participant.systemDetail.reasonHint') }}
            </p>
          </div>
          <label class="mt-4 flex items-start gap-2 rounded-[9px] border border-line px-3 py-2.5 text-[12.5px] text-ink">
            <input
              v-model="archiveAcknowledged"
              type="checkbox"
              data-testid="archive-system-confirm-checkbox"
              :aria-invalid="archiveAckMissing ? 'true' : undefined"
              :aria-describedby="archiveAckMissing ? ARCHIVE_ACK_ERROR_ID : undefined"
              class="mt-0.5"
            />
            {{ t('participant.systemDetail.archive.checkboxLabel', { name: system?.name ?? '' }) }}
          </label>
          <p
            v-if="archiveAckMissing"
            :id="ARCHIVE_ACK_ERROR_ID"
            data-testid="archive-system-ack-error"
            class="mt-1 text-[12.5px] text-status-rejected"
          >
            {{ t('participant.systemDetail.archive.ackRequired') }}
          </p>
        </div>
        <div data-testid="system-modal-footer" class="flex justify-start gap-3 border-t border-line bg-canvas px-8 py-4">
          <button
            type="button"
            data-testid="system-modal-cancel"
            class="cursor-pointer rounded-[9px] border border-line bg-white px-4 py-2 text-[13.5px] font-medium text-ink-secondary hover:text-ink"
            @click="showArchiveModal = false"
          >
            {{ t('participant.systemDetail.archive.cancel') }}
          </button>
          <button
            type="button"
            class="flex cursor-pointer items-center justify-center rounded-[9px] border border-status-rejected bg-white px-6 py-2 text-[13.5px] font-semibold text-status-rejected transition-colors hover:bg-status-rejected-soft disabled:opacity-50"
            :disabled="archiving"
            data-testid="archive-system-confirm"
            @click="confirmArchive"
          >
            {{ archiving ? t(ARCHIVE_MODAL_KEYS.confirming) : t(ARCHIVE_MODAL_KEYS.confirm) }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
