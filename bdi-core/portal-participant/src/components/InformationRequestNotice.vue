<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import AdminMessage from '@/components/AdminMessage.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ControlButton from '@/components/ControlButton.vue'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import DocumentTagRow from '@/components/DocumentTagRow.vue'
import type { DocumentTypeTag } from '@/components/DocumentTypeTags.vue'
import PdfDropzone from '@/components/PdfDropzone.vue'
import { useToasts } from '@/composables/useToasts'
import { onboardingDataSource, type AssessmentInfoRequest, type IntakeCountry } from '@/data'
import { documentTypes } from '@/lib/documentTypes'

/**
 * What the register administrator asks of a participant, on its home page: the question in the blue message
 * box the administrator wrote it in, answered in a modal with a text and, when the administrator asked for one, a
 * document, which the participant tags as in the application wizard. Once answered it is gone.
 * Nothing shows while nothing is asked.
 */
const props = defineProps<{ participantId?: string; country?: string }>()

const { t } = useI18n()
const toasts = useToasts()

const request = ref<AssessmentInfoRequest>()

watch(
  () => props.participantId,
  async (participantId) => {
    request.value = undefined
    if (!participantId) return
    try {
      const found = await onboardingDataSource.getMyInformationRequest(participantId)
      if (participantId === props.participantId) request.value = found
    } catch (error) {
      console.error('getMyInformationRequest failed; the home page shows no question', error)
    }
  },
  { immediate: true },
)

const open = ref(false)
const answer = ref('')
const document = ref<File | null>(null)
const kind = ref<string[]>([])
/** Sent once with something missing: the document or its kind says so. */
const attempted = ref(false)
const previewing = ref(false)

/** Every kind, "Other" included: what is asked here is not limited to the application's own documents. */
const kindOptions = computed<DocumentTypeTag[]>(() =>
  documentTypes((props.country ?? 'NL') as IntakeCountry).map((type) => ({
    id: type.id,
    label: t(`applicant.apply.verification.document.tagging.types.${type.key}`),
    tone: type.tone,
    icon: type.icon,
  })),
)
watch(document, () => {
  kind.value = []
})
const missing = ref(false)
const sending = ref(false)
const failed = ref(false)

function start() {
  answer.value = ''
  document.value = null
  attempted.value = false
  missing.value = false
  failed.value = false
  open.value = true
}

watch(answer, () => {
  missing.value = false
})

async function send() {
  if (!props.participantId || sending.value) return
  if (!answer.value.trim()) {
    missing.value = true
    await nextTick()
    window.document.querySelector<HTMLElement>('[data-testid="information-answer"]')?.focus()
    return
  }
  if (request.value?.needsDocument && (!document.value || !kind.value[0])) {
    attempted.value = true
    return
  }
  sending.value = true
  failed.value = false
  try {
    const sent = document.value && kind.value[0] ? { file: document.value, kind: kind.value[0] } : undefined
    await onboardingDataSource.answerMyInformationRequest(props.participantId, answer.value.trim(), sent)
    open.value = false
    request.value = undefined
    toasts.push(t('participant.overview.informationRequest.sent'))
  } catch {
    failed.value = true
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <template v-if="request">
    <AdminMessage
      class="mb-5"
      data-testid="information-request"
      message-testid="information-request-message"
      :message="request.message"
      :sent-at="request.sentAt"
    >
      <template #action>
        <ControlButton size="md" data-testid="information-request-answer" @click="start">
          {{ t('participant.overview.informationRequest.answer') }}
        </ControlButton>
      </template>
    </AdminMessage>

    <ConfirmModal
      v-model="answer"
      :visible="open"
      action="remind"
      test-id="information-request-modal"
      :test-ids="{ note: 'information-answer' }"
      :title="t('participant.overview.informationRequest.modalTitle')"
      :note-label="t('participant.overview.informationRequest.label')"
      note-required
      :note-error="missing ? t('participant.overview.informationRequest.missing') : null"
      :error="failed ? t('participant.overview.informationRequest.failed') : null"
      :cancel-label="t('participant.overview.informationRequest.cancel')"
      :confirm-label="t('participant.overview.informationRequest.send')"
      :disabled="sending"
      @cancel="open = false"
      @confirm="send"
    >
      <AdminMessage class="mt-4 mb-6" :message="request.message" :sent-at="request.sentAt" />
      <template #after-note>
        <div v-if="request.needsDocument" class="mb-6">
          <!-- Hidden rather than gone once a file is in: mounted, it keeps the browser from opening a file dropped beside it. -->
          <PdfDropzone
            v-show="!document"
            v-model="document"
            testid-prefix="information"
            :missing="attempted"
            :title="t('participant.overview.informationRequest.document')"
          />
          <DocumentTagRow
            v-if="document"
            v-model="kind"
            data-testid="information-document"
            :name="document.name"
            :options="kindOptions"
            :attempted="attempted"
            @view="previewing = true"
            @remove="document = null"
          />
        </div>
      </template>
    </ConfirmModal>

    <DocumentPreviewModal
      v-if="previewing && document"
      :file="document"
      :file-name="document.name"
      @close="previewing = false"
    />
  </template>
</template>
