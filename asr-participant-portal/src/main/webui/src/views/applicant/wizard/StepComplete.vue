<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { useContactEmail } from './useContactEmail'

import { ApiError, onboardingDataSource, type Evidence } from '@/data'
import { openDocumentPreview, type DocumentPreviewHandle } from '@/lib/documentAccess'
import RequiredMarker from '@/components/RequiredMarker.vue'

import type { WizardForm } from './wizardForm'

/** The fields the register refuses to accept empty (COMP-260/425). */
type RequiredField = 'legalName' | 'street' | 'houseNumber' | 'postalCode' | 'city' | 'representativeName'

/**
 * The subtle, always-on tier of the two-tier model (COMP-789/790/791): a quiet
 * badge next to a required-but-empty field, visible the moment the step
 * renders — never a loud banner, and never gating Submit. What is actually
 * missing on activation stays the backend's call (ADR-00024): a refused
 * submit's own blockers, rendered by `ApplicationWizardView`, are the loud
 * tier. This is not a parallel client-side completeness engine — it never
 * blocks the POST, it only marks a gap before the applicant presses anything.
 */
function isEmpty(field: RequiredField): boolean {
  return form.value[field].trim() === ''
}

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
  assuranceLevel?: string
  evidenceDetails?: { matched?: boolean; assuranceLevel?: string }
  /** The request is SentBack: the final action resubmits it instead of submitting it. */
  resubmitting?: boolean
  /** The review rejected the terms & conditions signature, so it must be given again. */
  termsRejected?: boolean
  /** The terms & conditions version the request's stored acceptance signed, if it has one. */
  signedTermsVersion?: string
}>()

const termsAccepted = defineModel<boolean>('termsAccepted', { required: true })

const emit = defineEmits<{ submit: []; previous: []; edit: [step: 1 | 2 | 3] }>()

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

const hasDocuments = computed(() => Boolean(props.documents && props.documents.length > 0))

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

onMounted(async () => {
  if (termsAccepted.value) return
  try {
    const current = await onboardingDataSource.getCurrentTerms(locale.value)
    termsRequired.value = !!current?.documentId
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      termsRequired.value = false
    }
    // Any other failure (network, 5xx, ...) leaves termsRequired at its
    // conservative default of true, unchanged from COMP-596's behaviour.
  }
})

