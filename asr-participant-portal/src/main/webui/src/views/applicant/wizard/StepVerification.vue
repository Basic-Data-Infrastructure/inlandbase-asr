<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { fullPageNavigate } from '@/lib/navigation'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import RegisterExtractUpload from '@/components/RegisterExtractUpload.vue'
import { PDF_MIME_TYPE, usePdfPicker } from '@/lib/pdfPicker'
import { documentFileName } from '@/lib/documentName'
import { isFlaggedEvidence } from '@/lib/wizardVerification'
import type { Evidence, IntakeCountry } from '@/data'

/**
 * Wizard Step 2 "Verification" (COMP-262, prototype frame m_eherk). Offers the
 * two verification paths D4/D6 define and renders the step-up outcome on return:
 *
 *   - eHerkenning — a FULL-PAGE navigation to the BFF one-shot step-up start
 *     path (`/link/{id}`, COMP-261). It must leave the SPA so the OIDC idp_link
 *     dance owns the page; a fetch/XHR could not follow the Keycloak redirects.
 *     On return the BFF 302s back to Step 2 with `stepup=matched|mismatch|
 *     abandoned|insufficient-assurance|missing-kvk`, which the parent passes in as {@link stepUpOutcome}.
 *   - document upload — the volmacht/manual-review branch: the applicant picks a
 *     file and the parent posts it to the existing evidence endpoint (emitted
 *     as `upload`), after which the request reports a document on file.
 *
 * The two paths are option tiles (eHerkenning marked RECOMMENDED) and one panel
 * shows at a time, but both stay reachable in EVERY state (COMP-329): a step-up
 * match does not retire the upload path, and uploaded documents do not retire
 * the step-up — an applicant may verify with eHerkenning AND still attach
 * documents, in either order, as many as the review needs. Uploads are append-only, so the card lists
 * what is already on file and keeps offering "upload another".
 *
 * Verification is this step's completeness, so it gates Step 3 and Submit
 * (TDR-CORE-0057): advancing requires either an eHerkenning match or an unflagged
 * uploaded verification document. Next stays enabled while unverified: pressed
 * then, it says what is missing and moves focus to the verification options,
 * instead of sitting there greyed out with nothing to act on.
 *
 * The eHerkenning path is offered only for NL onboarding, where the broker
 * federation exists; every other country (`country !== 'NL'`) drops the
 * eHerkenning card and document upload is the sole path.
 *
 * A BE request with a KBO number also gets a register-extract upload aimed at
 * that identifier (emitted as `uploadRegisterExtract`). It evidences the
 * register entry, not the applicant, so it never counts towards `verified`.
 */
const props = defineProps<{
  requestId: string
  /** The onboarding's country; gates the eHerkenning path (NL only). */
  country: IntakeCountry
  /** The organisation's legal name, named in the could-not-match return. */
  organisation?: string
  /** The identifier a document is uploaded against; the upload control hides without it. */
  identifierId?: string
  /** The step-up result the BFF returned, read from the route query by the parent. */
  stepUpOutcome?: string
  /** The request itself carries a matched eHerkenning verification; the address parameter alone never says so. */
  matched?: boolean
  /** eHerkenning assurance level (EHx) to show on a match, when the backend reports one. */
  assuranceLevel?: string
  /** The verification documents already uploaded against the request (Document evidences). */
  documents?: Evidence[]
  /** A save/upload round-trip is in flight; the upload control disables. */
  uploading?: boolean
  /** Whether verification is on file (eHerkenning match or uploaded document), letting Next advance (TDR-CORE-0057). */
  verified?: boolean
  /** Say that verification comes before the terms can be signed again (a sent-back applicant arriving from the terms line). */
  verifyFirst?: boolean
  /** The KBO identifier a register extract is uploaded against; the register-extract card hides without it. */
  registerExtractIdentifierId?: string
  /** The register extracts already uploaded against the request. */
  registerExtracts?: Evidence[]
}>()

const emit = defineEmits<{
  next: []
  previous: []
  upload: [file: File]
  uploadRegisterExtract: [file: File]
}>()

const { t } = useI18n()

/** Full-page navigation to the BFF step-up start for THIS request (COMP-261). */
function startStepUp() {
  fullPageNavigate(`/link/${props.requestId}`)
}

/** The documents on file, newest last; empty until the applicant uploads one. */
const documents = computed(() => props.documents ?? [])

const { fileInput, selectedFile, invalidFileName, onFileChange, clearSelection } = usePdfPicker(
  () => documents.value.length,
)

function uploadDocument() {
  if (selectedFile.value) emit('upload', selectedFile.value)
}

