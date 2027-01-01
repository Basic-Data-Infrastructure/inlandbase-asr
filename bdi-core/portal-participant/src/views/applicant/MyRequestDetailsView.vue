<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'

import ActivityCard from '@/components/ActivityCard.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import RefuseToSignModal from '@/components/RefuseToSignModal.vue'
import RequestFooter, { type RequestFooterAction } from '@/components/RequestFooter.vue'
import ControlButton from '@/components/ControlButton.vue'
import FormField from '@/components/FormField.vue'
import StatusChip from '@/components/StatusChip.vue'
import ChangesRequestedCallout from '@/components/ChangesRequestedCallout.vue'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import EvidenceDetailsModal from '@/components/EvidenceDetailsModal.vue'
import DocumentTypeTags, { type DocumentTypeTag } from '@/components/DocumentTypeTags.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import SectionCard from '@/components/SectionCard.vue'
import ShowAllToggle from '@/components/ShowAllToggle.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { useMyRequestsStore } from '@/stores/myRequests'
import { errorMessage } from '@/lib/errorTranslations'
import { presentationFor } from '@/lib/presentationFor'
import { isUploadedDocument } from '@/lib/wizardVerification'
import { openWizard } from '@/lib/openWizard'
import { registerCheckItem, registerChecksOf, type RegisterCheck } from '@/lib/registerChecks'
import {
  cancelledByOf,
  refuseToSign,
  rememberSignatoryInvitation,
  revokedSignatoriesOf,
  signatoryInvitationOf,
  type InvitationStatus,
} from '@/lib/signatoryInvitation'
import { useToasts } from '@/composables/useToasts'
import { FIELD_CONTROL } from '@/lib/formField'
import type { Evidence } from '@/data'
import { documentTypes } from '@/lib/documentTypes'
import { reviewDocumentMeta } from '@/lib/reviewDocument'
import { formatDate, regionName, shortRef } from '@/lib/format'

/**
 * The applicant application-status page. Owner-scoped: the request is read by
 * id through the token proxy, never an admin endpoint, and renders
 * per-lifecycle state — one card per status (badge, headline, body, the status's
 * own action, Reference/Submitted meta), the collapsed submitted details, and a
 * footer with Contact and (while still open) Cancel application, all read-only.
 *
 * A SentBack request additionally carries the reviewer's note as an amber
 * callout and a single action, "Update your application", which opens the
 * wizard: every correction and the resubmission happen there, never here.
 */
const props = defineProps<{ id: string }>()

const { t, te, locale } = useI18n()
const router = useRouter()
/**
 * MOCK DESIGN: the invited signatory opens this same page, with the same actions (continue, cancel). The viewer's role
 * on the request is a backend ask; the mock carries it in the query, as the wizard does.
 */
const asSignatory = useRoute().query.as === 'signatory'
const viewerQuery: Record<string, string> = asSignatory ? { as: 'signatory' } : {}
const store = useMyRequestsStore()
const { current, currentLoaded, currentError } = storeToRefs(store)

// Loaded during setup, not onMounted, so the first render never shows a request left in the store by another page.
store.loadOne(props.id)
watch(
  () => props.id,
  (id) => store.loadOne(id),
)

const presentation = computed(() =>
  current.value?.status
    ? presentationFor(current.value.status, 'applicant', current.value.cancellationReason)
    : undefined,
)

/** SentBack leads with the amber callout, opens the details and offers the wizard. */
const isSentBack = computed(() => current.value?.status === 'SentBack')

/** Whether the "Your submitted details" section is expanded (open in SentBack). */
const expanded = ref(false)
watch(
  current,
  (request) => {
    expanded.value = request?.status === 'SentBack'
  },
  { immediate: true },
)

const primaryIdentifier = computed(
  () => current.value?.identifiers?.find((i) => i.primary) ?? current.value?.identifiers?.[0],
)

/** The "Your submitted details" rows, all shown as text. */
const rows = computed(() => {
  const request = current.value
  return [
    { key: 'organisation', text: request?.legalName },
    { key: 'country', text: regionName(request?.countryCode ?? request?.intakeCountry, locale.value) },
    { key: 'identifier', text: primaryIdentifier.value?.label },
    { key: 'street', text: request?.street },
    { key: 'houseNumber', text: request?.houseNumber },
    { key: 'addition', text: request?.addition },
    { key: 'postalCode', text: request?.postalCode },
    { key: 'city', text: request?.city },
    { key: 'representative', text: request?.applicantName },
    { key: 'email', text: request?.applicantEmail },
  ]
})

