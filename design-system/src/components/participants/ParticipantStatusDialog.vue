<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import { onboardingDataSource } from '@/data'

/** A suspend or a reactivate on one participant, waiting for its reason. */
export interface ParticipantStatusAction {
  participantId: string
  name: string
  kind: 'suspend' | 'reactivate'
  /** One more sentence for the dialog: what else confirming does where it was opened (a reassessment). */
  extra?: string
}

/**
 * Asks the reason for suspending or reactivating a participant, then does it.
 * Shows while `action` is set; `done` follows a success, so the parent reads the participant(s) again. A failed
 * submit keeps what the admin typed. Used by the participant detail's header menu and the participants list's row menu.
 */
const props = defineProps<{ action: ParticipantStatusAction | null }>()
/** `done` carries the reason given, so a reassessment that ends in this change records it. */
const emit = defineEmits<{ cancel: []; done: [reason: string] }>()

const { t } = useI18n()
const reason = ref('')
const pending = ref(false)
const failed = ref(false)

watch(
  () => props.action,
  () => {
    reason.value = ''
    failed.value = false
  },
)

const suspending = computed(() => props.action?.kind === 'suspend')
const reactivating = computed(() => props.action?.kind === 'reactivate')
const describe = (key: string) => [t(key), props.action?.extra].filter(Boolean).join(' ')
const name = computed(() => props.action?.name ?? '')
const canConfirm = computed(() => reason.value.trim() !== '')

async function confirm() {
  const action = props.action
  if (!action || pending.value) return
  if (!canConfirm.value) return
  pending.value = true
  failed.value = false
  try {
    await (action.kind === 'suspend'
      ? onboardingDataSource.suspendParticipant(action.participantId, reason.value.trim())
      : // One text box (designer); the reactivate call still takes a reason and a motivation, so it gets the text twice.
        onboardingDataSource.reactivateParticipant(action.participantId, reason.value.trim(), reason.value.trim()))
    emit('done', reason.value.trim())
  } catch {
    failed.value = true
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <ConfirmModal
    v-model="reason"
    :visible="suspending"
    action="suspend"
    :title="t('participant.profile.suspendModal.title', { name })"
    :description="describe('participant.profile.suspendModal.body')"
    :confirm-label="pending ? t('participant.profile.suspendModal.confirming') : t('participant.profile.suspendModal.confirm')"
    :cancel-label="t('participant.profile.suspendModal.cancel')"
    :note-label="t('participant.profile.suspendModal.reasonLabel')"
    :note-placeholder="t('participant.profile.suspendModal.reasonPlaceholder')"
    note-required
    :disabled="pending || !canConfirm"
    :error="failed ? t('participantDetail.actionFailed') : null"
    test-id="suspend-participant-modal"
    :test-ids="{ note: 'suspend-reason-input', confirm: 'suspend-participant-confirm', error: 'suspend-action-failed' }"
    @cancel="emit('cancel')"
    @confirm="confirm"
  />

  <ConfirmModal
    v-model="reason"
    :visible="reactivating"
    action="reactivate"
    :title="t('participant.profile.reactivateModal.title', { name })"
    :description="describe('participant.profile.reactivateModal.body')"
    :confirm-label="pending ? t('participant.profile.reactivateModal.confirming') : t('participant.profile.reactivateModal.confirm')"
    :cancel-label="t('participant.profile.reactivateModal.cancel')"
    :note-label="t('participant.profile.reactivateModal.reasonLabel')"
    :note-placeholder="t('participant.profile.reactivateModal.reasonPlaceholder')"
    note-required
    :disabled="pending || !canConfirm"
    :error="failed ? t('participantDetail.actionFailed') : null"
    test-id="reactivate-participant-modal"
    :test-ids="{ note: 'reactivate-reason-input', confirm: 'reactivate-participant-confirm', error: 'reactivate-action-failed' }"
    @cancel="emit('cancel')"
    @confirm="confirm"
  />
</template>
