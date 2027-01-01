<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { useContactEmail } from './useContactEmail'

import { ApiError, onboardingDataSource, type Evidence } from '@/data'
import { openDocumentPreview, type DocumentPreviewHandle } from '@/lib/documentAccess'
import ControlButton from '@/components/ControlButton.vue'
import DocumentTypeTags from '@/components/DocumentTypeTags.vue'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import DocumentTile from '@/components/DocumentTile.vue'
import TonePill from '@/components/TonePill.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import { useToasts } from '@/composables/useToasts'
import { reviewDocumentMeta } from '@/lib/reviewDocument'
import { applicantDocumentTypes } from '@/lib/documentTypes'
import { documentTags, type VerificationDraft } from './verificationDraft'
import type { IntakeCountry } from '@/data'

import type { WizardForm } from './wizardForm'

/**
 * Wizard Step 3 "Complete your application" (TDR-CORE-0057).
 * Shows a read-only review summary of the details entered in Step 1 and Step 2.
 * All fields are read-only; editing is performed by following the "Edit" links
 * back to Step 1 or Step 2. Terms & conditions acceptance is the only interactive
 * control here before final Submit.
 */
const form = defineModel<WizardForm>('form', { required: true })

const props = defineProps<{
  registryId: string
  country: string
  saving: boolean
  documents?: Evidence[]
  verificationDraft?: VerificationDraft
  intakeCountry?: IntakeCountry
  assuranceLevel?: string | null
  evidenceDetails?: { matched: boolean; assuranceLevel: string | null } | null
  /** The request is SentBack: the final action resubmits it instead of submitting it. */
  resubmitting?: boolean
  /** The review rejected the terms & conditions signature, so it must be given again. */
  termsRejected?: boolean
  /** A newer terms version became current after the applicant signed, so it must be signed again. */
  termsChanged?: boolean
  /** The terms & conditions version the request's stored acceptance signed, if it has one. */
  signedTermsVersion?: string
  /** The viewer is the invited signatory: the requestor's own details are not in their summary. */
  /** The requestor invited someone else to sign: the terms and Submit are the signatory's, so this step only finishes. */
  waitsForSignatory?: boolean
  asSignatory?: boolean
}>()

const termsAccepted = defineModel<boolean>('termsAccepted', { required: true })

const emit = defineEmits<{ submit: []; finish: []; previous: []; edit: [step: 1 | 2 | 3] }>()

const { t, locale } = useI18n()

const contactEmail = useContactEmail()

const formattedAddress = computed(() => {
  const line1 = [form.value.street, form.value.houseNumber, form.value.addition]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ')
  const line2 = [form.value.postalCode, form.value.city]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ')
  if (line1 && line2) return `${line1}, ${line2}`
  return line1 || line2 || ''
})

const isEherkenningMatched = computed(
  () => Boolean(props.evidenceDetails?.matched),
)


/** The kind the applicant gave a document on Step 2. */
const tagsOf = (doc: Evidence) =>
  documentTags(props.verificationDraft, documentKey(doc), doc, applicantDocumentTypes(props.intakeCountry ?? 'NL').map((type) => type.id))

/** The document open in the large view: a stored one by id, the ID copy from the applicant's own computer. */
const enlarged = ref<{ documentId?: string; file?: File; fileName: string } | null>(null)
const reviewDocuments = computed(() => (props.documents ?? []).filter((doc) => !props.verificationDraft?.removed.has(documentKey(doc))))
const hasDocuments = computed(() => reviewDocuments.value.length > 0)
const isUploadPath = computed(() => props.verificationDraft && (props.intakeCountry !== 'NL' || props.verificationDraft.method === 'document'))
const typeOptions = computed(() => applicantDocumentTypes(props.intakeCountry ?? 'NL').map((type) => ({
  id: type.id,
  label: t(`applicant.apply.verification.document.tagging.types.${type.key}`),
  tone: type.tone,
})))