function onUpdateApplication() {
  if (current.value) return openWizard(router, current.value, viewerQuery)
}

/** An unfinished request leads to the wizard, where it is completed and submitted. */
const isUnfinished = computed(
  () => current.value?.status === 'Created' || current.value?.status === 'InProgress',
)

/**
 * The requestor invited the signatory: the request now waits for them to check, sign and submit it. The requestor can
 * still open the wizard, to send the invitation again or invite someone else.
 */
/** Bumped when this page sends the invitation again: the mock's invitation store is not reactive. */
const invitationChanged = ref(0)
const invitation = computed(() => {
  void invitationChanged.value
  return asSignatory ? null : signatoryInvitationOf(current.value?.id)
})
const waitsForSignatory = computed(
  () => (current.value?.status === 'Created' || current.value?.status === 'InProgress') && invitation.value !== null,
)

/** The invitation ran out: the requestor has the next move again (send it again), so continuing is the main action. */
const invitationExpired = computed(() => invitation.value?.status === 'expired')

/**
 * Who is involved in the request, for both of them: the requestor, and the signatory with where their
 * invitation stands. Only when someone else was invited; a requestor who signs alone needs no list of one.
 */
const INVITATION_TONE: Record<InvitationStatus, 'info' | 'positive' | 'warning'> = {
  pending: 'info',
  accepted: 'positive',
  expired: 'warning',
}
const people = computed(() => {
  void invitationChanged.value
  const invited = signatoryInvitationOf(current.value?.id)
  if ((!invited && revoked.value.length === 0) || current.value?.status === 'Cancelled') return null
  const requestor = { key: 'requestor', name: current.value?.applicantName ?? '', email: current.value?.applicantEmail ?? '', status: null }
  if (!invited) return [requestor]
  const status = invited.status ?? 'pending'
  return [
    requestor,
    {
      key: 'signatory',
      name: invited.fullName,
      email: invited.email,
      status: { tone: INVITATION_TONE[status], label: t(`applicant.requestDetails.people.status.${status}`) },
    },
  ]
})

/**
 * The signatories who lost access, newest first, for the requestor only: replaced, or they would not sign. Two show;
 * the rest open under "Alles tonen", so the card stays short however often the requestor chose again.
 */
const revoked = computed(() => {
  void invitationChanged.value
  return asSignatory ? [] : revokedSignatoriesOf(current.value?.id)
})
const REVOKED_SHOWN = 2
const allRevokedShown = ref(false)
const shownRevoked = computed(() => (allRevokedShown.value ? revoked.value : revoked.value.slice(0, REVOKED_SHOWN)))

/** The last signatory would not sign and nobody replaced them yet: the requestor picks someone else. */
const refusedBy = computed(() => {
  const last = revoked.value[0]
  return isUnfinished.value && !invitation.value && last?.reason === 'refused' ? last.fullName : null
})

/**
 * The requestor's two moves while waiting, on the signatory's row, both asked here so the page stays put. Sending
 * again asks for the email address again, as Step 2 does. Signing yourself still goes to Step 2 once confirmed: that
 * is where the requestor verifies themselves.
 */
const toasts = useToasts()
const resending = ref(false)
const confirmingSignSelf = ref(false)
const resendName = ref('')
const resendEmail = ref('')
const resendPressed = ref(false)
const resendNameId = useId()
const resendEmailId = useId()
/** Good enough for a form, as on Step 2; the server checks it for real. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const resendNameError = computed(() =>
  resendPressed.value && resendName.value.trim() === '' ? t('applicant.apply.verification.signatory.errors.nameMissing') : null,
)
const resendEmailError = computed(() => {
  if (!resendPressed.value) return null
  const address = resendEmail.value.trim()
  if (address === '') return t('applicant.apply.verification.signatory.errors.emailMissing')
  return EMAIL.test(address) ? null : t('applicant.apply.verification.signatory.errors.emailInvalid')
})

function onSignatoryAction(action: 'resend' | 'self') {
  if (action === 'self') {
    confirmingSignSelf.value = true
    return
  }
  resendName.value = invitation.value?.fullName ?? ''
  resendEmail.value = ''
  resendPressed.value = false
  resending.value = true
}

async function confirmResendHere() {
  resendPressed.value = true
  const invited = invitation.value
  if (resendNameError.value || resendEmailError.value || !invited || !current.value?.id) {
    await nextTick()
    document.getElementById(resendNameError.value ? resendNameId : resendEmailId)?.focus()
    return
  }
  const email = resendEmail.value.trim()
  rememberSignatoryInvitation(current.value.id, { fullName: resendName.value.trim(), email })
  invitationChanged.value++
  resending.value = false
  toasts.push(t('applicant.apply.verification.signatory.resent', { email }), 'success')
}

function confirmSignSelfHere() {
  confirmingSignSelf.value = false
  if (current.value) return openWizard(router, current.value, { step: '2', signatory: 'self' })
}

/** The other person cancelled the request (the signatory, or the requestor when the signatory looks): name them. */
const cancelledBy = computed(() => (current.value?.status === 'Cancelled' ? cancelledByOf(current.value.id) : null))

