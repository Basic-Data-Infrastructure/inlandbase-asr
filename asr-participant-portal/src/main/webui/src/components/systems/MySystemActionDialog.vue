<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import Checkbox from '@/components/Checkbox.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import { onboardingDataSource } from '@/data'
import type { System } from '@/data'
import type { MySystemAction } from './MySystemActionsMenu.vue'

/**
 * Asks the reason for suspending, lifting or archiving one of the participant's systems, then does it. Archiving
 * also asks the participant to confirm it cannot be undone. Shows while `action` is set; `done` follows a success.
 */
const props = defineProps<{ action: { system: System; kind: MySystemAction } | null }>()
const emit = defineEmits<{ cancel: []; done: [] }>()

const { t } = useI18n()
const reason = ref('')
const acknowledged = ref(false)
const pending = ref(false)
const error = ref<string | null>(null)

watch(() => props.action, () => {
  reason.value = ''
  acknowledged.value = false
  error.value = null
})

const name = computed(() => props.action?.system.name ?? '')
const copy = computed(() => {
  const s = 'participant.systemDetail.suspend'
  const a = 'participant.systemDetail.archive'
  switch (props.action?.kind) {
    case 'unsuspend':
      return { badge: 'reactivate', title: `${s}.unsuspendModalTitle`, lead: `${s}.unsuspendLead`, reason: `${s}.unsuspendReasonLabel`, placeholder: `${s}.unsuspendReasonPlaceholder`, confirm: `${s}.unsuspendButton` } as const
    case 'archive':
      return { badge: 'archive', title: `${a}.modalTitle`, lead: `${a}.lead`, reason: `${a}.reasonLabel`, placeholder: `${a}.reasonPlaceholder`, confirm: `${a}.confirmButton` } as const
    default:
      return { badge: 'suspend', title: `${s}.modalTitle`, lead: `${s}.activeLead`, reason: `${s}.reasonLabel`, placeholder: `${s}.reasonPlaceholder`, confirm: `${s}.confirmButton` } as const
  }
})

const ready = computed(() => reason.value.trim() !== '' && (props.action?.kind !== 'archive' || acknowledged.value))

async function confirm() {
  const action = props.action
  if (!action || pending.value || !ready.value) return
  pending.value = true
  error.value = null
  const text = reason.value.trim()
  try {
    if (action.kind === 'suspend') await onboardingDataSource.suspendMySystem(action.system.id, text)
    else if (action.kind === 'unsuspend') await onboardingDataSource.unsuspendMySystem(action.system.id, text)
    else await onboardingDataSource.archiveMySystem(action.system.id, text)
    emit('done')
  } catch {
    error.value = t('participant.profile.systemsPage.actionFailed')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <ConfirmModal
    v-model="reason"
    :visible="!!action"
    :action="copy.badge"
    :title="t(copy.title, { name })"
    :description="t(copy.lead)"
    :confirm-label="t(copy.confirm)"
    :cancel-label="t('participant.systemDetail.suspend.cancel')"
    :note-label="t(copy.reason)"
    :note-placeholder="t(copy.placeholder)"
    note-required
    :disabled="pending || !ready"
    :error="error"
    test-id="my-system-action-modal"
    @cancel="emit('cancel')"
    @confirm="confirm"
  >
    <template v-if="action?.kind === 'archive'" #after-note>
      <label class="mb-6 flex cursor-pointer items-start gap-2.5 text-label text-ink" data-testid="my-system-archive-ack">
        <Checkbox v-model="acknowledged" class="mt-0.5" />
        <span>{{ t('participant.systemDetail.archive.checkboxLabel', { name }) }}</span>
      </label>
    </template>
  </ConfirmModal>
</template>