function documentKey(document: Evidence): string {
  return document.id ?? (document.details as { documentId?: string } | undefined)?.documentId ?? ''
}

function storedDocumentId(document: Evidence): string | undefined {
  return (document.details as { documentId?: string } | undefined)?.documentId
}

function documentName(document: Evidence): string {
  const fileName = (document.details as { fileName?: string } | undefined)?.fileName
  return fileName ?? t('applicant.apply.verification.document.unnamed')
}

/**
 * Whether Submit needs an explicit terms acceptance at all (COMP-596 gated
 * Submit on `termsAccepted`, but that assumed a current version always
 * exists to accept — an environment that has published none, e.g. `%test`
 * with no seeded Terms and Conditions, would otherwise leave Submit
 * permanently disabled with no control able to ever set `termsAccepted`).
 * Resolved once on mount from the same lookup {@link viewTerms} uses: a 404
 * (no current version published) means there is nothing to accept, so
 * Submit is never gated on it. Already-accepted requests (`termsAccepted`
 * already true from a prior submission) skip the check entirely.
 */
const termsRequired = ref(true)
/** The current terms version, so signing from the card (without opening the reader) still names it. */
const currentTermsVersion = ref<string | null>(null)

onMounted(async () => {
  if (termsAccepted.value) return
  try {
    const current = await onboardingDataSource.getCurrentTerms(locale.value)
    termsRequired.value = !!current?.documentId
    currentTermsVersion.value = current?.version ?? null
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      termsRequired.value = false
    }
    // Any other failure (network, 5xx, ...) leaves termsRequired at its
    // conservative default of true, unchanged from COMP-596's behaviour.
  }
})

const toasts = useToasts()
/** Submit was pressed before the terms were signed: the terms card turns red until they are. */
const termsMissing = ref(false)
const termsCard = ref<HTMLElement | null>(null)
let signFirstToast: number | null = null

function onSubmitClick(): void {
  if (termsRequired.value && !termsAccepted.value) {
    termsMissing.value = true
    if (signFirstToast !== null) toasts.dismiss(signFirstToast)
    signFirstToast = toasts.push(t('applicant.apply.complete.signFirst'), 'error')
    termsCard.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  emit('submit')
}

// "Read the T&C" surface (COMP-314): fetch the current version's PDF and show
// it in a modal on top of the wizard, so the applicant never leaves the flow.
// A new tab was the earlier shape; it was also popup-blocker bait.
const TERMS_FILENAME = 'terms-and-conditions.pdf'

const viewingTerms = ref(false)
const termsError = ref(false)
const termsUrl = ref<string | null>(null)
const viewedTermsVersion = ref<string | null>(null)
/** The version accepted from the viewer on this visit. */
const justAcceptedTermsVersion = ref<string | null>(null)
/** The version the status row names: the one accepted on this visit, else the one the stored acceptance signed. */
const acceptedTermsVersion = computed(() => justAcceptedTermsVersion.value ?? props.signedTermsVersion ?? null)
const termsDialog = ref<HTMLElement | null>(null)
let termsPreview: DocumentPreviewHandle | null = null

async function viewTerms() {
  if (viewingTerms.value) return
  viewingTerms.value = true
  termsError.value = false
  try {
    // One metadata fetch carries both the version (shown in the modal, COMP-429)
    // and the backing document id, so a second download call fetches the PDF
    // bytes without re-resolving "current" a second time.
    const current = await onboardingDataSource.getCurrentTerms(locale.value)
    if (!current.documentId) {
      throw new Error('No current Terms & Conditions version is set')
    }
    termsPreview = await openDocumentPreview(current.documentId)
    viewedTermsVersion.value = current.version ?? null
    termsUrl.value = termsPreview.url
    termsRead.value = true
    // Move the keyboard into the dialog so Escape reaches its handler.
    await nextTick()
    termsDialog.value?.focus()
  } catch {
    termsError.value = true
  } finally {
    viewingTerms.value = false
  }
}

function closeTerms() {
  if (!termsUrl.value) return
  termsPreview?.revoke()
  termsPreview = null
  termsUrl.value = null
}

/** MOCK DESIGN: opening the terms unlocks Sign; the signed line shows in a green banner below the card. */
const termsRead = ref(false)
/** When this visit signed, for the "signed by … on … at …" line. */
const signedAt = ref<Date | null>(null)

function signTerms() {
  if (!termsRead.value) return
  justAcceptedTermsVersion.value = viewedTermsVersion.value ?? currentTermsVersion.value
  signedAt.value = new Date()
  termsAccepted.value = true
  termsMissing.value = false
  if (signFirstToast !== null) toasts.dismiss(signFirstToast)
}

/** "Signed by Arda Yilmaz on 14 December 2026 at 10:32 · version 3", or the plain line when the signing is not from this visit. */
const signedLine = computed(() => {
  const version = acceptedTermsVersion.value
  if (!signedAt.value) {
    return version
      ? t('applicant.apply.complete.termsAccepted', { version })
      : t('applicant.apply.complete.termsAcceptedNoVersion')
  }
  const params = {
    name: form.value.representativeName || '—',
    date: new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'long', year: 'numeric' }).format(signedAt.value),
    time: new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit' }).format(signedAt.value),
    version: version ?? '',
  }
  return version
    ? t('applicant.apply.complete.termsSignedBy', params)
    : t('applicant.apply.complete.termsSignedByNoVersion', params)
})

