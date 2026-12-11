<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'

import StepYourDetails from './StepYourDetails.vue'
import StepVerification from './StepVerification.vue'
import StepComplete from './StepComplete.vue'
import ChangesRequestedCallout from '@/components/ChangesRequestedCallout.vue'
import {
  isWizardStep1Valid,
  storedIdentifierFields,
  toEditRequest,
  usableIdentityName,
  type WizardForm,
} from './wizardForm'
import {
  allowWizardDraftWrites,
  clearWizardDraft,
  readWizardDraft,
  wizardDraftUserKey,
  writeWizardDraft,
} from '@/lib/wizardDraftStorage'
import { useMyRequestsStore } from '@/stores/myRequests'
import { ctnOnboarding } from '@/data/ctnOnboarding'
import { errorMessage } from '@/lib/errorTranslations'
import { useAuthStore } from '@/stores/auth'
import {
  hasVerificationOnFile,
  registerExtractIdentifierId,
  uploadedDocuments,
  uploadedRegisterExtracts,
  type WizardStepKey,
} from '@/lib/wizardVerification'
import { checkLabel } from '@/lib/checkLabel'
import { submitBlockerPresentation, withoutRedundantBlockers, type BlockerField } from '@/lib/submitBlockers'
import { rejectedItems, type RejectedItem } from '@/lib/rejectedItems'
import { signedTermsVersion } from '@/lib/signedTermsVersion'
import { regionName } from '@/lib/format'
import { onboardingDataSource, type FieldOption, type IntakeCountry, type SubmitBlocker } from '@/data'
import {
  REGISTRATION_COUNTRIES,
  type RegistrationCountryCode,
} from '@/lib/registrationCountries'

/**
 * The applicant 3-step application wizard over the created request (TDR-CORE-0057).
 * Anonymous intake lands the request in Draft; the applicant logs in, enriches
 * it here, and the final Submit is the Draft->Submitted lifecycle transition
 * that enters the review queue.
 *
 * Step 1 issues the enrich PUT; Step 2 is the verification screen (COMP-262:
 * eHerkenning step-up or document upload, with the step-up outcome); Step 3 is
 * an editable summary + terms whose Submit, on a Draft, saves the final edits
 * and then transitions Draft->Submitted. Step navigation is progressive:
 * Step 1 must be complete to unlock Step 2, and Step 2 requires verification
 * on file to unlock Step 3 (verification is Step 2's completeness). Once unlocked, steps remain accessible for navigation.
 *
 * `step` and `stepUpOutcome` arrive as route-query props: the BFF step-up
 * (COMP-261) returns to `?step=2&stepup=<outcome>`, so the wizard opens on the
 * right step and Step 2 renders the matched/mismatch/abandoned/insufficient-assurance/missing-kvk state.
 */
const props = defineProps<{ id: string; stepParam?: string; stepUpOutcome?: string }>()

const { t, te, locale } = useI18n()
const router = useRouter()
const store = useMyRequestsStore()
const { current, currentLoaded, currentError, currentBlockers, saving } = storeToRefs(store)
const authStore = useAuthStore()
const { user: authUser } = storeToRefs(authStore)

// Loaded during setup, not onMounted: loadOne drops a different request from the
// store's current slot synchronously, so the watches below never see (and redirect
// on) a request left there by another page.
store.currentError = null
store.currentBlockers = []
store.loadOne(props.id)
watch(
  () => props.id,
  (id) => {
    // The route reuses this view for another request: mirror the one being left while it is still
    // `current`, as loadOne drops it from the store synchronously.
    flushDraft()
    store.loadOne(id)
  },
)

const emptyForm = (): WizardForm => ({
  legalName: '',
  street: '',
  houseNumber: '',
  addition: '',
  postalCode: '',
  city: '',
  representativeName: '',
  representativeRole: '',
  representativePhone: '',
  website: '',
  identifier: {},
})

