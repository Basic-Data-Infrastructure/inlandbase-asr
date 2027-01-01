<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { I18nT, useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import { onboardingDataSource } from '@/data'
import { FIELD_CONTROL } from '@/lib/formField'

/** A terminate (or the cancel of a scheduled one) on one Active or Suspended participant, waiting for the admin. */
export interface ParticipantTerminationAction {
  participantId: string
  name: string
  kind: 'terminate' | 'cancel'
  /** The participant's status now, which a cancelled termination leaves as it is: the cancel modal names it. */
  status: 'Active' | 'Suspended'
}

/**
 * Terminates an Active or Suspended participant immediately: a reason, and the participant's legal name typed again
 * before the button turns on, as GitHub asks for a repository's name, so it is this participant and no other.
 * The cancel of a scheduled termination is a plain confirm that names the status the participant keeps. Shows while `action` is set; `done` follows a success.
 * Used by the participant detail's header menu and the participants list's row menu.
 */
const props = defineProps<{ action: ParticipantTerminationAction | null }>()
/** `done` carries the reason given, so a reassessment that ends in this change records it. */
const emit = defineEmits<{ cancel: []; done: [reason: string] }>()

const { t } = useI18n()
const reason = ref('')
const typedName = ref('')
const pending = ref(false)
const failed = ref(false)
const typeId = useId()

watch(
  () => props.action,
  () => {
    reason.value = ''
    typedName.value = ''
    failed.value = false
  },
)

const name = computed(() => props.action?.name ?? '')
const terminating = computed(() => props.action?.kind === 'terminate')
const cancelling = computed(() => props.action?.kind === 'cancel')

const confirmLabel = computed(() =>
  t(pending.value ? 'participant.profile.terminateModal.confirming' : 'participant.profile.terminateModal.confirm'),
)

const nameMatches = computed(() => name.value !== '' && typedName.value.trim() === name.value)
const canConfirm = computed(() => reason.value.trim() !== '' && nameMatches.value)

async function confirm() {
  const action = props.action
  if (!action || pending.value) return
  if (action.kind === 'terminate' && !canConfirm.value) return
  pending.value = true
  failed.value = false
  try {
    await (action.kind === 'terminate'
      ? onboardingDataSource.terminateParticipant(action.participantId, reason.value.trim(), null)
      : onboardingDataSource.cancelParticipantTermination(action.participantId))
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
    :visible="terminating"
    action="terminate"
    :title="t('participant.profile.terminateModal.title', { name })"
    :description="t('participant.profile.terminateModal.body')"
    :confirm-label="confirmLabel"
    :cancel-label="t('participant.profile.terminateModal.cancel')"
    :note-label="t('participant.profile.terminateModal.reasonLabel')"
    :note-placeholder="t('participant.profile.terminateModal.reasonPlaceholder')"
    note-required
    :disabled="pending || !canConfirm"
    :error="failed ? t('participantDetail.actionFailed') : null"
    test-id="terminate-participant-modal"
    :test-ids="{ note: 'terminate-reason-input', confirm: 'terminate-participant-confirm', error: 'terminate-action-failed' }"
    @cancel="emit('cancel')"
    @confirm="confirm"
  >
    <template #after-note>
      <div class="mb-6 flex flex-col gap-2">
        <label :for="typeId" class="text-label font-medium text-ink">
          <I18nT keypath="participant.profile.terminateModal.typeLabel" scope="global">
            <template #name><strong class="font-semibold">{{ name }}</strong></template>
          </I18nT>
        </label>
        <input
          :id="typeId"
          v-model="typedName"
          type="text"
          autocomplete="off"
          spellcheck="false"
          data-testid="terminate-name-input"
          :class="FIELD_CONTROL"
        />
      </div>
    </template>
  </ConfirmModal>

  <ConfirmModal
    :visible="cancelling"
    action="sendBack"
    :title="t('participant.profile.cancelTerminationModal.title', { name })"
    :description="
      t(action?.status === 'Active' ? 'participant.profile.cancelTerminationModal.bodyActive' : 'participant.profile.cancelTerminationModal.body', { name })
    "
    :confirm-label="pending ? t('participant.profile.cancelTerminationModal.confirming') : t('participant.profile.cancelTerminationModal.confirm')"
    :cancel-label="t('participant.profile.cancelTerminationModal.cancel')"
    :disabled="pending"
    :error="failed ? t('participantDetail.actionFailed') : null"
    test-id="cancel-termination-modal"
    :test-ids="{ confirm: 'cancel-termination-confirm', error: 'cancel-termination-failed' }"
    @cancel="emit('cancel')"
    @confirm="confirm"
  />
</template>