// The blob URL outlives the component unless we hand it back.
onBeforeUnmount(closeTerms)
</script>

<template>
  <section data-testid="step-complete">
    <div data-testid="summary-card" class="min-w-0 rounded-card border border-line bg-surface p-5 desktop:p-6">
      <div class="mb-1 flex items-center justify-between">
        <h2 class="text-[15px] font-semibold text-ink">
          {{ t('applicant.apply.complete.summaryTitle') }}
        </h2>
        <button
          type="button"
          data-testid="summary-edit-details"
          class="text-[12.5px] font-medium text-accent"
          @click="emit('edit', 1)"
        >
          {{ t('applicant.apply.complete.changeDetails') }}
        </button>
      </div>

      <dl class="flex flex-col">
        <div
          class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
          data-testid="summary-organisation"
        >
          <dt class="flex items-center gap-2 text-ink-secondary">
            {{ t('applicant.apply.yourDetails.legalName') }}
          </dt>
          <dd data-testid="summary-legal-name" class="font-medium text-ink text-right">
            {{ form.legalName || '—' }}
          </dd>
        </div>
        <div
          class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
          data-testid="summary-country"
        >
          <dt class="text-ink-secondary">{{ t('applicant.apply.yourDetails.country') }}</dt>
          <dd class="font-medium text-ink">{{ country || '—' }}</dd>
        </div>
        <div
          class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
          data-testid="summary-registry-id"
        >
          <dt class="text-ink-secondary">{{ t('applicant.apply.yourDetails.registryId') }}</dt>
          <dd class="font-medium text-ink">{{ registryId || '—' }}</dd>
        </div>
        <div
          class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
          data-testid="summary-address"
        >
          <dt class="flex items-center gap-2 text-ink-secondary">
            {{ t('applicant.apply.yourDetails.registeredAddress') }}
          </dt>
          <dd data-testid="summary-address-value" class="font-medium text-ink text-right">
            {{ formattedAddress || '—' }}
          </dd>
        </div>
        <div
          class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
          data-testid="summary-website-row"
        >
          <dt class="text-ink-secondary">{{ t('applicant.apply.yourDetails.website') }}</dt>
          <dd data-testid="summary-website" class="font-medium text-ink text-right">
            {{ form.website?.trim() || '—' }}
          </dd>
        </div>
        <template v-if="!asSignatory">
          <div
            class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
            data-testid="summary-representative"
          >
            <dt class="flex items-center gap-2 text-ink-secondary">
              {{ t('applicant.apply.yourDetails.representativeName') }}
            </dt>
            <dd data-testid="summary-representative-name" class="font-medium text-ink text-right">
              {{ form.representativeName || '—' }}
            </dd>
          </div>
          <div
            class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
            data-testid="summary-role-row"
          >
            <dt class="text-ink-secondary">{{ t('applicant.apply.yourDetails.representativeRole') }}</dt>
            <dd data-testid="summary-role" class="font-medium text-ink text-right">
              {{ form.representativeRole?.trim() || '—' }}
            </dd>
          </div>
          <div
            class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
            data-testid="summary-email-row"
          >
            <dt class="text-ink-secondary">{{ t('applicant.apply.yourDetails.contactEmail') }}</dt>
            <dd data-testid="summary-email" class="font-medium text-ink text-right">
              {{ contactEmail || '—' }}
            </dd>
          </div>
          <div
            class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
            data-testid="summary-phone-row"
          >
            <dt class="text-ink-secondary">{{ t('applicant.apply.yourDetails.representativePhone') }}</dt>
            <dd data-testid="summary-phone" class="font-medium text-ink text-right">
              {{ form.representativePhone?.trim() || '—' }}
            </dd>
          </div>
        </template>
        <!-- Verification is the tenth row of the same summary: what was verified, and the documents on file. -->
        <!-- A requestor who invited someone else verified nothing: verifying is the signatory's. -->
        <div
          v-if="!waitsForSignatory"
          class="flex items-start justify-between gap-4 py-3 text-body"
          :class="isUploadPath ? 'border-b border-line' : ''"
          data-testid="summary-verification-row"
        >
          <dt class="text-ink-secondary">{{ t('applicant.apply.verification.heading') }}</dt>
          <dd class="flex flex-col items-end gap-1 font-medium text-ink text-right" data-testid="summary-verification-details">
            <span v-if="isEherkenningMatched" data-testid="summary-verification-eherkenning">
              {{ t('applicant.apply.verification.outcome.matched.title') }}
              <span v-if="assuranceLevel" class="text-ink-secondary">({{ assuranceLevel }})</span>
            </span>
            <span v-if="hasDocuments && isUploadPath" data-testid="summary-verification-uploaded">
              {{ t('applicant.apply.complete.documentsUploaded') }}
            </span>
            <span v-if="hasDocuments && !isUploadPath" class="flex flex-col items-end gap-1" data-testid="summary-verification-documents">
              <span v-for="doc in documents" :key="doc.id" data-testid="summary-verification-document-item">
                {{ documentName(doc) }}
              </span>
            </span>
            <span v-if="!isEherkenningMatched && !hasDocuments" data-testid="summary-verification-none">—</span>
          </dd>
        </div>
      </dl>
      <div v-if="isUploadPath || waitsForSignatory" class="mt-5 flex min-w-0 flex-col gap-5">
        <!-- Only when documents are on file: the signatory's own ID copy has its row under "Wie tekent". -->
        <section v-if="hasDocuments" class="flex min-w-0 flex-col gap-3" data-testid="summary-documents-row" :aria-label="t('applicant.apply.complete.documents')">
          <h2 class="text-body text-ink">{{ t('applicant.apply.complete.documents') }}</h2>
          <ReviewDocumentCard v-for="doc in reviewDocuments" :key="documentKey(doc)" :evidence="doc"
            :title="documentName(doc)" :meta="reviewDocumentMeta(t, locale, doc)" :document-id="storedDocumentId(doc)"
            :file-name="documentName(doc)" @enlarge="enlarged = { documentId: storedDocumentId(doc), fileName: documentName(doc) }">
            <template v-if="tagsOf(doc).length > 0" #badge>
              <DocumentTypeTags :model-value="tagsOf(doc)" :options="typeOptions"
                :aria-label="t('applicant.apply.verification.document.tagging.typeLabel')" readonly />
            </template>
          </ReviewDocumentCard>
          <p v-if="!hasDocuments" class="text-body text-ink-secondary">—</p>
        </section>
        <!-- A requestor who signs themselves needs no "who signs" row: it would only say "you". -->
        <section v-if="!(verificationDraft?.signer === 'self' && !asSignatory)" class="min-w-0 text-left" data-testid="summary-signatory-row" :aria-label="t('applicant.apply.complete.signatory')">
          <div class="mb-3">
            <h2 class="text-body text-ink">{{ t('applicant.apply.complete.signatory') }}</h2>
          </div>
          <template v-if="verificationDraft?.signer === 'self' || asSignatory">
            <!-- The signer's ID copy is listed with the documents above, tagged as one. -->
            <p class="rounded-card bg-canvas p-3 text-body text-ink">{{ t('applicant.apply.complete.signatorySelf') }}</p>
          </template>
          <div v-else-if="verificationDraft?.signer === 'other' && verificationDraft.invitation" class="flex min-w-0 items-start gap-3 rounded-card bg-canvas p-4">
            <span class="flex size-10 shrink-0 items-center justify-center rounded-mark bg-white text-accent" aria-hidden="true">
              <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
            </span>
            <div class="min-w-0 flex-1">
              <p class="wrap-anywhere text-body font-semibold text-ink">{{ verificationDraft.invitation.fullName }}</p>
              <p class="mt-1 wrap-anywhere text-body-sm text-ink-secondary" data-testid="summary-signatory-invited">{{ t('applicant.apply.complete.invitationSentTo', { email: verificationDraft.invitation.email }) }}</p>
            </div>
          </div>
          <p v-else class="text-body text-ink-secondary">—</p>
        </section>
      </div>
    </div>

    <!-- The terms, a card of their own so signing is not missed: View opens the reader, and having opened it
         unlocks Sign. Once signed the card keeps only "View again"; who signed, when and which version sit in a green banner
         under it. -->
    <div
      v-if="!waitsForSignatory"
      ref="termsCard"
      class="mt-6 flex flex-col gap-4 rounded-card border p-5 desktop:flex-row desktop:items-center desktop:p-6"
      :class="
        termsAccepted
          ? 'mb-4 border-line bg-surface'
          : termsMissing
            ? 'mb-6 border-status-rejected bg-status-rejected-soft'
            : 'mb-6 border-line bg-surface'
      "
      data-testid="terms-status"
      :data-state="termsAccepted ? 'signed' : termsMissing ? 'missing' : 'to-sign'"
    >
      <DocumentTile kind="file" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-panel-title font-semibold text-ink">{{ t('applicant.apply.complete.termsTitle') }}</h2>
          <TonePill
            v-if="!termsAccepted && (termsRejected || termsChanged) && termsRequired"
            tone="toReview"
            :label="t('applicant.apply.complete.signAgain')"
            data-testid="terms-sign-again"
          />
        </div>
        <template v-if="!termsAccepted">
          <p class="mt-1 text-body-sm text-ink-secondary">{{ t(termsChanged ? 'applicant.apply.complete.termsChanged' : 'applicant.apply.complete.termsNotAccepted') }}</p>
        </template>
      </div>
      <ControlButton
        v-if="termsAccepted"
        data-testid="view-terms"
        :disabled="viewingTerms"
        variant="secondary"
        size="lg"
        class="self-start desktop:self-center"
        @click="viewTerms"
      >
        {{ t('applicant.apply.complete.viewTermsAgain') }}
      </ControlButton>
      <div v-else class="flex shrink-0 gap-3">
        <ControlButton
          data-testid="view-terms"
          :disabled="viewingTerms"
          variant="secondary"
          size="lg"
          @click="viewTerms"
        >
          {{ t('applicant.apply.complete.viewTermsShort') }}
        </ControlButton>
        <ControlButton
          data-testid="terms-accept"
          :disabled="!termsRead"
          variant="primary"
          size="lg"
          @click="signTerms"
        >
          {{ t('applicant.apply.complete.acceptTerms') }}
        </ControlButton>
      </div>
    </div>
    <StatusBanner
      v-if="termsAccepted && !waitsForSignatory"
      tint="bg-status-approved-soft"
      title-class="text-status-approved"
      :title="t('applicant.apply.complete.termsSigned')"
      :line="signedLine"
      class="mb-6"
      data-testid="terms-signed"
    />
    <p v-if="termsError && !waitsForSignatory" data-testid="view-terms-error" class="mb-6 text-[12.5px] text-danger">
      {{ t('applicant.apply.complete.viewTermsError') }}
    </p>

    <!-- On a phone the action pair stacks and fills the width (the prototype's
         `--half: 100%`); above the breakpoint it is the split row the desktop
         frame has always shown. -->
    <div
      class="flex flex-col gap-[14px] desktop:flex-row desktop:justify-between desktop:gap-0"
      :class="waitsForSignatory ? 'mt-6' : ''"
    >
      <ControlButton
        data-testid="wizard-prev"
        variant="secondary"
        size="lg"
        class="w-full desktop:w-auto"
        @click="emit('previous')"
      >
        {{ t('applicant.apply.previous') }}
      </ControlButton>
      <ControlButton
        v-if="waitsForSignatory"
        data-testid="wizard-finish"
        :disabled="saving"
        variant="primary"
        size="lg"
        class="w-full desktop:w-auto"
        @click="emit('finish')"
      >
        {{ t('applicant.apply.finish') }}
      </ControlButton>
      <ControlButton
        v-else
        data-testid="wizard-submit"
        :disabled="saving"
        variant="primary"
        size="lg"
        class="w-full desktop:w-auto"
        @click="onSubmitClick()"
      >
        {{ t(resubmitting ? 'applicant.apply.resubmit' : 'applicant.apply.submit') }}
      </ControlButton>
    </div>

    <!-- Terms & conditions reader, on top of the wizard (COMP-314) -->
    <div
      v-if="termsUrl"
      ref="termsDialog"
      tabindex="-1"
      data-testid="terms-modal"
      class="fixed inset-0 z-20 flex items-center justify-center bg-sidebar/50 p-6 focus:outline-none"
      role="dialog"
      aria-modal="true"
      :aria-label="t('applicant.apply.complete.termsModalTitle')"
      @keydown.esc="closeTerms"
    >
      <!-- Backdrop click closes; clicks inside the panel must not bubble out. -->
      <div class="absolute inset-0" @click="closeTerms"></div>
      <div
        class="relative flex h-full max-h-[860px] w-full max-w-modal-document flex-col rounded-modal bg-white shadow-modal"
      >
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-line px-[26px] py-[18px]">
          <div>
            <h2 class="text-modal-title font-bold tracking-[-0.01em] text-ink">
              {{ t('applicant.apply.complete.termsModalTitle') }}
            </h2>
            <p v-if="viewedTermsVersion" data-testid="terms-version" class="text-[12.5px] text-ink-secondary">
              {{ t('applicant.apply.complete.termsModalVersion', { version: viewedTermsVersion }) }}
            </p>
          </div>
          <div class="flex items-center gap-3">
            <ControlButton
              as="a"
              :href="termsUrl"
              :download="TERMS_FILENAME"
              data-testid="terms-download"
              variant="secondary"
              size="md"
            >
              {{ t('applicant.apply.complete.downloadTerms') }}
            </ControlButton>
            <ControlButton
              data-testid="terms-modal-close"
              variant="secondary"
              size="md"
              @click="closeTerms"
            >
              {{ t('applicant.apply.complete.closeTerms') }}
            </ControlButton>
          </div>
        </div>
        <iframe
          :src="termsUrl"
          data-testid="terms-frame"
          :title="t('applicant.apply.complete.termsModalTitle')"
          class="min-h-0 flex-1 rounded-b-[16px]"
        ></iframe>
      </div>
    </div>
    <DocumentPreviewModal v-if="enlarged" :document-id="enlarged.documentId" :file="enlarged.file" :file-name="enlarged.fileName"
      @close="enlarged = null" />
  </section>
</template>