/** Sent back with a signatory invited: both can correct it, but the signatory resubmits (and signs again). */
const sentBackToSignatory = computed(() => current.value?.status === 'SentBack' && invitation.value !== null)

const headline = computed(() => {
  if (waitsForSignatory.value) return t('applicant.appStatus.waitingForSignatory.headline')
  if (refusedBy.value) return t('applicant.appStatus.signatoryRefused.headline', { name: refusedBy.value })
  if (cancelledBy.value) return t('applicant.appStatus.cancelledByOther.headline', { name: cancelledBy.value })
  return presentation.value ? t(presentation.value.headlineKey) : ''
})
const body = computed(() => {
  const invited = invitation.value
  if (waitsForSignatory.value && invited) {
    // An expired invitation reaches nobody: the requestor sends a new one, so the body says so.
    const key = invitationExpired.value ? 'expiredBody' : 'body'
    return t(`applicant.appStatus.waitingForSignatory.${key}`, { name: invited.fullName, email: invited.email })
  }
  if (refusedBy.value) return t('applicant.appStatus.signatoryRefused.body')
  if (cancelledBy.value) return t('applicant.appStatus.cancelledByOther.body')
  if (sentBackToSignatory.value && invited) {
    return t('applicant.appStatus.sentBackWithSignatory.body', { name: invited.fullName })
  }
  return presentation.value ? t(presentation.value.bodyKey) : ''
})

/** A declined request carries the reviewer's reason and offers to discuss it. */
const isDeclined = computed(() => current.value?.status === 'Declined')

/**
 * The statuses an applicant can still withdraw from: every open one. Mirrors
 * the backend, which refuses a cancel once a decision has been made.
 */
const isCancellable = computed(() => {
  const status = current.value?.status
  return status === 'Created' || status === 'InProgress' || status === 'NeedsReview' || status === 'SentBack'
})

/**
 * The register team has no mailbox the portal knows about, so Contact opens a
 * blank message whose subject names the application and leaves the recipient to
 * the applicant's mail client.
 */
const contactHref = computed(
  () =>
    `mailto:?subject=${encodeURIComponent(
      t('applicant.requestDetails.contactSubject', { ref: shortRef(current.value?.id ?? '') }),
    )}`,
)

/**
 * The signatory cannot cancel the request, only say they will not sign it: while it is theirs to finish (open, or
 * sent back). In review it is frozen. They lose access, so they go back to their list.
 */
const canRefuse = computed(() => asSignatory && (isUnfinished.value || isSentBack.value))
const confirmingRefuse = ref(false)

function confirmRefuse(reason: string) {
  confirmingRefuse.value = false
  if (!current.value?.id) return
  refuseToSign(current.value.id, reason)
  toasts.push(t('applicant.requestDetails.refuse.done'), 'success')
  return router.push({ path: '/my-requests', query: viewerQuery })
}

/** The way out in the footer: the signatory will not sign, the requestor cancels. */
const footerAction = computed<RequestFooterAction | null>(() => {
  if (canRefuse.value) {
    return {
      question: t('applicant.requestDetails.footer.refuse'),
      label: t('applicant.requestDetails.refuse.action'),
      testid: 'refuse-to-sign',
    }
  }
  if (isCancellable.value && !asSignatory) {
    return {
      question: t('applicant.requestDetails.footer.withdraw'),
      label: t('applicant.apply.card.cancel'),
      testid: 'cancel-application',
    }
  }
  return null
})

function onFooterAction() {
  if (canRefuse.value) confirmingRefuse.value = true
  else requestCancel()
}

const showCancelConfirm = ref(false)
const cancelling = ref(false)
const cancelDialog = ref<HTMLElement | null>(null)