/** Local edit buffer, seeded from the loaded request. */
const form = ref<WizardForm>(emptyForm())
const termsAccepted = ref(false)

/**
 * The answers as the server holds them: seeded with the form, moved by every successful save and
 * by a stored identifier the code fills in. The form equal to them has nothing unsaved, whatever the
 * code itself wrote into it.
 */
const saved = ref<{ form: WizardForm; termsAccepted: boolean }>({ form: emptyForm(), termsAccepted: false })

const isSentBack = computed(() => current.value?.status === 'SentBack')

/** What the review rejected, listed under the note; empty outside SentBack. */
const rejected = computed(() =>
  isSentBack.value && current.value ? rejectedItems(current.value) : [],
)
const hasRejectedTerms = (items: readonly RejectedItem[]) => items.some((item) => item.kind === 'terms')
const termsRejected = computed(() => hasRejectedTerms(rejected.value))

/** The country the edit PUT dispatches to (the request's own intake country). */
const editCountry = computed<IntakeCountry>(
  () => (current.value?.intakeCountry as IntakeCountry | undefined) ?? 'NL',
)

/**
 * The register identifier is editable only while the request is Created or
 * InProgress; once it is submitted into NeedsReview (or beyond, SentBack
 * included) it is frozen and shown read-only (D3/COMP-287, COMP-410).
 */
const identifierEditable = computed(
  () => current.value?.status === 'Created' || current.value?.status === 'InProgress',
)

/**
 * DE's register courts, from the intake descriptor as the register form loads
 * them (COMP-810): the court picker's options, and the code table that reads a
 * stored EUID's court back by name. Loaded only while a German identifier is
 * editable; a failed load leaves the court a free-text field, as before.
 */
const courtOptions = ref<readonly FieldOption[]>([])
watch(
  [editCountry, identifierEditable],
  async ([country, editable]) => {
    if (country !== 'DE' || !editable || courtOptions.value.length > 0) return
    try {
      const descriptor = await onboardingDataSource.lookupIntakeDescriptor('DE')
      courtOptions.value = descriptor.fieldOptions.registerCourt ?? []
    } catch {
      courtOptions.value = []
    }
  },
  { immediate: true },
)

/** The stored register identifier in national format: the field's seed, and what an unchanged value is. */
const storedIdentifier = computed(() =>
  storedIdentifierFields(
    current.value?.identifiers?.[0]?.identifierUri,
    editCountry.value,
    courtOptions.value,
  ),
)

/**
 * Set by the wizard's own exits (Cancel, Submit, the redirect off a request that
 * is no longer editable): they have saved or have nothing to save, so the
 * route-leave save must not run a second time.
 */
let leavingOnPurpose = false

/**
 * The unsaved answers are mirrored to localStorage under the signed-in user and
 * this request, so a refresh or closed tab does not lose them. Without an
 * identity there is no key, and nothing is mirrored rather than shared.
 */
const draftUser = () => wizardDraftUserKey(authUser.value)
const EDITABLE_STATUSES = ['Created', 'InProgress', 'SentBack']

const sameAnswers = (a: WizardForm, b: WizardForm) => {
  const { identifier: aId, ...aRest } = a
  const { identifier: bId, ...bRest } = b
  if ((Object.keys(aRest) as (keyof typeof aRest)[]).some((key) => aRest[key] !== bRest[key])) return false
  return [...new Set([...Object.keys(aId), ...Object.keys(bId)])].every(
    (key) => (aId[key] ?? '') === (bId[key] ?? ''),
  )
}
/** Whether the applicant has answers the server does not hold. */
const isDirty = () =>
  termsAccepted.value !== saved.value.termsAccepted || !sameAnswers(form.value, saved.value.form)
const copyOf = (answers: WizardForm): WizardForm => ({ ...answers, identifier: { ...answers.identifier } })

