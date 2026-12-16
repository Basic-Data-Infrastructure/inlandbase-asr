<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import PdfDropzone from '@/components/PdfDropzone.vue'
import { errorMessage } from '@/lib/errorTranslations'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'

/**
 * An administrator adds a document to the request's file: the Settings terms dialog's upload, with only the file. A
 * PNG or JPG goes too: proof of a call with the signatory (a screenshot of the video call) is often an image (PO and
 * lead dev, 14 Dec).
 * The document then shows in the Documents column, and can be linked to a review answer as its evidence.
 */
const open = defineModel<boolean>('open', { default: false })

const props = defineProps<{ requestId: string }>()

const emit = defineEmits<{ uploaded: [] }>()

const { t, te } = useI18n()
const requests = useOnboardingRequestsStore()

const file = ref<File | null>(null)
const pressFailed = ref(false)
const uploading = ref(false)
const uploadError = ref<string | null>(null)
const dropzone = ref<InstanceType<typeof PdfDropzone> | null>(null)

// Every opening starts from an empty form, not from the last attempt.
watch(open, (isOpen) => {
  if (!isOpen) return
  file.value = null
  pressFailed.value = false
  uploadError.value = null
})

async function upload() {
  if (!file.value) {
    pressFailed.value = true
    await nextTick()
    dropzone.value?.focus()
    return
  }
  uploading.value = true
  uploadError.value = null
  try {
    await requests.uploadAdminDocument(props.requestId, file.value)
    open.value = false
    emit('uploaded')
  } catch (error) {
    uploadError.value = errorMessage(t, te, error)
  } finally {
    uploading.value = false
  }
}
</script>

<template>
  <!-- PrimeVue Dialog owns the modal-dialog contract (focus trap, Escape, mask-click and focus restore). -->
  <Dialog
    v-model:visible="open"
    modal
    dismissable-mask
    append-to="self"
    :draggable="false"
    :show-header="false"
    data-testid="document-upload-modal"
    class="w-full max-w-modal rounded-modal p-8 shadow-modal"
  >
    <h2 class="mb-5 text-modal-title font-bold tracking-title-soft text-ink">{{ t('details.review.documents.upload') }}</h2>
    <div
      v-if="uploadError"
      class="mb-4 rounded-control bg-status-rejected-soft p-4 text-body text-status-rejected"
      data-testid="document-upload-error"
    >
      {{ t('termsAndConditions.uploadFailed') }}: {{ uploadError }}
    </div>
    <form class="flex flex-col gap-4" @submit.prevent="upload">
      <PdfDropzone
        ref="dropzone"
        v-model="file"
        testid-prefix="document"
        images
        :title="t('details.review.documents.uploadTitle')"
        :missing="pressFailed"
      />
      <div class="mt-2 flex justify-start gap-2.5">
        <button
          type="button"
          data-testid="document-upload-cancel"
          class="h-(--control-h-md) cursor-pointer rounded-control border border-line-strong bg-white px-4 text-body font-medium"
          @click="open = false"
        >
          {{ t('details.modal.cancel') }}
        </button>
        <button
          type="submit"
          data-testid="document-upload-submit"
          :disabled="uploading"
          class="flex h-(--control-h-md) cursor-pointer items-center gap-2 rounded-control bg-accent px-6 text-body font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
        >
          {{ uploading ? t('termsAndConditions.uploading') : t('termsAndConditions.submit') }}
        </button>
      </div>
    </form>
  </Dialog>
</template>