function onSubmitClick(): void {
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

// The only way to accept is from inside the modal, having just seen the body
// and its version (COMP-429) — there is no accept control outside it.
function acceptTerms() {
  justAcceptedTermsVersion.value = viewedTermsVersion.value
  termsAccepted.value = true
  closeTerms()
}

// The blob URL outlives the component unless we hand it back.
onBeforeUnmount(closeTerms)
</script>

<template>
  <section data-testid="step-complete">
    <div data-testid="summary-card" class="rounded-[14px] border border-line bg-surface p-6">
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
            <RequiredMarker v-if="isEmpty('legalName')" field="legalName" />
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
            <RequiredMarker
              v-if="isEmpty('street') || isEmpty('houseNumber') || isEmpty('postalCode') || isEmpty('city')"
              field="registeredAddress"
            />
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
        <div
          class="flex items-center justify-between gap-4 border-b border-line py-[11px] text-[14px]"
          data-testid="summary-representative"
        >
          <dt class="flex items-center gap-2 text-ink-secondary">
            {{ t('applicant.apply.yourDetails.representativeName') }}
            <RequiredMarker v-if="isEmpty('representativeName')" field="representativeName" />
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
        <!-- Verification is the tenth row of the same summary: what was verified, and the documents on file. -->
        <div
          class="flex items-start justify-between gap-4 py-[11px] text-[14px]"
          data-testid="summary-verification-row"
        >
          <dt class="text-ink-secondary">{{ t('applicant.apply.verification.heading') }}</dt>
          <dd class="flex flex-col items-end gap-1 font-medium text-ink text-right" data-testid="summary-verification-details">
            <span v-if="isEherkenningMatched" data-testid="summary-verification-eherkenning">
              {{ t('applicant.apply.verification.outcome.matched.title') }}
              <span v-if="assuranceLevel" class="text-ink-secondary">({{ assuranceLevel }})</span>
            </span>
            <span v-if="hasDocuments" class="flex flex-col items-end gap-1" data-testid="summary-verification-documents">
              <span v-for="doc in documents" :key="doc.id" data-testid="summary-verification-document-item">
                {{ documentName(doc) }}
              </span>
            </span>
            <span v-if="!isEherkenningMatched && !hasDocuments" data-testid="summary-verification-none">—</span>
          </dd>
        </div>
      </dl>
    </div>

    <div
      class="mb-6 mt-6 flex items-center justify-between gap-4 rounded-[12px] border border-line bg-surface px-4 py-3 text-[13.5px]"
      data-testid="terms-status"
    >
      <span v-if="termsAccepted" class="text-ink">
        {{
          acceptedTermsVersion
            ? t('applicant.apply.complete.termsAccepted', { version: acceptedTermsVersion })
            : t('applicant.apply.complete.termsAcceptedNoVersion')
        }}
      </span>
      <span v-else class="flex items-center gap-2 text-ink-secondary">
        {{ t('applicant.apply.complete.termsNotAccepted') }}
        <RequiredMarker v-if="termsRequired" field="terms" />
        <span
          v-if="termsRejected && termsRequired"
          data-testid="terms-sign-again"
          class="rounded-full border border-status-review/40 bg-status-review-soft px-2 py-0.5 text-[11.5px] font-medium text-status-review"
        >
          {{ t('applicant.apply.complete.signAgain') }}
        </span>
      </span>
      <button
        type="button"
        data-testid="view-terms"
        :disabled="viewingTerms"
        class="whitespace-nowrap text-[13px] font-medium text-accent underline underline-offset-2 disabled:opacity-50"
        @click="viewTerms"
      >
        {{ t(termsAccepted ? 'applicant.apply.complete.viewTermsAgain' : 'applicant.apply.complete.reviewTerms') }}
      </button>
    </div>
    <p v-if="termsError" data-testid="view-terms-error" class="mb-6 text-[12.5px] text-danger">
      {{ t('applicant.apply.complete.viewTermsError') }}
    </p>

    <!-- On a phone the action pair stacks and fills the width (the prototype's
         `--half: 100%`); above the breakpoint it is the split row the desktop
         frame has always shown. -->
    <div class="flex flex-col gap-[14px] desktop:flex-row desktop:justify-between desktop:gap-0">
      <button
        type="button"
        data-testid="wizard-prev"
        class="h-[44px] w-full rounded-[9px] border border-line-strong px-[22px] text-[14px] font-medium text-ink desktop:w-auto"
        @click="emit('previous')"
      >
        {{ t('applicant.apply.previous') }}
      </button>
      <button
        type="button"
        data-testid="wizard-submit"
        :disabled="saving"
        class="h-[44px] w-full rounded-[9px] bg-accent px-[26px] text-[14px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 desktop:w-auto"
        @click="onSubmitClick()"
      >
        {{ t(resubmitting ? 'applicant.apply.resubmit' : 'applicant.apply.submit') }}
      </button>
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
        class="relative flex h-full max-h-[860px] w-full max-w-[880px] flex-col rounded-[16px] bg-white shadow-2xl"
      >
        <div class="flex items-center justify-between gap-4 border-b border-line px-[26px] py-[18px]">
          <div>
            <h2 class="text-modal-title font-bold tracking-[-0.01em] text-ink">
              {{ t('applicant.apply.complete.termsModalTitle') }}
            </h2>
            <p v-if="viewedTermsVersion" data-testid="terms-version" class="text-[12.5px] text-ink-secondary">
              {{ t('applicant.apply.complete.termsModalVersion', { version: viewedTermsVersion }) }}
            </p>
          </div>
          <div class="flex items-center gap-3">
            <a
              :href="termsUrl"
              :download="TERMS_FILENAME"
              data-testid="terms-download"
              class="h-[36px] rounded-[9px] border border-line-strong px-[16px] text-[13px] font-medium leading-[34px] text-ink"
            >
              {{ t('applicant.apply.complete.downloadTerms') }}
            </a>
            <button
              type="button"
              data-testid="terms-accept"
              class="h-[36px] rounded-[9px] bg-accent px-[16px] text-[13px] font-semibold text-white"
              @click="acceptTerms"
            >
              {{ t('applicant.apply.complete.acceptTerms') }}
            </button>
            <button
              type="button"
              data-testid="terms-modal-close"
              class="h-[36px] rounded-[9px] border border-line-strong px-[16px] text-[13px] font-medium text-ink"
              @click="closeTerms"
            >
              {{ t('applicant.apply.complete.closeTerms') }}
            </button>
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
  </section>
</template>