let draftTimer: ReturnType<typeof setTimeout> | undefined
const DRAFT_DEBOUNCE_MS = 400
/** Set once Submit succeeds: the request has left the wizard, and nothing about it is mirrored again. */
let submitted = false
allowWizardDraftWrites()

/**
 * Mirrors the unsaved answers for the request loaded now, or removes its entry when nothing is
 * unsaved. A request without a server `updatedAt` has no version to check a mirror against, so it is
 * not mirrored at all rather than restored blind; neither is one no longer editable.
 */
function flushDraft() {
  clearTimeout(draftTimer)
  draftTimer = undefined
  const user = draftUser()
  const request = current.value
  if (submitted || !user || !request || !EDITABLE_STATUSES.includes(request.status ?? '')) return
  if (!isDirty() || !request.updatedAt) {
    clearWizardDraft(user, request.id ?? props.id)
    return
  }
  writeWizardDraft(user, request.id ?? props.id, {
    base: request.updatedAt,
    form: form.value,
    termsAccepted: termsAccepted.value,
  })
}

/** Answers typed against the server copy now loaded, but never saved, come back over its values. */
function restoreDraft() {
  const user = draftUser()
  const request = current.value
  const draft =
    user && request?.updatedAt ? readWizardDraft(user, request.id ?? props.id, request.updatedAt) : null
  if (!draft) return
  form.value = { ...form.value, ...draft.form, identifier: { ...draft.form.identifier } }
  termsAccepted.value = draft.termsAccepted
}

/** The request has left the wizard (submitted, or no longer editable): drop its mirror and any write still pending. */
function discardDraft() {
  clearTimeout(draftTimer)
  draftTimer = undefined
  const user = draftUser()
  const requestId = current.value?.id ?? props.id
  if (user) clearWizardDraft(user, requestId)
}

/**
 * What each blocker field reads from the form, as a primitive so the watch below fires on a
 * changed value only — not when the form object is replaced with the same values (a restored
 * draft, a re-seed). Typed over every {@link BlockerField}, so a field added to the catalog
 * without a reader here does not compile.
 */
const blockerFieldValue: Record<BlockerField, () => string | boolean> = {
  legalName: () => form.value.legalName,
  representativeName: () => form.value.representativeName,
  website: () => form.value.website,
  address: () =>
    JSON.stringify([
      form.value.street,
      form.value.houseNumber,
      form.value.addition,
      form.value.postalCode,
      form.value.city,
    ]),
  // Sorted by key: a restored copy may list the same entries in another order.
  identifier: () =>
    JSON.stringify(Object.entries(form.value.identifier).sort(([a], [b]) => a.localeCompare(b))),
  termsAccepted: () => termsAccepted.value,
}
// A blocker that names a field answers the value that was sent: changing the field drops it, and
// the next refusal brings it back if it still holds.
for (const [field, value] of Object.entries(blockerFieldValue) as [BlockerField, () => string | boolean][]) {
  watch(value, () => store.dropBlockersNaming(field))
}

watch(
  [form, termsAccepted],
  () => {
    clearTimeout(draftTimer)
    draftTimer = setTimeout(flushDraft, DRAFT_DEBOUNCE_MS)
  },
  { deep: true },
)

// The identity can arrive after the request: restore then, unless the applicant has already typed.
watch(draftUser, () => {
  if (!isDirty()) restoreDraft()
})

onBeforeUnmount(flushDraft)

// A refresh or closed tab does not unmount components: flush the debounce as the page goes away.
const flushOnPageHide = () => flushDraft()
const flushWhenHidden = () => {
  if (document.visibilityState === 'hidden') flushDraft()
}
window.addEventListener('pagehide', flushOnPageHide)
document.addEventListener('visibilitychange', flushWhenHidden)
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', flushOnPageHide)
  document.removeEventListener('visibilitychange', flushWhenHidden)
})

