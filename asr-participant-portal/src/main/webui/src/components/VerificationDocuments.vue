<script setup lang="ts">
import { computed, ref, toRefs, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import CheckOutcomeIcon from '@/components/CheckOutcomeIcon.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import DocumentTypeTags from '@/components/DocumentTypeTags.vue'
import HoverTip from '@/components/HoverTip.vue'
import IdCopyExample from '@/components/IdCopyExample.vue'
import PdfDropzone from '@/components/PdfDropzone.vue'
import type { Evidence, IntakeCountry } from '@/data'
import { documentFileName } from '@/lib/documentName'
import { applicantDocumentTypes, type ProofKind } from '@/lib/documentTypes'
import { isFlaggedEvidence } from '@/lib/wizardVerification'
import {
  createVerificationDraft,
  documentScope,
  documentTags,
  type DocumentScope,
  type VerificationDraft,
} from '@/views/applicant/wizard/verificationDraft'

/**
 * The applicant's documents card: what the documents must show, a drop card that takes any number of PDFs, then one row per file on which the
 * applicant says what it IS (its type), can view it and can take it out again. What a document proves follows
 * from its type, so the applicant never sorts files into the register team's review steps.
 *
 * The tags and removals live in the wizard's {@link VerificationDraft}, so every step that shows the documents
 * shows the same files with the same types.
 */
const props = defineProps<{
  /** The documents on file; the ones the applicant removed are hidden here. */
  documents: readonly Evidence[]
  country: IntakeCountry
  /** The drop card disables: no identifier to upload against yet, or an upload is in flight. */
  disabled?: boolean
  /** Next was pressed with a document still untagged: each untagged row says so. */
  untaggedAttempted?: boolean
  /**
   * Which question this card answers. `organisation` (Step 1, when no register can vouch): only that the organisation
   * exists. `signatory` (Step 2): who signs and that they may. Each card lists only the files dropped on it.
   */
  scope?: DocumentScope
}>()

const emit = defineEmits<{ upload: [file: File] }>()

const dropzone = ref<InstanceType<typeof PdfDropzone> | null>(null)
defineExpose({ focus: () => dropzone.value?.focus() })

const { t } = useI18n()

const draft = defineModel<VerificationDraft>('verificationDraft', { default: createVerificationDraft })
const { tags, removed } = toRefs(draft.value)

const scope = computed<DocumentScope>(() => props.scope ?? 'signatory')
/**
 * What the card asks. Step 2 always asks the signer's ID copy; who may sign only when the register did not already
 * show it (it was down, or there is none, as in Germany).
 */
const kinds = computed<readonly ProofKind[]>(() => {
  if (scope.value === 'organisation') return ['organisation']
  return draft.value.registerVouched ? ['identity'] : ['identity', 'signingAuthority']
})
/** The lead names what the card asks: the organisation, the signer alone, or the signer and who may sign. */
const leadKey = computed(() =>
  scope.value === 'organisation' ? 'organisation' : kinds.value.includes('signingAuthority') ? 'signatory' : 'identity',
)

/**
 * A need's line. Step 2 only asks when the register could not confirm the organisation, so it names the document
 * that shows who may sign: the country's register extract.
 */
function needLabel(kind: ProofKind): string {
  if (scope.value !== 'signatory' || kind === 'identity') return t(`applicant.apply.verification.document.tagging.needs.${kind}`)
  const extract = applicantDocumentTypes(props.country).find((type) => type.id === 'register-extract')
  return extract
    ? t(`applicant.apply.verification.document.tagging.types.${extract.key}`)
    : t(`applicant.apply.verification.document.tagging.needs.${kind}`)
}

/** The types that prove something this card asks for. */
const types = computed(() =>
  applicantDocumentTypes(props.country).filter(
    (type) => type.proves.length === 0 || type.proves.some((kind) => kinds.value.includes(kind)),
  ),
)
const typeOptions = computed(() =>
  types.value.map((type) => ({
    id: type.id,
    label: t(`applicant.apply.verification.document.tagging.types.${type.key}`),
    tone: type.tone,
    icon: type.icon,
  })),
)
/** Every applicant type, for a Step 1 document in Step 2: it can take any tag there. */
const allTypeOptions = computed(() =>
  applicantDocumentTypes(props.country).map((type) => ({
    id: type.id,
    label: t(`applicant.apply.verification.document.tagging.types.${type.key}`),
    tone: type.tone,
    icon: type.icon,
  })),
)

/** A document's backing document id; an evidence row with no stored document has none. */
function documentId(document: Evidence): string {
  return (document.details as { documentId?: string } | undefined)?.documentId ?? ''
}

/** A row's stable key: the evidence id, else its stored document id. */
function keyOf(document: Evidence): string {
  return document.id ?? documentId(document)
}

/** A new document takes the scope of the card it was dropped on. */
watch(
  () => props.documents.map(keyOf),
  (keys) => {
    const uploading = draft.value.uploadingScope
    if (!uploading) return
    const fresh = keys.filter((key) => key && !(key in draft.value.scope))
    if (!fresh.length) return
    draft.value.scope = { ...draft.value.scope, ...Object.fromEntries(fresh.map((key) => [key, uploading])) }
    draft.value.uploadingScope = null
  },
)

function onAdd(file: File) {
  draft.value.uploadingScope = scope.value
  emit('upload', file)
}

const visible = computed(() =>
  props.documents.filter(
    (document) => !removed.value.has(keyOf(document)) && documentScope(draft.value, keyOf(document)) === scope.value,
  ),
)

/**
 * Step 2 also lists what was uploaded in Step 1, so the applicant does not wonder where those files went. It is the
 * same document: a new tag or a delete here changes it in Step 1 too.
 */
const earlier = computed(() =>
  scope.value === 'signatory'
    ? props.documents.filter(
        (document) => !removed.value.has(keyOf(document)) && documentScope(draft.value, keyOf(document)) === 'organisation',
      )
    : [],
)
const earlierKeys = computed(() => new Set(earlier.value.map(keyOf)))
function isEarlier(document: Evidence): boolean {
  return earlierKeys.value.has(keyOf(document))
}
/** This card's own files on top, then Step 1's. */
const rows = computed(() => [...visible.value, ...earlier.value])

function earlierTagsOf(document: Evidence): string[] {
  return documentTags(draft.value, keyOf(document), document, allTypeOptions.value.map((type) => type.id))
}

function tagsOf(document: Evidence): string[] {
  if (isEarlier(document)) return earlierTagsOf(document)
  return documentTags(draft.value, keyOf(document), document, types.value.map((type) => type.id))
}
function setTags(document: Evidence, ids: string[]) {
  tags.value = { ...tags.value, [keyOf(document)]: ids }
}

/** What a document proves, from its types; empty until it is tagged, and for "Other". */
function provesOf(document: Evidence): readonly ProofKind[] {
  const picked = tagsOf(document)
  return [...new Set(types.value.filter((type) => picked.includes(type.id)).flatMap((type) => type.proves))]
}

/** What a Step 1 document proves, from the tag it was given there. */
function earlierProvesOf(document: Evidence): readonly ProofKind[] {
  const picked = earlierTagsOf(document)
  return applicantDocumentTypes(props.country)
    .filter((type) => picked.includes(type.id))
    .flatMap((type) => type.proves)
}

/** A proof is shown once any tagged document's type proves it, a Step 1 document included (a KvK extract there counts here). */
function isShown(kind: ProofKind): boolean {
  return (
    visible.value.some((document) => provesOf(document).includes(kind)) ||
    earlier.value.some((document) => earlierProvesOf(document).includes(kind))
  )
}

/** Every line the card asks has a tagged document: the needs box turns green. */
const allShown = computed(() => kinds.value.every(isShown))

function documentName(document: Evidence): string {
  return documentFileName(document) ?? t('applicant.apply.verification.document.unnamed')
}

const previewDocument = ref<Evidence | null>(null)

/**
 * Removed documents, hidden on the screen. MOCK DESIGN: uploads are append-only today; deleting an upload before
 * the request is sent is a backend ask.
 */
const removing = ref<Evidence | null>(null)
function confirmRemove() {
  if (removing.value) removed.value = new Set([...removed.value, keyOf(removing.value)])
  removing.value = null
}
</script>

<template>
  <div class="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 desktop:p-6">
    <div>
      <h2 class="text-panel-title font-semibold text-ink">
        {{ t('applicant.apply.verification.document.tagging.title') }}
      </h2>
      <p class="mt-1 text-body-sm text-ink-secondary">
        {{ t(`applicant.apply.verification.document.tagging.lead.${leadKey}`) }}
        <!-- The ID copy covers the citizen service number and document number; how, on hover or keyboard focus. -->
        <button
          v-if="kinds.includes('identity')"
          type="button"
          data-testid="signatory-identity-how"
          class="group/tip relative cursor-help font-medium text-accent underline underline-offset-2 hover:text-accent-dark focus-visible:outline-2 focus-visible:outline-accent"
        >
          {{ t('applicant.apply.verification.signatory.identity.how') }}
          <HoverTip wrap>
            <IdCopyExample
              class="mb-1.5 w-60"
              :bsn-label="t('applicant.apply.verification.signatory.identity.exampleBsn')"
              :strip-label="t('applicant.apply.verification.signatory.identity.exampleStrip')"
            />
            {{ t('applicant.apply.verification.signatory.identity.howText') }}
          </HoverTip>
        </button>
      </p>
    </div>

    <!-- What the documents must show. A tagged document marks its line as "document added"; once every line has one,
         the box turns green, as the eHerkenning card does on a match: this card is answered. -->
    <div
      data-testid="evidence-needs"
      :data-complete="allShown"
      class="rounded-control border px-4 py-3"
      :class="allShown ? 'border-status-approved bg-status-approved-soft' : 'border-line bg-canvas'"
    >
      <p class="text-label font-semibold" :class="allShown ? 'text-status-approved' : 'text-ink-secondary'">
        {{ t('applicant.apply.verification.document.tagging.needsTitle') }}
      </p>
      <ul class="mt-2 grid gap-1.5">
        <li
          v-for="kind in kinds"
          :key="kind"
          data-testid="evidence-need"
          :data-shown="isShown(kind)"
          class="flex items-center gap-2 text-body-sm"
          :class="isShown(kind) ? 'text-ink' : 'text-ink-secondary'"
        >
          <span
            v-if="isShown(kind)"
            class="flex size-4.5 shrink-0 items-center justify-center rounded-full"
            :class="allShown ? 'bg-white text-status-approved' : 'bg-accent-soft text-accent'"
            aria-hidden="true"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" />
            </svg>
          </span>
          <CheckOutcomeIcon v-else outcome="PENDING" />
          <span>{{ needLabel(kind) }}</span>
          <span :class="isShown(kind) ? 'text-ink-muted' : 'sr-only'">
            · {{ t(`applicant.apply.verification.document.tagging.${isShown(kind) ? 'covered' : 'notCovered'}`) }}
          </span>
        </li>
      </ul>
    </div>

    <PdfDropzone
      ref="dropzone"
      multiple
      testid-prefix="evidence"
      :title="t('applicant.apply.verification.document.tagging.dropTitle')"
      :hint="t('applicant.apply.verification.document.tagging.hint')"
      :drop-here="t('applicant.apply.verification.document.tagging.dropHere')"
      :choose-label="t('applicant.apply.verification.document.tagging.choose')"
      :disabled="disabled"
      @add="onAdd"
    />

    <!-- One list under the drop card: this card's own uploads first, then what Step 1 took. A Step 1 row works like
         any other: it is the same document, so a new tag or a delete here changes it in Step 1 too. -->
    <ul
      v-if="earlier.length || visible.length"
      data-testid="evidence-uploaded"
      :aria-label="t('applicant.apply.verification.document.tagging.listLabel')"
      class="grid gap-2"
    >
      <li
        v-for="document in rows"
        :key="keyOf(document)"
        :data-testid="isEarlier(document) ? 'evidence-earlier-row' : 'evidence-row'"
        :data-evidence-id="document.id"
        :data-untagged="tagsOf(document).length === 0"
        class="flex items-center gap-3 rounded-control border p-3"
        :class="isFlaggedEvidence(document) ? 'border-status-review/40 bg-status-review-soft' : 'border-line bg-canvas'"
      >
        <div class="min-w-0 flex-1">
          <div class="flex min-w-0 items-center gap-2">
            <span data-testid="evidence-document" class="min-w-0 truncate text-body font-semibold text-ink" :title="documentName(document)">
              {{ documentName(document) }}
            </span>
          </div>
          <!-- What the document is: one click per type; what it proves follows from the types. -->
          <div class="mt-2">
            <p class="mb-1.5 flex items-center gap-1 text-label font-medium text-ink-secondary">
              {{ t('applicant.apply.verification.document.tagging.typeLabel') }}
              <!-- Why the applicant tags at all, on hover or keyboard focus. -->
              <button
                type="button"
                data-testid="evidence-type-why"
                class="group/tip relative grid h-5 w-5 cursor-help place-items-center rounded-full text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                :aria-label="t('applicant.apply.verification.document.tagging.why')"
              >
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.75" r="1.1" fill="currentColor" stroke="none" />
                </svg>
                <HoverTip wrap>{{ t('applicant.apply.verification.document.tagging.why') }}</HoverTip>
              </button>
            </p>
            <!-- As narrow as the 1974 document viewer's tag block: the tags wrap instead of running the row's width. -->
            <DocumentTypeTags
              class="max-w-lg"
              :model-value="tagsOf(document)"
              :options="isEarlier(document) ? allTypeOptions : typeOptions"
              :invalid="untaggedAttempted && tagsOf(document).length === 0"
              :aria-label="t('applicant.apply.verification.document.tagging.typeLabel')"
              testid="evidence-type"
              @update:model-value="(ids: string[]) => setTags(document, ids)"
            />
            <p
              v-if="untaggedAttempted && tagsOf(document).length === 0"
              data-testid="evidence-type-missing"
              class="mt-2 text-label text-status-rejected"
            >
              {{ t('applicant.apply.verification.document.tagging.typeMissing') }}
            </p>
          </div>
        </div>

        <!-- View the file before sending it, and take it out again: the same two buttons as a chosen file in the
             drop card. -->
        <div class="flex shrink-0 items-center gap-2">
          <button
            v-if="documentId(document) !== ''"
            type="button"
            data-testid="evidence-view"
            class="grid size-(--control-h) cursor-pointer place-items-center rounded-control border border-line bg-white text-ink hover:bg-canvas"
            :aria-label="t('applicant.apply.verification.document.tagging.view', { fileName: documentName(document) })"
            :title="t('applicant.apply.verification.document.tagging.view', { fileName: documentName(document) })"
            @click="previewDocument = document"
          >
            <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
            </svg>
          </button>
          <button
            type="button"
            data-testid="evidence-remove"
            class="grid size-(--control-h) cursor-pointer place-items-center rounded-control border border-line bg-white text-ink hover:border-status-rejected/40 hover:bg-status-rejected-soft hover:text-status-rejected"
            :aria-label="t('applicant.apply.verification.document.tagging.remove', { fileName: documentName(document) })"
            :title="t('applicant.apply.verification.document.tagging.remove', { fileName: documentName(document) })"
            @click="removing = document"
          >
            <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
            </svg>
          </button>
        </div>
      </li>
    </ul>

    <ConfirmModal
      :visible="removing !== null"
      action="delete"
      :title="t('applicant.apply.verification.document.tagging.removeTitle')"
      :description="
        t(
          removing && isEarlier(removing)
            ? 'applicant.apply.verification.document.tagging.removeTextEarlier'
            : 'applicant.apply.verification.document.tagging.removeText',
          { fileName: removing ? documentName(removing) : '' },
        )
      "
      :confirm-label="t('applicant.apply.verification.document.tagging.removeConfirm')"
      :cancel-label="t('applicant.apply.verification.document.tagging.cancel')"
      @cancel="removing = null"
      @confirm="confirmRemove"
    />

    <DocumentPreviewModal
      v-if="previewDocument"
      :document-id="documentId(previewDocument)"
      :file-name="documentName(previewDocument)"
      @close="previewDocument = null"
    />
  </div>
</template>
