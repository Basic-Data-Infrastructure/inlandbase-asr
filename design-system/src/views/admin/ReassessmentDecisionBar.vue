<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import Checkbox from '@/components/Checkbox.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ControlButton from '@/components/ControlButton.vue'
import ParticipantStatusDialog, { type ParticipantStatusAction } from '@/components/participants/ParticipantStatusDialog.vue'
import { useToasts } from '@/composables/useToasts'
import { onboardingDataSource, type AssessmentOutcome, type ParticipantAssessment } from '@/data'
import { errorMessage } from '@/lib/errorTranslations'

/**
 * The one decision on a reassessment, under its last step, laid out as the request review's decision bar: asking the
 * participant for information on the left, the outcomes on the right. An Active participant is suspended or left as it
 * is (no action needed); a Suspended one is reactivated, or stays suspended (no action needed). Terminating is not a
 * reassessment's outcome: it starts from the participant's page. Suspend and reactivate open the participant's own
 * dialogs and run as they do there; the reassessment then records that outcome with the reason given. No action needed
 * and the information request ask their text in a modal. Every outcome puts the fresh register data on the participant's
 * page, and its modal says so when there is any. While the participant's answer is awaited, asking again waits.
 */
const props = defineProps<{
  assessment: ParticipantAssessment
  participantName: string
  participantStatus: 'Active' | 'Suspended'
  /** The registers returned something new, which closing puts on the participant's page. */
  newData?: boolean
}>()

const emit = defineEmits<{
  /** The reassessment changed: read it again. */
  changed: []
  error: [message: string]
}>()

const { t, te } = useI18n()
const toasts = useToasts()

type Modal = 'noAction' | 'requestInfo'
const modal = ref<Modal | null>(null)
const note = ref('')
/** The information request asks for a document too; off, a text answers it. */
const needsDocument = ref(false)
const pending = ref(false)
const modalError = ref<string | null>(null)

function open(kind: Modal) {
  modal.value = kind
  note.value = ''
  needsDocument.value = false
  modalError.value = null
}

const statusAction = ref<ParticipantStatusAction | null>(null)

const suspended = computed(() => props.participantStatus === 'Suspended')
const newDataLine = computed(() => (props.newData ? t('assessment.modal.newData') : undefined))
const description = computed(() => {
  if (!modal.value) return ''
  const key = modal.value === 'noAction' && suspended.value ? 'textSuspended' : 'text'
  const text = t(`assessment.modal.${modal.value}.${key}`, { name: props.participantName })
  return modal.value === 'noAction' && newDataLine.value ? `${text} ${newDataLine.value}` : text
})
const awaitingAnswer = computed(() => !!props.assessment.infoRequest && !props.assessment.infoRequest.answer)

function openStatusAction() {
  statusAction.value = {
    participantId: props.assessment.participantId,
    name: props.participantName,
    kind: suspended.value ? 'reactivate' : 'suspend',
    extra: newDataLine.value,
  }
}

/** Records the outcome on the reassessment, then says so in the pill at the bottom. */
async function close(outcome: AssessmentOutcome, reason: string) {
  await onboardingDataSource.closeReassessment(props.assessment.id, outcome, reason)
  toasts.push(t('assessment.toast.closed', { name: props.participantName }))
  emit('changed')
}

async function statusDone(reason: string) {
  const outcome = statusAction.value?.kind === 'reactivate' ? 'Reactivated' : 'Suspended'
  statusAction.value = null
  try {
    await close(outcome, reason)
  } catch (error) {
    emit('error', errorMessage(t, te, error))
  }
}

async function confirm() {
  const kind = modal.value
  const text = note.value.trim()
  if (!kind || !text || pending.value) return
  pending.value = true
  modalError.value = null
  try {
    if (kind === 'noAction') {
      await close('NoAction', text)
    } else {
      await onboardingDataSource.requestAssessmentInformation(props.assessment.id, text, needsDocument.value)
      toasts.push(t('assessment.toast.infoRequested', { name: props.participantName }))
      emit('changed')
    }
    modal.value = null
  } catch (error) {
    modalError.value = errorMessage(t, te, error)
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <section data-testid="reassessment-decision" class="rounded-card border border-line bg-white px-5 py-4">
    <!-- When the three do not fit side by side (German), the outcomes go to a line of their own. -->
    <div class="flex flex-wrap items-center gap-2.5">
      <ControlButton
        size="md"
        class="mr-auto min-w-0 text-left leading-snug"
        data-testid="reassessment-request-info"
        :disabled="awaitingAnswer"
        @click="open('requestInfo')"
      >
        {{ t('assessment.decision.requestInfo') }}
      </ControlButton>
      <div class="ml-auto flex items-center gap-2.5">
        <ControlButton
          v-if="!suspended"
          variant="caution"
          size="md"
          class="whitespace-nowrap"
          data-testid="reassessment-suspend"
          @click="openStatusAction"
        >
          {{ t('assessment.decision.suspend') }}
        </ControlButton>
        <!-- On a suspended participant reactivating is the step forward, so leaving it suspended is the quiet button. -->
        <ControlButton
          :variant="suspended ? 'secondary' : 'approve'"
          size="md"
          :icon="suspended ? undefined : 'check'"
          class="whitespace-nowrap"
          data-testid="reassessment-no-action"
          @click="open('noAction')"
        >
          {{ t('assessment.decision.noAction') }}
        </ControlButton>
        <ControlButton
          v-if="suspended"
          variant="approve"
          size="md"
          icon="check"
          class="whitespace-nowrap"
          data-testid="reassessment-reactivate"
          @click="openStatusAction"
        >
          {{ t('assessment.decision.reactivate') }}
        </ControlButton>
      </div>
    </div>
  </section>

  <ConfirmModal
    v-model="note"
    :visible="!!modal"
    :action="modal === 'requestInfo' ? 'remind' : 'approve'"
    :title="modal ? t(`assessment.modal.${modal}.title`) : ''"
    :description="description"
    :confirm-label="modal ? t(`assessment.modal.${modal}.confirm`) : ''"
    :cancel-label="t('details.modal.cancel')"
    :note-label="modal ? t(`assessment.modal.${modal}.noteLabel`) : ''"
    :note-recipient="modal === 'requestInfo' ? t('assessment.modal.requestInfo.to', { name: participantName }) : undefined"
    note-required
    :disabled="pending || note.trim() === ''"
    :error="modalError"
    test-id="reassessment-decision-modal"
    @cancel="modal = null"
    @confirm="confirm"
  >
    <template v-if="modal === 'requestInfo'" #after-note>
      <label class="mb-6 flex w-fit cursor-pointer items-center gap-2.5 text-body text-ink">
        <Checkbox v-model="needsDocument" data-testid="reassessment-needs-document" />
        {{ t('assessment.modal.requestInfo.needsDocument') }}
      </label>
    </template>
  </ConfirmModal>
  <ParticipantStatusDialog :action="statusAction" @cancel="statusAction = null" @done="statusDone" />
</template>