watch(
  current,
  (request, oldRequest) => {

    // If the request is already past the editable window (NeedsReview or beyond),
    // redirect to the read-only status page (COMP-902).
    if (request && !EDITABLE_STATUSES.includes(request.status ?? '')) {
      leavingOnPurpose = true
      discardDraft()
      router.replace({ name: 'my-request-details', params: { id: request.id } })
      return
    }

    if (!request) return
    // Only seed the form if the ID changed, or if it's the first time we load.
    // This avoids overwriting the local buffer with (potentially stale) server
    // data while the applicant is still typing.
    if (request.id !== oldRequest?.id) {
      form.value = {
        legalName: request.legalName ?? '',
        street: request.street ?? '',
        houseNumber: request.houseNumber ?? '',
        addition: request.addition ?? '',
        postalCode: request.postalCode ?? '',
        city: request.city ?? '',
        // The stored request already carries a real applicant name in the
        // common case; only when it is unusable (blank, or literally the raw
        // login email/internal applicant username a pre-fix account could carry)
        // does the authenticated identity's own name stand in, subject to the
        // same filter (see usableIdentityName). Empty when neither is usable.
        representativeName:
          usableIdentityName(request.applicantName) || usableIdentityName(authUser.value?.name),
        representativeRole: request.representativeRole ?? '',
        representativePhone: request.representativePhone ?? '',
        website: request.website ?? '',
        identifier: { ...storedIdentifier.value },
      }
      // A rejected signature is no acceptance: the applicant signs again.
      termsAccepted.value =
        Boolean(request.termsAndConditionsSigned) &&
        !(request.status === 'SentBack' && hasRejectedTerms(rejectedItems(request)))
      saved.value = { form: copyOf(form.value), termsAccepted: termsAccepted.value }
      restoreDraft()
    }
  },
  { immediate: true },
)

/**
 * A stored value that arrives after the form was seeded — a court whose name
 * needed the court options, or the identifier a save just re-minted — fills
 * the fields the applicant has not changed; a field they typed in keeps it. It is
 * the server's value, so it is not an unsaved answer either.
 */
watch(storedIdentifier, (stored, previous) => {
  for (const [name, value] of Object.entries(stored)) {
    const entered = form.value.identifier[name] ?? ''
    if (entered === (previous?.[name] ?? '')) form.value.identifier[name] = value
  }
  saved.value = { ...saved.value, form: { ...saved.value.form, identifier: { ...stored } } }
})

/**
 * The country's identifier field config (label/format/options), reused from
 * register, while the identifier is editable; empty once it is frozen, so
 * nothing validates or renders an identifier input then.
 */
const idFields = computed(() => {
  if (!identifierEditable.value) return []
  const fields = REGISTRATION_COUNTRIES[editCountry.value as RegistrationCountryCode]?.idFields ?? []
  return courtOptions.value.length === 0
    ? fields
    : fields.map((field) =>
        field.name === 'registerCourt' ? { ...field, richOptions: courtOptions.value } : field,
      )
})

/** The registry identifier currently on file and the country — shown read-only as context. */
const registryId = computed(() => current.value?.identifiers?.[0]?.label ?? '')
const country = computed(() =>
  regionName(current.value?.countryCode ?? current.value?.intakeCountry, locale.value),
)

export type WizardStep = 1 | 2 | 3

const STEPS: readonly { readonly step: WizardStep; readonly key: WizardStepKey }[] = [
  { step: 1, key: 'yourDetails' },
  { step: 2, key: 'verification' },
  { step: 3, key: 'complete' },
] as const

const isStep1Valid = computed(() =>
  isWizardStep1Valid(form.value, editCountry.value, idFields.value),
)
/**
 * Step 1 as the server holds it. A restored draft can leave Step 1 invalid on screen, but the steps
 * the saved request reached stay open, so the route's step (the step-up's return to Step 2) holds.
 */
const isSavedStep1Valid = computed(() =>
  isWizardStep1Valid(saved.value.form, editCountry.value, idFields.value),
)