async function requestCancel() {
  showCancelConfirm.value = true
  // Move the keyboard into the dialog so Escape reaches its handler.
  await nextTick()
  cancelDialog.value?.focus()
}

function dismissCancel() {
  showCancelConfirm.value = false
  store.currentError = null
}

/**
 * Confirms the withdrawal through {@link useMyRequestsStore.cancel}, which
 * records a refusal (an admin decided first, a lost connection) in
 * `currentError` and returns false, so the dialog stays open showing it. On
 * success the request is read again so the page shows its Cancelled state.
 */
async function confirmCancel() {
  cancelling.value = true
  try {
    if (await store.cancel(props.id)) {
      showCancelConfirm.value = false
      await store.loadOne(props.id)
    }
  } finally {
    cancelling.value = false
  }
}

/** A document evidence carrying the identifier's own label, for a readable row/download name. */
type DocumentRow = Evidence & { label?: string }

/**
 * `details.documentId` is where the upload response and the read-back path carry the backing
 * document id. The evidence's own id addresses the evidence row, not its document, and is never
 * a substitute: an evidence with no stored document has no `documentId`, and {@link hasDocument}
 * is what gates its preview action.
 */
const documentId = (document: Evidence): string =>
  (document.details as { documentId?: string } | undefined)?.documentId ?? ''

/** Whether this document row has a stored document id to preview at all. */
const hasDocument = (document: Evidence): boolean => documentId(document) !== ''

/**
 * Every document the applicant uploaded — mandates, register extracts and the files she tagged in the wizard —
 * listed regardless of validation status; previewable in place when a stored document backs it.
 */
const documentEvidences = computed<DocumentRow[]>(() =>
  (current.value?.identifiers ?? []).flatMap((identifier) =>
    (identifier.evidences ?? [])
      .filter((evidence) => isUploadedDocument(evidence) || (evidence.type === 'Document' && !evidence.supersededAt))
      .map((evidence) => ({ ...evidence, label: identifier.label })),
  ),
)

/** A document's own file name, falling back to the identifier's label if none was stored. */
function documentName(document: DocumentRow): string {
  return (document.details as { fileName?: string } | undefined)?.fileName ?? document.label ?? ''
}

/**
 * The one tag a document carries: the kind the applicant gave it in the wizard, or the ID copy's own grey tag (the
 * ID copy has its own slot and is never sorted). Read-only; a document without a kind shows none.
 */
function tagOf(document: DocumentRow): DocumentTypeTag | undefined {
  const details = document.details as { documentKind?: string; idCopy?: boolean } | undefined
  if (details?.idCopy) return { id: 'id-copy', label: t('applicant.apply.complete.idCopy'), tone: 'slate' }
  const country = current.value?.intakeCountry ?? current.value?.countryCode
  const type = documentTypes(country === 'BE' || country === 'DE' ? country : 'NL').find((kind) => kind.id === details?.documentKind)
  return type && { id: type.id, label: t(`applicant.apply.verification.document.tagging.types.${type.key}`), tone: type.tone }
}

const previewDocument = ref<DocumentRow | null>(null)

function openPreview(document: DocumentRow) {
  previewDocument.value = document
}

function closePreview() {
  previewDocument.value = null
}

/** Every automatic register check on this request, newest first; the card starts with five. */
const checks = computed(() => registerChecksOf(current.value?.id))
const CHECKS_SHOWN = 5
const allChecksShown = ref(false)
const checkItems = computed(() =>
  (allChecksShown.value ? checks.value : checks.value.slice(0, CHECKS_SHOWN)).map((check) => registerCheckItem(t, check, locale.value)),
)

/** What a register returned, opened from its line in the activity. */
const openedCheck = ref<RegisterCheck | null>(null)

const notFound = computed(() => currentLoaded.value && !current.value)

/**
 * Any failed load shows the full-screen Service unavailable state, including the
 * reload that follows a successful write (it clears `currentLoaded`). A failed
 * write is different: it leaves `currentLoaded` set and stays an inline message.
 */
const loadFailed = computed(() => !currentLoaded.value && currentError.value !== null)
</script>

