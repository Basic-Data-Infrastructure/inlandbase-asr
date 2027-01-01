<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'
import { useTermsAndConditionsStore } from '@/stores/termsAndConditions'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/errorTranslations'
import { openDocumentInNewTab } from '@/lib/documentAccess'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import PdfDropzone from '@/components/PdfDropzone.vue'

/** The header's "Upload new version" button opens the upload dialog this tab owns. */
const uploadOpen = defineModel<boolean>('uploadOpen', { default: false })

const { t, te, locale } = useI18n()
const store = useTermsAndConditionsStore()

/** Each language in its own name, so an admin finds theirs whatever the UI language; also the table's order. */
const LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English (en)' },
  { code: 'nl', label: 'Nederlands (nl)' },
  { code: 'de', label: 'Deutsch (de)' },
]
const languageLabel = (code: string | undefined) =>
  LANGUAGES.find((language) => language.code === code)?.label ?? code ?? '-'
const languageRank = (code: string | undefined) => {
  const rank = LANGUAGES.findIndex((language) => language.code === code)
  return rank === -1 ? LANGUAGES.length : rank
}

/** Grouped by language, oldest version first, so each language's history reads top to bottom. */
const rows = computed(() =>
  [...store.terms].sort(
    (a, b) =>
      languageRank(a.locale) - languageRank(b.locale) ||
      (a.version ?? '').localeCompare(b.version ?? '', undefined, { numeric: true }),
  ),
)

const version = ref('')
const selectedLocale = ref('en')
const file = ref<File | null>(null)
const uploading = ref(false)

onMounted(() => store.load())

/**
 * The upload gate is two-tier, like the other admin forms: `version` and
 * `file` are the fields the backend needs; `selectedLocale` always carries a
 * default and so is never "empty". Submit stays reachable whatever is filled
 * in — a press with either gap missing shows the loud inline error and posts
 * nothing, never a disabled control.
 */
const versionMissing = computed(() => version.value.trim() === '')
const fileMissing = computed(() => !file.value)
const pressFailed = ref(false)
const versionInputEl = ref<HTMLInputElement | null>(null)
/** The dropzone, so a submit without a file puts focus on its file picker. */
const dropzone = ref<InstanceType<typeof PdfDropzone> | null>(null)

// Every opening starts from an empty form, not from the last attempt.
watch(uploadOpen, (open) => {
  if (!open) return
  version.value = ''
  selectedLocale.value = 'en'
  file.value = null
  pressFailed.value = false
  store.uploadError = null
})

async function handleUpload() {
  if (versionMissing.value || fileMissing.value) {
    pressFailed.value = true
    await nextTick()
    // The file input itself is hidden behind the dropzone, so focus lands on the button that opens it.
    if (versionMissing.value) versionInputEl.value?.focus()
    else dropzone.value?.focus()
    return
  }
  pressFailed.value = false
  uploading.value = true
  try {
    await store.create(version.value, selectedLocale.value, file.value!)
    uploadOpen.value = false
  } catch (error) {
    console.error('Upload failed', error)
  } finally {
    uploading.value = false
  }
}

async function viewTerms(documentId: string, fileName: string) {
  try {
    await openDocumentInNewTab(documentId, fileName)
  } catch (error) {
    console.error('Failed to view terms', error)
  }
}

async function setAsCurrent(id: string) {
  try {
    await store.setCurrent(id)
  } catch (error) {
    console.error('Failed to set current', error)
  }
}

const COLUMNS = 'grid grid-cols-[0.7fr_1.1fr_2fr_1fr_1fr_64px] gap-3'
</script>

