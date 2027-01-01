<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import { onboardingDataSource } from '@/data'
import type { SystemListItem } from '@/data'

/** A suspend or a lift on one system, waiting for its reason. */
export interface SystemSuspendAction {
  system: SystemListItem
  kind: 'suspend' | 'lift'
}

/**
 * Asks the reason for suspending a system or lifting its suspension, then does it. Shows while `action` is set;
 * `done` follows a success, so the parent reads the systems again.
 */
const props = defineProps<{ action: SystemSuspendAction | null }>()
const emit = defineEmits<{ cancel: []; done: [] }>()

const { t } = useI18n()
const reason = ref('')
const pending = ref(false)
const error = ref<string | null>(null)

watch(() => props.action, () => {
  reason.value = ''
  error.value = null
})

const keys = computed(() => `participantDetail.systems.${props.action?.kind === 'lift' ? 'liftModal' : 'suspendModal'}`)

async function confirm() {
  const action = props.action
  if (!action || pending.value || reason.value.trim() === '') return
  pending.value = true
  error.value = null
  try {
    const text = reason.value.trim()
    await (action.kind === 'suspend'
      ? onboardingDataSource.suspendMySystem(action.system.id, text)
      : onboardingDataSource.unsuspendMySystem(action.system.id, text))
    emit('done')
  } catch {
    error.value = t('participantDetail.actionFailed')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <ConfirmModal
    v-model="reason"
    :visible="!!action"
    :action="action?.kind === 'lift' ? 'reactivate' : 'suspend'"
    :title="t(`${keys}.title`, { name: action?.system.name ?? '' })"
    :description="t(`${keys}.body`)"
    :confirm-label="t(`${keys}.confirm`)"
    :cancel-label="t('participant.profile.suspendModal.cancel')"
    :note-label="t('participantDetail.systems.suspendModal.reasonLabel')"
    note-required
    :disabled="pending || reason.trim() === ''"
    :error="error"
    test-id="system-suspend-modal"
    @cancel="emit('cancel')"
    @confirm="confirm"
  />
</template>