<template>
  <section data-testid="my-request-details" class="mx-auto max-w-full px-3 py-10 desktop:max-w-content desktop:px-9">
    <nav
      data-testid="my-request-breadcrumb"
      :aria-label="t('common.breadcrumb')"
      class="flex items-center gap-2 text-[13px]"
    >
      <RouterLink :to="{ path: '/my-requests', query: viewerQuery }" data-testid="my-request-breadcrumb-list" class="text-accent">
        {{ t('applicant.requestDetails.breadcrumbList') }}
      </RouterLink>
      <template v-if="current?.legalName">
        <span aria-hidden="true" class="text-ink-secondary">/</span>
        <span data-testid="my-request-breadcrumb-current" aria-current="page" class="text-ink-secondary">
          {{ current.legalName }}
        </span>
      </template>
    </nav>

    <ServiceUnavailable v-if="loadFailed" class="mt-6" @retry="store.loadOne(props.id)" />

    <p
      v-else-if="notFound"
      data-testid="my-request-not-found"
      class="mt-6 text-[14px] text-ink-secondary"
    >
      {{ t('applicant.requestDetails.notFound') }}
    </p>

    <template v-else-if="current && presentation">
      <!-- Status card: badge + headline + body + the status's own action + meta -->
      <div
        class="mt-4 flex flex-col items-center rounded-[16px] border border-line bg-surface p-8 text-center"
        data-testid="status-card"
      >
        <div class="mb-3">
          <StatusChip
            v-if="waitsForSignatory"
            tone="warning"
            :label="t('applicant.myRequests.waitingForSignatory')"
          />
          <StatusChip v-else :status="current.status!" />
        </div>
        <h1
          data-testid="status-headline"
          class="mb-3 text-page-title font-bold tracking-[-0.02em] text-balance text-ink max-desktop:text-page-title-phone"
        >
          {{ headline }}
        </h1>
        <p data-testid="status-body" class="mx-auto mb-5 max-w-[56ch] text-body leading-relaxed text-balance text-ink-secondary">
          {{ body }}
        </p>
        <p
          v-if="isDeclined && current.lastDecisionNote"
          data-testid="status-reason"
          class="mx-auto mb-5 max-w-[56ch] rounded-[10px] bg-canvas px-4 py-3 text-left text-[13.5px] text-ink"
        >
          <span class="block text-[12px] font-semibold uppercase tracking-wide text-ink-secondary">
            {{ t('applicant.requestDetails.reason') }}
          </span>
          {{ current.lastDecisionNote }}
        </p>

        <!-- While the signatory has the next move, continuing is the quiet choice: the requestor may still correct the
             details, but Step 3 never offers them the terms or Submit. An expired invitation hands the move back. -->
        <ControlButton
          v-if="isUnfinished"
          :variant="waitsForSignatory && !invitationExpired ? 'secondary' : 'primary'"
          size="md"
          class="mb-5"
          data-testid="continue-application"
          @click="onUpdateApplication"
        >
          {{ t(waitsForSignatory && !invitationExpired ? 'applicant.requestDetails.viewApplication' : 'applicant.requestDetails.continueApplication') }}
        </ControlButton>
        <a
          v-else-if="isDeclined"
          :href="contactHref"
          data-testid="contact-register-team"
          class="mb-5 inline-block rounded-[10px] border border-line-strong bg-white px-5 py-2 text-[14px] font-medium text-ink no-underline"
        >
          {{ t('applicant.requestDetails.contact') }}
        </a>

        <div
          data-testid="facts-eyebrow"
          class="w-full border-t border-line pt-5 text-left text-[12px] font-semibold uppercase tracking-wide text-ink-secondary"
        >
          {{ t('applicant.requestDetails.meta') }}
        </div>
        <dl class="w-full text-left">
          <div class="flex justify-between py-[9px] text-[13.5px]" data-testid="meta-reference">
            <dt class="text-ink-secondary">{{ t('applicant.requestDetails.reference') }}</dt>
            <dd class="font-mono font-medium text-ink">{{ shortRef(current.id) }}</dd>
          </div>
          <div
            v-if="isUnfinished && current.createdAt"
            class="flex justify-between py-[9px] text-[13.5px]"
            data-testid="meta-started"
          >
            <dt class="text-ink-secondary">{{ t('applicant.requestDetails.started') }}</dt>
            <dd class="font-medium text-ink">{{ formatDate(current.createdAt, locale) }}</dd>
          </div>
          <div
            v-if="isUnfinished && current.updatedAt"
            class="flex justify-between py-[9px] text-[13.5px]"
            data-testid="meta-last-saved"
          >
            <dt class="text-ink-secondary">{{ t('applicant.requestDetails.lastSaved') }}</dt>
            <dd class="font-medium text-ink">{{ formatDate(current.updatedAt, locale) }}</dd>
          </div>
          <div
            v-if="current.submittedAt"
            class="flex justify-between py-[9px] text-[13.5px]"
            data-testid="meta-submitted"
          >
            <dt class="text-ink-secondary">{{ t('applicant.requestDetails.submitted') }}</dt>
            <dd class="font-medium text-ink">{{ formatDate(current.submittedAt, locale) }}</dd>
          </div>
          <div
            v-if="current.lastDecidedAt"
            class="flex justify-between py-[9px] text-[13.5px]"
            data-testid="meta-decided"
          >
            <dt class="text-ink-secondary">{{ t('applicant.requestDetails.decided') }}</dt>
            <dd class="font-medium text-ink">{{ formatDate(current.lastDecidedAt, locale) }}</dd>
          </div>
        </dl>
      </div>

      <!-- SentBack: the reviewer's note sits under the body copy that points at it. -->
      <div v-if="isSentBack" class="mt-4">
        <ChangesRequestedCallout :note="current.lastDecisionNote" :sent-at="current.lastDecidedAt" />
      </div>

      <!-- Who is involved, and where the signatory's invitation stands. -->
      <SectionCard v-if="people" class="mt-4" :title="t('applicant.requestDetails.people.title')" data-testid="request-people">
        <ul class="flex flex-col">
          <li
            v-for="person in people"
            :key="person.key"
            class="border-b border-line py-3 first:pt-0 last:border-b-0 last:pb-0"
            :data-testid="`request-person-${person.key}`"
          >
            <div class="flex items-center justify-between gap-4">
              <span class="min-w-0">
                <span class="block text-body font-medium text-ink">{{ person.name }}</span>
                <span class="block text-meta text-ink-muted">
                  {{ t(`applicant.requestDetails.people.role.${person.key}`) }}<template v-if="person.email"> · <span class="break-all">{{ person.email }}</span></template>
                </span>
              </span>
              <StatusChip v-if="person.status" class="shrink-0" :tone="person.status.tone" :label="person.status.label" />
            </div>
            <div v-if="person.key === 'signatory' && waitsForSignatory" class="mt-3 flex flex-wrap gap-2">
              <ControlButton variant="secondary" size="sm" data-testid="request-person-resend" @click="onSignatoryAction('resend')">
                {{ t('applicant.apply.verification.signatory.resend') }}
              </ControlButton>
              <ControlButton variant="secondary" size="sm" data-testid="request-person-sign-self" @click="onSignatoryAction('self')">
                {{ t('applicant.apply.verification.signatory.self') }}
              </ControlButton>
            </div>
          </li>
          <!-- Signatories who lost access: quiet, newest first, with why and when. -->
          <li
            v-for="(person, index) in shownRevoked"
            :key="`revoked-${index}`"
            class="border-b border-line py-3 last:border-b-0 last:pb-0"
            data-testid="request-person-revoked"
          >
            <div class="flex items-center justify-between gap-4">
              <span class="min-w-0">
                <span class="block text-body text-ink-muted">{{ person.fullName }}</span>
                <span class="block text-meta text-ink-muted">
                  {{ t(`applicant.requestDetails.people.revoked.${person.reason}`, { date: formatDate(person.at, locale) }) }} · <span class="break-all">{{ person.email }}</span>
                </span>
              </span>
              <StatusChip class="shrink-0" tone="neutral" :label="t('applicant.requestDetails.people.status.revoked')" />
            </div>
          </li>
        </ul>
        <ShowAllToggle
          v-if="revoked.length > REVOKED_SHOWN"
          v-model:expanded="allRevokedShown"
          class="mt-3"
          :count="revoked.length"
          data-testid="request-people-revoked-toggle"
        />
      </SectionCard>

      <!-- Sending again ends the current invitation and asks for the address again, as on Step 2; the name can change. -->
      <ConfirmModal
        :visible="resending"
        action="invite"
        :title="t('applicant.apply.verification.signatory.resendConfirm.title')"
        :description="t('applicant.apply.verification.signatory.resendConfirm.text', { name: invitation?.fullName ?? '' })"
        :confirm-label="t('applicant.apply.verification.signatory.resendConfirm.send')"
        :cancel-label="t('common.cancel')"
        test-id="request-resend"
        :test-ids="{ confirm: 'request-resend-send', cancel: 'request-resend-cancel' }"
        @cancel="resending = false"
        @confirm="confirmResendHere"
      >
        <FormField
          tag="div"
          class="mb-4"
          :label="t('applicant.apply.verification.signatory.fullName')"
          :error="resendNameError"
          :error-id="`${resendNameId}-error`"
        >
          <input
            :id="resendNameId"
            v-model="resendName"
            type="text"
            autocomplete="off"
            data-testid="request-resend-name"
            :aria-invalid="!!resendNameError || undefined"
            :aria-describedby="resendNameError ? `${resendNameId}-error` : undefined"
            :class="FIELD_CONTROL"
            @keydown.enter.prevent="confirmResendHere"
          />
        </FormField>
        <FormField
          tag="div"
          class="mb-6"
          :label="t('applicant.apply.verification.signatory.email')"
          :error="resendEmailError"
          :error-id="`${resendEmailId}-error`"
        >
          <input
            :id="resendEmailId"
            v-model="resendEmail"
            type="email"
            autocomplete="off"
            data-testid="request-resend-email"
            :aria-invalid="!!resendEmailError || undefined"
            :aria-describedby="resendEmailError ? `${resendEmailId}-error` : undefined"
            :class="FIELD_CONTROL"
            @keydown.enter.prevent="confirmResendHere"
          />
        </FormField>
      </ConfirmModal>

      <!-- Signing yourself ends the invitation, so it asks first; then Step 2, where the requestor verifies. -->
      <ConfirmModal
        :visible="confirmingSignSelf"
        action="invite"
        :title="t('applicant.apply.verification.signatory.switchConfirm.title')"
        :description="t('applicant.apply.verification.signatory.switchConfirm.text', { name: invitation?.fullName ?? '' })"
        :confirm-label="t('applicant.apply.verification.signatory.switchConfirm.send')"
        :cancel-label="t('common.cancel')"
        test-id="request-sign-self"
        :test-ids="{ confirm: 'request-sign-self-confirm', cancel: 'request-sign-self-cancel' }"
        @cancel="confirmingSignSelf = false"
        @confirm="confirmSignSelfHere"
      />

      <!-- "Your submitted details": collapsible, open in SentBack, read-only rows. -->
      <div
        class="mt-4 rounded-[16px] border border-line bg-surface p-6"
        data-testid="submitted-details"
        :data-open="expanded ? 'true' : 'false'"
      >
        <button
          type="button"
          data-testid="submitted-details-summary"
          class="flex w-full items-center justify-between text-left"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <span>
            <span class="block text-[15px] font-semibold text-ink">
              {{ t('applicant.requestDetails.submittedDetails.title') }}
            </span>
            <span class="mt-[2px] block text-[12.5px] text-ink-secondary">
              {{ t('applicant.requestDetails.submittedDetails.subtitle') }}
            </span>
          </span>
          <svg class="size-4 shrink-0 text-ink-secondary transition-transform" :class="expanded ? 'rotate-180' : ''" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>

        <dl v-show="expanded" class="mt-4 flex flex-col border-t border-line">
          <div
            v-for="row in rows"
            :key="row.key"
            class="flex flex-wrap items-center justify-between gap-4 border-b border-line py-[11px] text-[13.5px] last:border-b-0"
            :data-testid="`detail-${row.key}`"
          >
            <dt class="shrink-0 text-ink-secondary">
              {{ t(`applicant.requestDetails.fields.${row.key}`) }}
            </dt>
            <dd class="font-medium text-ink">{{ row.text || '—' }}</dd>
          </div>
        </dl>
      </div>

      <!-- Every document the applicant sent, on the same card the administrator reviews it on. -->
      <div v-if="documentEvidences.length > 0" class="mt-4 rounded-[16px] border border-line bg-surface p-6" data-testid="request-documents">
        <h2 class="mb-3 text-[15px] font-semibold text-ink">
          {{ t('applicant.requestDetails.documents.title') }}
        </h2>
        <div class="flex flex-col gap-2">
          <ReviewDocumentCard
            v-for="document in documentEvidences"
            :key="document.id"
            data-testid="request-document-row"
            :evidence="document"
            :title="documentName(document)"
            :meta="reviewDocumentMeta(t, locale, document)"
            :document-id="hasDocument(document) ? documentId(document) : undefined"
            :file-name="documentName(document)"
            start-closed
            @enlarge="openPreview(document)"
          >
            <template v-if="tagOf(document)" #badge>
              <DocumentTypeTags :model-value="[tagOf(document)!.id]" :options="[tagOf(document)!]" readonly
                :aria-label="t('applicant.apply.verification.document.tagging.typeLabel')" />
            </template>
          </ReviewDocumentCard>
        </div>
      </div>

      <!-- Where we looked the applicant up, and what came back. No card before the first check. -->
      <ActivityCard
        v-if="checks.length > 0"
        class="mt-4"
        data-testid="request-activity"
        :title="t('applicant.requestDetails.activity.title')"
        :items="checkItems"
        :empty-label="t('details.activity.empty')"
        @open="openedCheck = checks[$event] ?? null"
      >
        <template v-if="checks.length > CHECKS_SHOWN" #footer>
          <ShowAllToggle v-model:expanded="allChecksShown" class="self-start" :count="checks.length" data-testid="request-activity-toggle" />
        </template>
      </ActivityCard>

      <p
        v-if="currentError && !showCancelConfirm"
        data-testid="my-request-action-error"
        class="mt-3 rounded-[12px] border border-status-rejected-soft bg-status-rejected-soft px-4 py-3 text-[13px] text-status-rejected"
      >
        {{ errorMessage(t, te, currentError) }}
      </p>

      <!-- The one action on a SentBack request: corrections and resubmission happen in the wizard. -->
      <div v-if="isSentBack" class="mt-4">
        <button
          type="button"
          data-testid="update-application"
          class="rounded-[10px] bg-accent px-5 py-2 text-[14px] font-medium text-white"
          @click="onUpdateApplication"
        >
          {{ t('applicant.requestDetails.updateApplication') }}
        </button>
      </div>

      <!-- Footer: contacting the team on every status, and the viewer's way out while there still is one. -->
      <RequestFooter
        data-testid="status-footer"
        class="mt-6"
        :contact-href="contactHref"
        :action="footerAction"
        @action="onFooterAction"
      />

      <RefuseToSignModal
        :visible="confirmingRefuse"
        :requestor-name="current.applicantName ?? ''"
        @cancel="confirmingRefuse = false"
        @confirm="confirmRefuse"
      />

      <!-- Confirm modal for "Cancel application": backdrop click and Escape both dismiss without cancelling. -->
      <div
        v-if="showCancelConfirm"
        ref="cancelDialog"
        tabindex="-1"
        data-testid="cancel-application-modal"
        class="fixed inset-0 z-20 flex items-center justify-center bg-sidebar/50 p-6 focus:outline-none"
        role="dialog"
        aria-modal="true"
        :aria-label="t('applicant.apply.card.cancelConfirm.title')"
        @keydown.esc="dismissCancel"
      >
        <div class="absolute inset-0" @click="dismissCancel"></div>
        <div class="relative w-full max-w-modal rounded-modal bg-white p-8 shadow-modal">
          <h2 class="text-modal-title font-bold tracking-[-0.01em] text-ink">
            {{ t('applicant.apply.card.cancelConfirm.title') }}
          </h2>
          <p class="mt-2 text-[13.5px] text-ink-secondary">
            {{ t('applicant.apply.card.cancelConfirm.body') }}
          </p>
          <p
            v-if="currentError"
            data-testid="cancel-application-error"
            class="mt-3 rounded-[10px] border border-status-rejected-soft bg-status-rejected-soft px-3 py-2 text-[13px] text-status-rejected"
          >
            {{ errorMessage(t, te, currentError) }}
          </p>
          <div class="mt-5 flex gap-3">
            <button
              type="button"
              data-testid="cancel-application-dismiss"
              class="min-h-9 rounded-control border border-line-strong px-4 py-2 text-meta leading-tight font-medium text-ink"
              @click="dismissCancel"
            >
              {{ t('applicant.apply.card.cancelConfirm.dismiss') }}
            </button>
            <button
              type="button"
              data-testid="cancel-application-confirm"
              :disabled="cancelling"
              class="min-h-9 rounded-control bg-status-rejected px-4 py-2 text-meta leading-tight font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              @click="confirmCancel"
            >
              {{ t('applicant.apply.card.cancelConfirm.confirm') }}
            </button>
          </div>
        </div>
      </div>
    </template>

    <DocumentPreviewModal
      v-if="previewDocument"
      :document-id="documentId(previewDocument)"
      :file-name="documentName(previewDocument)"
      @close="closePreview"
    />
    <EvidenceDetailsModal
      v-if="openedCheck?.extract"
      :evidence="openedCheck.extract"
      :heading="t('applicant.requestDetails.activity.tradeRegister.details', { register: openedCheck.register })"
      @close="openedCheck = null"
    />
  </section>
</template>