const isStep2Verified = computed(() => hasVerificationOnFile(current.value))

const maxUnlockedStep = ref<WizardStep>(1)

function isStepAvailable(targetStep: WizardStep): boolean {
  return targetStep <= maxUnlockedStep.value
}

/** Opens on the step the route asks for (the step-up returns to step 2), else Step 1. */
const initialStepParam = Number(props.stepParam)
const initialStep: WizardStep =
  initialStepParam === 2 || initialStepParam === 3 ? initialStepParam : 1
const step = ref<WizardStep>(initialStep)

/** The active step's key: it picks the h1 and lead drawn in the rail's card. */
const activeKey = computed<WizardStepKey>(
  () => STEPS.find((entry) => entry.step === step.value)?.key ?? 'yourDetails',
)

watch(
  [currentLoaded, isStep1Valid, isSavedStep1Valid, isStep2Verified],
  ([loaded, s1Valid, savedS1Valid, s2Verified]) => {
    if (!loaded) return
    if ((s1Valid || savedS1Valid) && maxUnlockedStep.value < 2) {
      maxUnlockedStep.value = 2
    }
    if (maxUnlockedStep.value >= 2 && s2Verified) {
      maxUnlockedStep.value = 3
    }
    if (step.value > maxUnlockedStep.value) {
      step.value = maxUnlockedStep.value
    }
  },
  { immediate: true },
)

/**
 * Progressive navigation between the three steps (TDR-CORE-0057).
 * Forward transitions require prerequisite steps to be completed; once unlocked,
 * steps remain accessible for navigation. Navigation calls are ignored if an
 * auto-save is currently in flight (`saving.value`). Leaving Step 1 forward
 * auto-saves to the backend so progress is never lost before redirects or reload.
 */
async function goto(next: WizardStep) {
  if (saving.value) return
  if (!isStepAvailable(next)) return

  if (step.value === 1 && next > 1) {
    const saved = await onSave()
    if (!saved) return
  }

  step.value = next
}

/**
 * A rejected-item line asks for the step where its fix happens. The terms are
 * signed on Step 3, which verification gates: with none on file the applicant
 * lands on Step 2 instead, told to verify first, rather than on a link that
 * does nothing.
 */
const verifyFirst = ref(false)

async function openRejectedStep(target: WizardStep) {
  verifyFirst.value = false
  if (target === 3 && !isStepAvailable(3) && isStepAvailable(2)) {
    verifyFirst.value = true
    await goto(2)
    return
  }
  await goto(target)
}

/** The identifier a Step-2 document upload attaches evidence to (fixed at intake). */
const identifierId = computed(() => current.value?.identifiers?.[0]?.id)
const assuranceLevel = computed(() => current.value?.evidenceDetails?.assuranceLevel)
/**
 * The verification documents on file — the `Document` evidences only. Registry
 * enrichment writes its own evidences (RegisterExtract, KvkCheck, …) on the same
 * identifier, so counting every evidence claimed a document had been uploaded on
 * every enriched request (COMP-329).
 */
const documents = computed(() => uploadedDocuments(current.value))

/** Step 2 "Upload document": post the verification document, then reload. */
function onUploadEvidence(file: File) {
  if (identifierId.value) store.uploadEvidence(props.id, identifierId.value, file)
}

/** The KBO number a BE register extract is uploaded against; undefined outside BE. */
const registerExtractTarget = computed(() => registerExtractIdentifierId(current.value))
const registerExtracts = computed(() => uploadedRegisterExtracts(current.value))

/** Step 2 "Upload register extract": post it against the KBO number, then reload. */
function onUploadRegisterExtract(file: File) {
  if (registerExtractTarget.value) {
    store.uploadEvidence(props.id, registerExtractTarget.value, file, 'register-extract')
  }
}