<template>
  <section>
    <div
      v-if="store.loadError"
      data-testid="terms-load-error"
      class="mb-6 rounded-control bg-status-rejected-soft p-4 text-body text-status-rejected"
    >
      {{ errorMessage(t, te, store.loadError) }}
    </div>

    <div class="rounded-card border border-line bg-white">
      <div
        :class="COLUMNS"
        class="border-b border-line px-6 py-4 font-mono text-mono-table-header font-medium uppercase tracking-mono-sm text-ink-muted"
      >
        <span>{{ t('termsAndConditions.version') }}</span>
        <span>{{ t('termsAndConditions.language') }}</span>
        <span>{{ t('termsAndConditions.fileName') }}</span>
        <span>{{ t('termsAndConditions.createdAt') }}</span>
        <span>{{ t('termsAndConditions.statusColumn') }}</span>
        <span class="text-right">{{ t('termsAndConditions.actions') }}</span>
      </div>
      <div v-if="rows.length === 0" class="px-6 py-8 text-center text-body text-ink-muted">
        {{ t('termsAndConditions.list.empty') }}
      </div>
      <div
        v-for="tc in rows"
        :key="tc.id"
        :data-testid="`terms-row-${tc.id}`"
        :class="COLUMNS"
        class="relative items-center border-b border-line-soft px-6 py-4 last:border-b-0"
      >
        <span class="font-mono text-body text-ink">{{ tc.version }}</span>
        <span class="text-body text-ink">{{ languageLabel(tc.locale) }}</span>
        <button
          @click="viewTerms(tc.documentId!, tc.fileName!)"
          class="truncate text-left text-body font-medium text-accent hover:underline"
          :title="tc.fileName"
        >
          {{ tc.fileName }}
        </button>
        <span class="text-body text-ink-secondary">
          {{ tc.createdAt ? formatDate(tc.createdAt, locale) : '-' }}
        </span>
        <span>
          <span
            class="inline-flex items-center rounded-pill px-2 py-0.5 font-mono text-mono-chip font-medium uppercase"
            :class="tc.isCurrent ? 'bg-status-approved-soft text-status-approved' : 'bg-surface-muted text-ink-secondary'"
          >
            {{ tc.isCurrent ? t('termsAndConditions.isCurrent') : t('termsAndConditions.status.inactive') }}
          </span>
        </span>
        <div class="flex justify-end">
          <MoreActionsMenu
            v-if="!tc.isCurrent"
            variant="queue-row"
            :label="t('termsAndConditions.rowMenu', { version: tc.version, language: languageLabel(tc.locale) })"
            :trigger-testid="`terms-menu-${tc.id}`"
          >
            <MoreActionsItem :data-testid="`terms-set-current-${tc.id}`" @select="setAsCurrent(tc.id!)">
              {{ t('termsAndConditions.setCurrent') }}
            </MoreActionsItem>
          </MoreActionsMenu>
        </div>
      </div>
    </div>

    <!-- PrimeVue Dialog owns the modal-dialog contract (focus trap, Escape,
         mask-click and focus restore); this tab only toggles `visible`. -->
    <Dialog
      v-model:visible="uploadOpen"
      modal
      dismissable-mask
      append-to="self"
      :draggable="false"
      :show-header="false"
      data-testid="terms-upload-modal"
      class="w-full max-w-modal rounded-modal p-8 shadow-modal"
    >
      <h2 class="mb-5 text-modal-title font-bold tracking-title-soft text-ink">{{ t('termsAndConditions.upload') }}</h2>
      <div
        v-if="store.uploadError"
        class="mb-4 rounded-control bg-status-rejected-soft p-4 text-body text-status-rejected"
        data-testid="upload-error"
      >
        {{ t('termsAndConditions.uploadFailed') }}: {{ errorMessage(t, te, store.uploadError) }}
      </div>
      <form @submit.prevent="handleUpload" class="flex flex-col gap-4">
        <div class="grid grid-cols-2 gap-4">
          <label class="flex flex-col gap-1.5 text-meta font-medium text-ink">
            <span>{{ t('termsAndConditions.version') }}</span>
            <input
              ref="versionInputEl"
              v-model="version"
              type="text"
              data-testid="field-version"
              aria-required="true"
              :placeholder="t('termsAndConditions.versionPlaceholder')"
              class="h-(--control-h) rounded-control border border-line px-3 text-body focus:outline-accent"
            />
            <span
              v-if="pressFailed && versionMissing"
              data-testid="error-version"
              role="alert"
              class="text-note font-medium text-status-rejected"
            >
              {{ t('common.errors.fieldRequired') }}
            </span>
          </label>
          <label class="flex flex-col gap-1.5 text-meta font-medium text-ink">
            {{ t('termsAndConditions.locale') }}
            <select
              v-model="selectedLocale"
              class="h-(--control-h) rounded-control border border-line bg-white px-2 text-body focus:outline-accent"
            >
              <option v-for="language in LANGUAGES" :key="language.code" :value="language.code">
                {{ language.label }}
              </option>
            </select>
          </label>
        </div>
        <div class="flex flex-col gap-1.5">
          <span class="text-meta font-medium text-ink">{{ t('termsAndConditions.file') }}</span>
          <!-- The whole card takes a dropped PDF, also over a chosen file to replace it. -->
          <PdfDropzone
            ref="dropzone"
            v-model="file"
            :title="t('termsAndConditions.dropzone.title')"
            :missing="pressFailed"
          />
        </div>
        <div class="mt-2 flex justify-start gap-2.5">
          <button
            type="button"
            data-testid="terms-upload-cancel"
            class="h-(--control-h-md) cursor-pointer rounded-control border border-line-strong bg-white px-4 text-body font-medium"
            @click="uploadOpen = false"
          >
            {{ t('details.modal.cancel') }}
          </button>
          <button
            type="submit"
            data-testid="terms-upload-submit"
            :disabled="uploading"
            class="flex h-(--control-h-md) items-center gap-2 rounded-control bg-accent px-6 text-body font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg v-if="uploading" class="-ml-1 mr-2 h-4 w-4 animate-spin text-white" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            {{ uploading ? t('termsAndConditions.uploading') : t('termsAndConditions.submit') }}
          </button>
        </div>
      </form>
    </Dialog>
  </section>
</template>
