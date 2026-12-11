<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Evidence } from '@/data'
import { PDF_MIME_TYPE, usePdfPicker } from '@/lib/pdfPicker'

/**
 * The applicant's register-extract upload for a BE request's KBO number: a
 * PDF the admin approves in place of a register answer the KBO lookup could
 * not give. The parent decides where it applies and posts the emitted file as
 * a `register-extract` upload. It is not a verification document, so it lists
 * only the extracts already on file and leaves Step 2's verification alone.
 */
const props = defineProps<{
  /** The register extracts already uploaded, in upload order. */
  documents?: Evidence[]
  /** An upload round-trip is in flight; the upload control disables. */
  uploading?: boolean
}>()

const emit = defineEmits<{ upload: [file: File] }>()

const { t } = useI18n()

const documents = computed(() => props.documents ?? [])

const { fileInput, selectedFile, invalidFileName, onFileChange } = usePdfPicker(
  () => documents.value.length,
)

function upload() {
  if (selectedFile.value) emit('upload', selectedFile.value)
}

function documentName(document: Evidence): string {
  const fileName = (document.details as { fileName?: string } | undefined)?.fileName
  return fileName ?? t('applicant.apply.verification.document.unnamed')
}
</script>

<template>
  <div
    data-testid="register-extract-upload"
    class="flex flex-col rounded-card border border-line bg-surface p-6"
  >
    <h2 class="text-[15px] font-semibold text-ink">
      {{ t('applicant.apply.verification.registerExtract.title') }}
    </h2>
    <p class="mb-3 mt-1 text-[13px] text-ink-secondary">
      {{ t('applicant.apply.verification.registerExtract.description') }}
    </p>
    <ul
      v-if="documents.length"
      data-testid="register-extract-uploaded"
      class="mb-4 list-disc pl-4 text-[13px] text-ink"
    >
      <li v-for="(document, index) in documents" :key="document.id ?? index">
        {{ documentName(document) }}
      </li>
    </ul>
    <input
      ref="fileInput"
      data-testid="register-extract-file"
      type="file"
      :accept="PDF_MIME_TYPE"
      class="hidden"
      @change="onFileChange"
    />
    <button
      type="button"
      data-testid="register-extract-choose"
      class="mb-3 inline-flex h-[40px] cursor-pointer items-center self-start rounded-control border border-line-strong bg-white px-[18px] text-[13.5px] font-semibold text-ink"
      @click="fileInput?.click()"
    >
      {{ selectedFile ? selectedFile.name : t('applicant.apply.verification.registerExtract.choose') }}
    </button>
    <p
      v-if="invalidFileName"
      data-testid="register-extract-file-error"
      class="mb-2 text-[12.5px] text-status-rejected"
    >
      {{ t('applicant.apply.verification.document.invalidFile', { fileName: invalidFileName }) }}
    </p>
    <button
      type="button"
      data-testid="register-extract-submit"
      :disabled="!selectedFile || uploading"
      class="h-[44px] cursor-pointer self-start rounded-control bg-accent px-[22px] text-[14px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
      @click="upload"
    >
      {{
        uploading
          ? t('applicant.apply.verification.document.uploading')
          : t('applicant.apply.verification.registerExtract.upload')
      }}
    </button>
  </div>
</template>