/** Persist the edits (per-country PUT) without leaving the wizard; Next and Cancel both autosave through it. */
async function onSave() {
  // A save that fails keeps the mirror, so the answers the server refused survive a refresh.
  flushDraft()
  // What the PUT carries, fixed now: the form stays editable while it is in flight.
  const sent = copyOf(form.value)
  const edit = toEditRequest(sent, editCountry.value, { storedIdentifier: storedIdentifier.value })
  const ok = await store.saveForLater(props.id, (requestId) => ctnOnboarding.editMyOnboardingRequest(requestId, edit))
  if (ok) {
    // The server now holds what was sent — no terms, which only Submit signs — and its reloaded
    // identifier. Anything typed during the save is still unsaved, and the flush keeps it mirrored
    // against the new version; with nothing left over it removes the entry.
    saved.value = {
      form: { ...sent, identifier: { ...storedIdentifier.value } },
      termsAccepted: saved.value.termsAccepted,
    }
    flushDraft()
  }
  return ok
}

/** Step 1 "Cancel": the edits are saved, then the applicant returns to the list. */
async function onCancel() {
  if (await onSave()) {
    leavingOnPurpose = true
    router.push('/my-requests')
  }
}

/**
 * Any other way off the wizard through the router (breadcrumb, sidebar, topbar)
 * saves the draft first, with the same permissive save Cancel uses, so the
 * autosave note is true. A failed save cancels the navigation and leaves the
 * store's inline error on screen. Closing the browser tab is not a route change
 * and is not covered.
 */
onBeforeRouteLeave(async () => {
  if (leavingOnPurpose || !currentLoaded.value || !current.value) return true
  if (!EDITABLE_STATUSES.includes(current.value.status ?? '')) return true
  return await onSave()
})

const stepYourDetails = ref<InstanceType<typeof StepYourDetails> | null>(null)

/** Whether an editable register identifier has a part left empty. */
const identifierIncomplete = computed(() =>
  idFields.value.some((field) => (form.value.identifier[field.name] ?? '').trim() === ''),
)

/**
 * Step 3 "Submit": save the final edits (T&C flag included), then — for a
 * Created or InProgress request — transition it straight into NeedsReview
 * (COMP-252, COMP-410: the same submit act also claims the request for review).
 * A SentBack request
 * is resubmitted the same way, back into NeedsReview. Save and transition are
 * chained in the store so a failed save never submits stale data. A request
 * in any other status has nothing to submit, so its Submit stays a plain save. On
 * a clean result, leave the wizard for the applications list; on failure, stay
 * put so the error banner is seen. Completeness is otherwise the backend's
 * call (its named blockers, COMP-791), with one exception: an editable
 * register identifier left with an empty part sends nothing, because blank
 * cannot mean "keep the stored one" — the applicant is taken back to Step 1
 * with its errors shown.
 */
async function onSubmit() {
  if (identifierIncomplete.value) {
    step.value = 1
    stepYourDetails.value?.revealErrors()
    return
  }
  const edit = toEditRequest(form.value, editCountry.value, {
    signedTermsAndConditions: termsAccepted.value,
    storedIdentifier: storedIdentifier.value,
  })
  const save = (requestId: string) => ctnOnboarding.editMyOnboardingRequest(requestId, edit)
  flushDraft()
  const status = current.value?.status
  const ok =
    status === 'Created' || status === 'InProgress'
      ? await store.submit(props.id, save)
      : status === 'SentBack'
        ? await store.resubmit(props.id, save)
        : await store.saveForLater(props.id, save)
  if (ok) {
    leavingOnPurpose = true
    submitted = true
    discardDraft()
    router.push('/my-requests')
  }
}

const notFound = computed(() => currentLoaded.value && !current.value)

/**
 * The named submit-blocking checks a COMP-346 refusal carried (empty for
 * every other kind of failure — the plain `currentError` banner still renders
 * unchanged in that case, COMP-347).
 */