/** A document's own file name, falling back to a generic label if none was stored. */
function documentName(document: Evidence): string {
  return documentFileName(document) ?? t('applicant.apply.verification.document.unnamed')
}

/**
 * Documents on file are previewable in place rather than only ever downloaded.
 * `details.documentId` is where the upload response and the read-back path both carry the
 * backing document id; the evidence's own id addresses a different resource (the evidence row
 * itself, not its document) and is never a legal substitute — an evidence row with no stored
 * document has no `documentId` at all, and {@link hasDocument} below is what gates the preview
 * action on that.
 */
const previewDocument = ref<Evidence | null>(null)

function documentId(document: Evidence): string {
  return (document.details as { documentId?: string } | undefined)?.documentId ?? ''
}

/** Whether this document row has a stored document id to preview at all. */
function hasDocument(document: Evidence): boolean {
  return documentId(document) !== ''
}

function openPreview(document: Evidence) {
  previewDocument.value = document
}

function closePreview() {
  previewDocument.value = null
}

/** Why the Upload button cannot act yet — shown instead of an unexplained grey button. */
const uploadHint = computed(() => {
  if (!props.identifierId) return t('applicant.apply.verification.document.noIdentifier')
  if (!selectedFile.value) return t('applicant.apply.verification.document.chooseFirst')
  return ''
})

/** The inline error for the last rejected non-PDF selection, naming the file. */
const invalidFileError = computed(() =>
  invalidFileName.value
    ? t('applicant.apply.verification.document.invalidFile', { fileName: invalidFileName.value })
    : '',
)

/** eHerkenning is only wired up for NL onboarding. */
const showEherkenning = computed(() => props.country === 'NL')

/** Upload guidance per country; only NL's mentions eHerkenning, matching {@link showEherkenning}. */
const DOCUMENT_DESCRIPTION_KEY: Record<IntakeCountry, string> = {
  NL: 'applicant.apply.verification.document.description.nl',
  BE: 'applicant.apply.verification.document.description.be',
  DE: 'applicant.apply.verification.document.description.de',
}
const documentDescription = computed(() => t(DOCUMENT_DESCRIPTION_KEY[props.country]))

/** Whether Next was pressed without verification; the message shows from then until verified. */
const nextAttempted = ref(false)
const verificationOptions = ref<HTMLElement | null>(null)

async function onNext() {
  if (props.verified) {
    nextAttempted.value = false
    emit('next')
    return
  }
  nextAttempted.value = true
  await nextTick()
  verificationOptions.value?.focus()
}

/** The path whose panel is open; eHerkenning (the recommended one) first where it exists. */
const method = ref<'eherkenning' | 'document'>('eherkenning')
const activeMethod = computed(() => (showEherkenning.value ? method.value : 'document'))

const organisationName = computed(
  () => props.organisation?.trim() || t('applicant.apply.verification.yourOrganisation'),
)

const tileOrder = ['eherkenning', 'document'] as const
const tiles = ref<HTMLElement | null>(null)

/**
 * Arrow keys move the radiogroup's selection and focus, wrapping at the ends;
 * only the selected tile is a tab stop (roving tabindex).
 */
async function onTilesKeydown(event: KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
  if (step === undefined) return
  event.preventDefault()
  const next = tileOrder[(tileOrder.indexOf(activeMethod.value) + step + tileOrder.length) % tileOrder.length]
  method.value = next
  await nextTick()
  tiles.value?.querySelector<HTMLElement>(`[data-method="${next}"]`)?.focus()
}

const mismatch = computed(() => props.stepUpOutcome === 'mismatch')
const insufficientAssurance = computed(() => props.stepUpOutcome === 'insufficient-assurance')
const missingKvk = computed(() => props.stepUpOutcome === 'missing-kvk')
const abandoned = computed(() => props.stepUpOutcome === 'abandoned')
</script>