const shownBlockers = computed(() => withoutRedundantBlockers(currentBlockers.value))
const blockerLabel = (blocker: SubmitBlocker): string => {
  const presentation = submitBlockerPresentation(blocker)
  if (presentation.translationKey) return t(presentation.translationKey)
  // Not a blocker this wizard words itself: the catalog's own check sentence, then the backend's English message.
  return checkLabel(t, te, { ...blocker, defaultMessage: presentation.fallbackMessage ?? blocker.message })
}
const blockerStep = (blocker: SubmitBlocker): 1 | 2 | 3 | undefined =>
  submitBlockerPresentation(blocker).step
</script>

<template>
  <section data-testid="application-wizard" class="mx-auto max-w-full px-5 py-10 desktop:max-w-[720px] desktop:px-9">
    <nav
      data-testid="wizard-breadcrumb"
      :aria-label="t('common.breadcrumb')"
      class="mb-4 flex items-center gap-2 text-[12.5px]"
    >
      <RouterLink to="/my-requests" data-testid="wizard-breadcrumb-list" class="text-ink-secondary hover:text-accent">
        {{ t('applicant.apply.breadcrumb') }}
      </RouterLink>
      <template v-if="current?.legalName">
        <span aria-hidden="true" class="text-ink-secondary">/</span>
        <span data-testid="wizard-breadcrumb-current" aria-current="page" class="font-semibold text-ink">
          {{ current.legalName }}
        </span>
      </template>
    </nav>

    <p v-if="notFound" data-testid="wizard-not-found" class="mt-6 text-[14px] text-ink-secondary">
      {{ t('applicant.apply.notFound') }}
    </p>

    <template v-else-if="current">
      <!-- One card: the step rail, then the active step's h1 and lead (TDR-CORE-0057). -->
      <div
        data-testid="wizard-step-card"
        class="mb-5 rounded-[14px] border border-line bg-white px-6 py-5"
      >
        <ol data-testid="wizard-step-nav" class="mb-6 flex items-center">
          <li
            v-for="{ step: stepNum, key } in STEPS"
            :key="key"
            class="flex items-center"
            :class="stepNum > 1 ? 'min-w-0 flex-1' : ''"
          >
            <span
              v-if="stepNum > 1"
              data-testid="wizard-step-connector"
              aria-hidden="true"
              class="mx-2 h-[2px] min-w-4 flex-1 rounded-full"
              :class="step >= stepNum ? 'bg-accent' : 'bg-line'"
            />
            <button
              type="button"
              data-testid="wizard-step-tab"
              :data-step="stepNum"
              :data-active="step === stepNum ? 'true' : 'false'"
              :disabled="!isStepAvailable(stepNum) || saving"
              :aria-disabled="!isStepAvailable(stepNum) || saving ? 'true' : undefined"
              :aria-current="step === stepNum ? 'step' : undefined"
              class="flex items-center gap-2 text-[12.5px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
              :class="step >= stepNum ? 'text-ink' : 'text-ink-secondary'"
              @click="goto(stepNum)"
            >
              <span
                data-testid="wizard-step-circle"
                class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[12.5px] font-semibold"
                :class="
                  step >= stepNum
                    ? 'border-accent bg-accent text-white'
                    : 'border-line-strong bg-white text-ink-secondary'
                "
              >
                {{ stepNum }}
              </span>
              <span>{{ t(`applicant.apply.nav.${key}`) }}</span>
            </button>
          </li>
        </ol>
        <h1 class="mb-1 text-[26px] font-bold tracking-[-0.02em] text-ink">
          {{ t(`applicant.apply.${activeKey}.heading`) }}
        </h1>
        <p data-testid="wizard-step-lead" class="text-[14px] text-ink-secondary">
          {{ t(`applicant.apply.${activeKey}.lead`) }}
        </p>
      </div>

      <!-- The reviewer's note stays above the steps, outside their v-show
           panels, so every step shows it while the request is SentBack. -->
      <ChangesRequestedCallout
        v-if="isSentBack"
        class="mb-5"
        :note="current.lastDecisionNote"
        :items="rejected"
        @open-step="openRejectedStep"
      />

      <div
        v-if="shownBlockers.length > 0"
        data-testid="wizard-action-error"
        class="mb-4 rounded-[12px] border border-status-rejected-soft bg-status-rejected-soft px-4 py-3 text-[13px] text-status-rejected"
      >
        <!-- Loud tier (COMP-791): every returned blocker, naming the step it
             belongs to. A blocker for the step currently open renders inline
             here with no link — the applicant is already looking at it; one
             for a different step gets a jump button, and one with no step at
             all (a form-level check, not tied to any field) is just listed. -->
        <p class="mb-2 font-medium">{{ t('applicant.apply.blockers.heading') }}</p>
        <ul class="list-disc space-y-1 pl-5">
          <li
            v-for="blocker in shownBlockers"
            :key="blocker.checkId"
            data-testid="wizard-blocker"
            :data-check-id="blocker.checkId"
          >
            <button
              v-if="blockerStep(blocker) && blockerStep(blocker) !== step"
              type="button"
              data-testid="wizard-blocker-jump"
              :disabled="!isStepAvailable(blockerStep(blocker)!) || saving"
              :aria-disabled="!isStepAvailable(blockerStep(blocker)!) || saving ? 'true' : undefined"
              class="text-left underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline"
              @click="goto(blockerStep(blocker)!)"
            >
              {{ t('applicant.apply.blockers.stepPrefix', { step: blockerStep(blocker) }) }}
              {{ blockerLabel(blocker) }}
            </button>
            <span v-else data-testid="wizard-blocker-inline">{{ blockerLabel(blocker) }}</span>
          </li>
        </ul>
      </div>
      <p
        v-else-if="currentError"
        data-testid="wizard-action-error"
        class="mb-4 rounded-[12px] border border-status-rejected-soft bg-status-rejected-soft px-4 py-3 text-[13px] text-status-rejected"
      >
        {{ errorMessage(t, te, currentError) }}
      </p>

      <StepYourDetails
        v-show="step === 1"
        ref="stepYourDetails"
        :key="props.id"
        v-model:form="form"
        :registry-id="registryId"
        :country="country"
        :country-code="editCountry"
        :id-fields="idFields"
        :identifier-editable="identifierEditable"
        :saving="saving"
        @cancel="onCancel"
        @next="goto(2)"
      />
      <StepVerification
        v-show="step === 2"
        :key="props.id"
        :request-id="props.id"
        :country="editCountry"
        :organisation="current?.legalName"
        :identifier-id="identifierId"
        :step-up-outcome="props.stepUpOutcome"
        :matched="Boolean(current?.evidenceDetails?.matched)"
        :assurance-level="assuranceLevel"
        :documents="documents"
        :uploading="saving"
        :verified="isStep2Verified"
        :verify-first="verifyFirst"
        :register-extract-identifier-id="registerExtractTarget"
        :register-extracts="registerExtracts"
        @upload="onUploadEvidence"
        @upload-register-extract="onUploadRegisterExtract"
        @previous="goto(1)"
        @next="goto(3)"
      />
      <StepComplete
        v-show="step === 3"
        :key="props.id"
        v-model:form="form"
        v-model:terms-accepted="termsAccepted"
        :registry-id="registryId"
        :country="country"
        :saving="saving"
        :documents="documents"
        :assurance-level="assuranceLevel"
        :evidence-details="current?.evidenceDetails"
        :resubmitting="isSentBack"
        :terms-rejected="termsRejected"
        :signed-terms-version="current ? signedTermsVersion(current) : undefined"
        @submit="onSubmit"
        @previous="goto(2)"
        @edit="goto"
      />
    </template>
  </section>
</template>