<template>
  <section data-testid="step-verification">
    <p
      v-if="verifyFirst && !verified"
      data-testid="verify-first-note"
      class="mb-6 rounded-[12px] border border-status-review/40 bg-status-review-soft px-4 py-3 text-[13.5px] text-ink"
    >
      {{ t('applicant.apply.verification.verifyFirst') }}
    </p>

    <!-- A successful step-up: the KvK-number-confirmed state, carrying the EHx level. -->
    <div
      v-if="matched"
      data-testid="stepup-matched"
      class="mb-6 rounded-card border border-status-approved-soft bg-status-approved-soft p-6"
    >
      <h2 class="text-panel-title font-semibold text-status-approved">
        {{ t('applicant.apply.verification.outcome.matched.title') }}
      </h2>
      <p v-if="assuranceLevel" class="mt-1 text-body-sm text-ink-secondary">
        {{ t('applicant.apply.verification.outcome.matched.detail', { level: assuranceLevel }) }}
      </p>
    </div>

    <!-- A flagged step-up: the details did not match this registration. -->
    <div
      v-if="mismatch"
      data-testid="stepup-mismatch"
      class="mb-6 rounded-card border border-status-rejected-soft bg-status-rejected-soft p-6"
    >
      <h2 class="text-panel-title font-semibold text-status-rejected">
        {{ t('applicant.apply.verification.outcome.mismatch.title', { org: organisationName }) }}
      </h2>
      <p class="mt-1 text-body-sm text-ink-secondary">
        {{ t('applicant.apply.verification.outcome.mismatch.detail', { org: organisationName }) }}
      </p>
    </div>

    <!-- A refused step-up: the eHerkenning account's assurance level is below substantial. No retry:
         while the broker's SSO session is still alive, a retry can silently re-link the same level-2
         account. -->
    <div
      v-if="insufficientAssurance"
      data-testid="stepup-insufficient-assurance"
      class="mb-6 rounded-card border border-status-rejected-soft bg-status-rejected-soft p-6"
    >
      <h2 class="text-panel-title font-semibold text-status-rejected">
        {{ t('applicant.apply.verification.outcome.insufficientAssurance.title') }}
      </h2>
      <p class="mt-1 text-body-sm text-ink-secondary">
        {{ t('applicant.apply.verification.outcome.insufficientAssurance.detail') }}
      </p>
    </div>

    <!-- A refused step-up: the verified round carried no KvK number, so there was nothing to match. Worded and
         styled as a mismatch, and with no retry for the same reason as the assurance refusal. -->
    <div
      v-if="missingKvk"
      data-testid="stepup-missing-kvk"
      class="mb-6 rounded-card border border-status-rejected-soft bg-status-rejected-soft p-6"
    >
      <h2 class="text-panel-title font-semibold text-status-rejected">
        {{ t('applicant.apply.verification.outcome.mismatch.title', { org: organisationName }) }}
      </h2>
      <p class="mt-1 text-body-sm text-ink-secondary">
        {{ t('applicant.apply.verification.outcome.mismatch.detail', { org: organisationName }) }}
      </p>
    </div>

    <!-- An abandoned step-up: offer a straight retry back into the /link flow. -->
    <div
      v-if="abandoned"
      data-testid="stepup-abandoned"
      class="mb-6 rounded-card border border-line-strong bg-surface p-6"
    >
      <h2 class="text-panel-title font-semibold text-ink">
        {{ t('applicant.apply.verification.outcome.abandoned.title') }}
      </h2>
      <p class="mb-4 mt-1 text-body-sm text-ink-secondary">
        {{ t('applicant.apply.verification.outcome.abandoned.detail') }}
      </p>
      <button
        type="button"
        data-testid="stepup-retry"
        class="h-[40px] rounded-[9px] border border-line-strong px-[18px] text-[13.5px] font-medium text-ink"
        @click="startStepUp"
      >
        {{ t('applicant.apply.verification.outcome.abandoned.retry') }}
      </button>
    </div>

    <!-- Both paths stay reachable: a match never retires the upload path, and a
         document on file never retires the step-up (COMP-329). Two option tiles
         choose which panel shows (NL only: elsewhere upload is the sole path). -->
    <div
      v-if="showEherkenning"
      role="radiogroup"
      :aria-label="t('applicant.apply.verification.lead')"
      ref="tiles"
      data-testid="verification-tiles"
      class="mb-4 grid gap-4 desktop:grid-cols-2"
      @keydown="onTilesKeydown"
    >
      <button
        v-for="tile in ['eherkenning', 'document'] as const"
        :key="tile"
        type="button"
        role="radio"
        data-testid="verification-tile"
        :data-method="tile"
        :aria-checked="activeMethod === tile ? 'true' : 'false'"
        :tabindex="activeMethod === tile ? 0 : -1"
        class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 rounded-[14px] border p-5 text-left"
        :class="
          activeMethod === tile ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong'
        "
        @click="method = tile"
      >
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-icon bg-accent-soft text-accent mb-1">
          <template v-if="tile === 'eherkenning'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg></template>
          <template v-else><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" /><path d="M14 3v5h5" /><path d="M12 17v-5" /><path d="M9.5 14.5L12 12l2.5 2.5" /></svg></template>
        </span>
        <span
          v-if="tile === 'eherkenning'"
          data-testid="verification-recommended"
          class="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-[10.5px] font-semibold tracking-wide text-accent"
        >
          {{ t('applicant.apply.verification.tiles.recommended') }}
        </span>
        <span class="w-full text-[15px] font-semibold text-ink">
          {{ t(`applicant.apply.verification.tiles.${tile}.title`) }}
        </span>
        <span class="w-full text-[13px] text-ink-secondary">
          {{ t(`applicant.apply.verification.tiles.${tile}.text`) }}
        </span>
      </button>
    </div>

    <!-- The open panel. Named so focus can move here when Next is pressed unverified. -->
    <div
      ref="verificationOptions"
      tabindex="-1"
      data-testid="verification-cards"
      class="grid gap-4 focus:outline-none"
    >
      <!-- Path 1: eHerkenning full-page step-up (NL only). -->
      <div
        v-if="showEherkenning"
        v-show="activeMethod === 'eherkenning'"
        data-testid="verification-eherkenning"
        class="flex flex-col items-center rounded-[14px] border border-line bg-surface p-6 text-center"
      >
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-icon bg-accent-soft text-accent mb-3">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg>
        </span>
        <h2 class="text-[15px] font-semibold text-ink">
          {{ t('applicant.apply.verification.eherkenning.title') }}
        </h2>
        <p class="mb-5 mt-1 flex-1 text-[13px] text-ink-secondary">
          {{
            matched
              ? t('applicant.apply.verification.eherkenning.descriptionAgain')
              : t('applicant.apply.verification.eherkenning.description')
          }}
        </p>
        <button
          type="button"
          data-testid="eherkenning-start"
          class="h-[44px] rounded-[9px] border border-line-strong bg-white px-[22px] text-[14px] font-semibold text-ink"
          @click="startStepUp"
        >
          {{
            matched
              ? t('applicant.apply.verification.eherkenning.again')
              : t('applicant.apply.verification.eherkenning.start')
          }}
        </button>
      </div>

      <!-- Path 2: document upload (volmacht / manual review) — append-only, so
           what is on file is listed and another upload is always offered. -->
      <div
        v-show="activeMethod === 'document'"
        data-testid="verification-document"
        class="flex flex-col rounded-[14px] border border-line bg-surface p-6"
      >
        <h2 class="text-[15px] font-semibold text-ink">
          {{ t('applicant.apply.verification.document.title') }}
        </h2>
        <p class="mb-3 mt-1 text-[13px] text-ink-secondary">
          {{ documentDescription }}
        </p>
        <!-- Recency + volmacht-applicability guidance, and the template download
             (COMP-427). Additive only — the eHerkenning/upload choice above is
             untouched. -->
        <div
          data-testid="evidence-guidance"
          class="mb-5 rounded-[10px] border border-line bg-canvas px-4 py-3 text-[12.5px] text-ink-secondary"
        >
          <p>{{ t('applicant.apply.verification.document.guidance.recency') }}</p>
          <p class="mt-1">
            {{ t('applicant.apply.verification.document.guidance.volmachtCondition') }}
          </p>
          <!-- The linked file is a PLACEHOLDER (its own text says so) -- download
               mechanics are done, but nobody has supplied the real,
               legally-reviewed volmacht template yet. Do not treat this link as
               done-for-production until that template replaces the placeholder
               at public/templates/volmacht-template.pdf (COMP-427). -->
          <a
            data-testid="evidence-volmacht-template"
            href="/templates/volmacht-template.pdf"
            download
            class="mt-2 inline-block font-medium text-accent underline"
          >
            {{ t('applicant.apply.verification.document.guidance.downloadTemplate') }}
          </a>
        </div>
        <div
          v-if="documents.length"
          data-testid="evidence-uploaded"
          class="mb-4 rounded-[10px] border border-status-approved-soft bg-status-approved-soft px-4 py-3 text-[13px] text-status-approved"
        >
          <p>{{ t('applicant.apply.verification.document.uploaded', documents.length) }}</p>
          <ul class="mt-2 list-disc pl-4">
            <li
              v-for="(document, index) in documents"
              :key="document.id ?? index"
              class="flex items-center gap-2"
              :class="{
                'rounded-[8px] border border-status-review/40 bg-status-review-soft px-2 py-1':
                  isFlaggedEvidence(document),
              }"
            >
              <button
                v-if="hasDocument(document)"
                type="button"
                data-testid="evidence-document"
                class="cursor-pointer text-left underline underline-offset-2"
                @click="openPreview(document)"
              >
                {{ documentName(document) }}
              </button>
              <span v-else data-testid="evidence-document" class="text-left">
                {{ documentName(document) }}
              </span>
              <span
                v-if="isFlaggedEvidence(document)"
                data-testid="evidence-document-flag"
                class="rounded-full border border-status-review/40 bg-status-review-soft px-2 py-0.5 text-[11.5px] font-medium text-status-review"
              >
                {{ t('applicant.apply.verification.document.needsReplacing') }}
              </span>
            </li>
          </ul>
        </div>
        <!-- The native file input is never the visible control: a bare
             "no file chosen" row does not read as something to click. The button
             below drives it, matching the bulk-upload picker. -->
        <input
          ref="fileInput"
          data-testid="evidence-file"
          type="file"
          :accept="PDF_MIME_TYPE"
          class="hidden"
          @change="onFileChange"
        />
        <button
          type="button"
          data-testid="evidence-choose"
          class="mb-3 inline-flex h-[40px] cursor-pointer items-center gap-[9px] self-start rounded-[9px] border border-line-strong bg-white px-[18px] text-[13.5px] font-semibold text-ink"
          @click="fileInput?.click()"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
          </svg>
          {{
            documents.length
              ? t('applicant.apply.verification.document.chooseAnother')
              : t('applicant.apply.verification.document.choose')
          }}
        </button>
        <!-- Static format/size guidance, shown alongside the contextual hint below
             in every state (COMP-1020) — not a substitute for it. -->
        <p data-testid="evidence-hint-static" class="mb-2 text-[12.5px] text-ink-secondary">
          {{ t('applicant.apply.verification.document.hintStatic') }}
        </p>
        <!-- A rejected non-PDF selection (COMP-1020): names the file and blocks
             it from ever reaching `selectedFile`. -->
        <p
          v-if="invalidFileError"
          data-testid="evidence-file-error"
          class="mb-2 text-[12.5px] text-status-rejected"
        >
          {{ invalidFileError }}
        </p>
        <!-- The chosen-but-not-yet-uploaded file, so it is obvious what Upload will send. -->
        <div
          v-if="selectedFile"
          data-testid="evidence-selected"
          class="mb-3 flex items-center justify-between gap-3 rounded-[10px] border border-line-strong bg-canvas px-[14px] py-[10px] text-[13px] text-ink"
        >
          <span class="truncate">{{ selectedFile.name }}</span>
          <button
            type="button"
            data-testid="evidence-clear"
            class="shrink-0 cursor-pointer text-[12.5px] font-medium text-ink-secondary underline"
            @click="clearSelection"
          >
            {{ t('applicant.apply.verification.document.remove') }}
          </button>
        </div>
        <button
          type="button"
          data-testid="evidence-upload"
          :disabled="!identifierId || !selectedFile || uploading"
          class="h-[44px] cursor-pointer rounded-[9px] bg-accent px-[22px] text-[14px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          @click="uploadDocument"
        >
          {{
            uploading
              ? t('applicant.apply.verification.document.uploading')
              : t('applicant.apply.verification.document.upload')
          }}
        </button>
        <!-- Say WHY the button cannot act yet; a bare greyed-out button reads as broken. -->
        <p
          v-if="uploadHint"
          data-testid="evidence-upload-hint"
          class="mt-2 text-[12.5px] text-ink-secondary"
        >
          {{ uploadHint }}
        </p>
      </div>
    </div>

    <RegisterExtractUpload
      v-if="registerExtractIdentifierId"
      class="mt-4"
      :documents="registerExtracts"
      :uploading="uploading"
      @upload="(file) => emit('uploadRegisterExtract', file)"
    />

    <div class="mt-6 flex flex-col gap-2">
      <div class="flex justify-between">
        <button
          type="button"
          data-testid="wizard-prev"
          class="h-[44px] rounded-[9px] border border-line-strong px-[22px] text-[14px] font-medium text-ink"
          @click="emit('previous')"
        >
          {{ t('applicant.apply.previous') }}
        </button>
        <button
          type="button"
          data-testid="wizard-next"
          class="h-[44px] rounded-[9px] bg-accent px-[22px] text-[14px] font-semibold text-white"
          @click="onNext"
        >
          {{ t('applicant.apply.next') }}
        </button>
      </div>
      <p
        v-if="nextAttempted && !props.verified"
        data-testid="wizard-verification-required-hint"
        role="alert"
        class="self-end text-[12.5px] text-status-rejected"
      >
        {{ t('applicant.apply.verification.verificationRequiredHint') }}
      </p>
    </div>

    <DocumentPreviewModal
      v-if="previewDocument"
      :document-id="documentId(previewDocument)"
      :file-name="documentName(previewDocument)"
      @close="closePreview"
    />
  </section>
</template>
