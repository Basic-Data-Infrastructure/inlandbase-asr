<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'

import StepYourDetails from './StepYourDetails.vue'
import StepVerification from './StepVerification.vue'
import StepComplete from './StepComplete.vue'
import { createVerificationDraft, hasIdentityDocument } from './verificationDraft'
import SentBackNotice from '@/components/SentBackNotice.vue'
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
  uploadedDocuments,
  type WizardStepKey,
} from '@/lib/wizardVerification'
import { checkLabel } from '@/lib/checkLabel'
import { submitBlockerPresentation, withoutRedundantBlockers, type BlockerField } from '@/lib/submitBlockers'
import { rejectedItems, type RejectedItem } from '@/lib/rejectedItems'
import { signedTermsVersion } from '@/lib/signedTermsVersion'
import { refuseToSign, rememberSignatoryInvitation, signatoryInvitationOf } from '@/lib/signatoryInvitation'
import { regionName, shortRef } from '@/lib/format'
import {
  onboardingDataSource,
  type FieldOption,
  type IntakeCountry,
  type OnboardingRequest,
  type SubmitBlocker,
} from '@/data'
import DataCard, { type DataCardRow } from '@/components/DataCard.vue'
import RequestFooter, { type RequestFooterAction } from '@/components/RequestFooter.vue'
import RefuseToSignModal from '@/components/RefuseToSignModal.vue'
import { useToasts } from '@/composables/useToasts'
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
const props = defineProps<{
  id: string
  stepParam?: string
  stepUpOutcome?: string
  /** The viewer is the invited signatory, not the requestor: they check, verify, sign and submit. */
  asSignatory?: boolean
  /** The requestor confirmed "Ik teken zelf" on the status page; Step 2 makes the switch on arrival. */
  signSelf?: boolean
}>()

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

/** The request whose answers the form holds; until it is the loaded one, Step 1 is not judged. */
const seededId = ref<string>()

const isSentBack = computed(() => current.value?.status === 'SentBack')

/** What the review rejected, listed under the note; empty outside SentBack. */
const rejected = computed(() =>
  isSentBack.value && current.value ? rejectedItems(current.value) : [],
)
const hasRejectedTerms = (items: readonly RejectedItem[]) => items.some((item) => item.kind === 'terms')
const termsRejected = computed(() => hasRejectedTerms(rejected.value))

/**
 * A newer terms version became current after the applicant signed, so that signature no longer counts and Step 3
 * asks for a new one. Only on a sent-back request: before the first submit nothing is signed.
 */
const termsChanged = ref(false)

/** What the sent-back message lists: what the review rejected, and changed terms for whoever signs them. */
const sentBackItems = computed<RejectedItem[]>(() =>
  termsChanged.value && !termsRejected.value && !waitsForSignatory.value
    ? [{ kind: 'terms', step: 3 }, ...rejected.value]
    : rejected.value,
)

/** Drops the stored acceptance when it signed another version than the current one. */
async function checkSignedTerms(request: OnboardingRequest) {
  termsChanged.value = false
  const signed = signedTermsVersion(request)
  if (request.status !== 'SentBack' || !signed) return
  const currentTerms = await onboardingDataSource.getCurrentTerms(locale.value).catch(() => null)
  if (current.value?.id !== request.id || !currentTerms?.version || currentTerms.version === signed) return
  termsChanged.value = true
  termsAccepted.value = false
  saved.value.termsAccepted = false
}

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
/** While the courts load, a stored German identifier cannot be read back yet, so Step 1 is not judged. */
const courtsLoading = ref(false)
watch(
  [editCountry, identifierEditable],
  async ([country, editable]) => {
    if (country !== 'DE' || !editable || courtOptions.value.length > 0) return
    courtsLoading.value = true
    try {
      const descriptor = await onboardingDataSource.lookupIntakeDescriptor('DE')
      courtOptions.value = descriptor.fieldOptions.registerCourt ?? []
    } catch {
      courtOptions.value = []
    } finally {
      courtsLoading.value = false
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
      void checkSignedTerms(request)
      seededId.value = request.id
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

/** Mock-only tagging and signer answers survive moving between steps, and reset for another request. */
const verificationDraft = ref(freshVerificationDraft())
watch(() => props.id, () => {
  verificationDraft.value = freshVerificationDraft()
})

/**
 * A new visit's Step 2 answers. A requestor who already invited the signatory comes back to that answer, so the sent
 * invitation shows (to send again, or replace) instead of the question asked afresh.
 */
function freshVerificationDraft() {
  const draft = createVerificationDraft()
  const sent = props.asSignatory ? null : signatoryInvitationOf(props.id)
  if (sent && !draft.invitation) Object.assign(draft, { signer: 'other', invitation: sent })
  return draft
}

/** MOCK DESIGN: a sent, resent or withdrawn invitation is remembered, so the status page and the list can say so. */
watch(
  () => verificationDraft.value.invitation,
  (invitation, before) => {
    if (!props.asSignatory && invitation !== before) rememberSignatoryInvitation(props.id, invitation)
  },
)

/** The requestor invited someone else to sign: the terms and Submit are theirs, so Step 3 only finishes. */
const waitsForSignatory = computed(
  () => !props.asSignatory && verificationDraft.value.signer === 'other' && verificationDraft.value.invitation !== null,
)

/** The requestor's last step after inviting: the request's own page, which says it waits for the signatory. */
async function onFinish() {
  if (!(await onSave())) return
  leavingOnPurpose = true
  router.push({ name: 'my-request-details', params: { id: props.id } })
}

/**
 * Step 2 is answered by eHerkenning or an upload on file; or, when the register confirmed the organisation on Step 1,
 * by the document path's "who signs" alone: the register already shows who may sign, so there is nothing to upload.
 */
const isStep2Verified = computed(() => {
  const draft = verificationDraft.value
  // A requestor who chose someone else to sign is answered by the sent invitation alone: a verification on file
  // (the signatory's, before a resend) must not hand the requestor the terms and Submit.
  if (!props.asSignatory && draft.signer === 'other') return draft.invitation !== null
  if (hasVerificationOnFile(current.value)) return true
  // Outside the Netherlands there is no eHerkenning, so the document path is the only one.
  const documentPath = draft.method === 'document' || (editCountry.value !== 'NL' && draft.method === 'eherkenning')
  if (!documentPath || !draft.registerVouched) return false
  return draft.signer === 'self' ? hasIdentityDocument(draft, documents.value) : draft.signer === 'other' && draft.invitation !== null
})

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
/**
 * MOCK: the step-up "returned" matched. Reload the request, then land on Step 2 with the matched outcome, as the BFF's
 * redirect does; the rest of the query (the signatory view) stays.
 */
async function onMockStepUp() {
  await store.loadOne(props.id)
  await router.replace({ query: { ...router.currentRoute.value.query, step: '2', stepup: 'matched' } })
}

/** The requestor who sent the invitation, as the signatory sees them on landing. */
const inviterRows = computed<DataCardRow[]>(() => [
  { label: t('applicant.apply.signatoryWelcome.name'), value: form.value.representativeName || '—' },
  { label: t('applicant.apply.signatoryWelcome.role'), value: form.value.representativeRole?.trim() || '—' },
  { label: t('applicant.apply.signatoryWelcome.organisation'), value: current.value?.legalName || '—' },
])

/** Step 1 asks the invited signatory to check the organisation, not to enter their own details. */
const signatoryCopy = computed(() => props.asSignatory && step.value === 1)

const activeKey = computed<WizardStepKey>(
  () => STEPS.find((entry) => entry.step === step.value)?.key ?? 'yourDetails',
)

watch(
  [currentLoaded, isStep1Valid, isSavedStep1Valid, isStep2Verified, courtsLoading, seededId],
  ([loaded, s1Valid, savedS1Valid, s2Verified, loadingCourts, seeded]) => {
    // A German request opened on a later step would otherwise drop back to Step 1 before its court is known.
    if (!loaded || loadingCourts) return
    // This can run before the loaded answers reach the form: an empty form would drop a later step to Step 1.
    if (seeded !== current.value?.id) return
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
 * A new answer to "who signs", or a withdrawn invitation, can take Step 2's answer away (the requestor signs
 * themselves now, or is about to send the invitation again): then Step 3 locks again until Step 2 is answered.
 */
watch(
  () => [verificationDraft.value.signer, verificationDraft.value.invitation],
  () => {
    if (!isStep2Verified.value && maxUnlockedStep.value > 2) maxUnlockedStep.value = 2
  },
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
  if (next === 3 && (await stopOnUntagged())) return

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

const stepVerification = ref<InstanceType<typeof StepVerification> | null>(null)

/** Step 3 needs every document typed: an untyped one keeps (or brings) the applicant on Step 2, at that row. */
async function stopOnUntagged(): Promise<boolean> {
  if (!stepVerification.value?.hasUntagged()) return false
  // Step 2 shows first, so the row it focuses is on screen.
  step.value = 2
  await nextTick()
  await stepVerification.value.stopIfUntagged()
  return true
}

/** A link straight to Step 3 (`?step=3`) lands on Step 2 while a document has no type, as the rail and Submit do. */
let landingChecked = false
watch(
  currentLoaded,
  async (loaded) => {
    if (!loaded || landingChecked) return
    landingChecked = true
    await nextTick()
    if (step.value === 3) await stopOnUntagged()
  },
  { immediate: true },
)

/** The sent-back notice's "go to": open the item's step, and for a document, bring its row into view. */
async function openRejectedItem(item: RejectedItem) {
  await openRejectedStep(item.step)
  if (item.kind !== 'document') return
  await nextTick()
  stepVerification.value?.revealDocument(item.evidenceId)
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

/**
 * The invited signatory may say they will not sign on any step, until they have signed. They lose access, so the
 * wizard closes on their list; nothing they typed is saved.
 */
const canRefuse = computed(() => props.asSignatory && !termsAccepted.value)
const confirmingRefuse = ref(false)
const toasts = useToasts()

const footerAction = computed<RequestFooterAction | null>(() =>
  canRefuse.value
    ? {
        question: t('applicant.requestDetails.footer.refuse'),
        label: t('applicant.requestDetails.refuse.action'),
        testid: 'refuse-to-sign',
      }
    : null,
)
const contactHref = computed(
  () => `mailto:?subject=${encodeURIComponent(t('applicant.requestDetails.contactSubject', { ref: shortRef(props.id) }))}`,
)

function confirmRefuse(reason: string) {
  confirmingRefuse.value = false
  refuseToSign(props.id, reason)
  toasts.push(t('applicant.requestDetails.refuse.done'), 'success')
  leavingOnPurpose = true
  router.push({ path: '/my-requests', query: { as: 'signatory' } })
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
  if (await stopOnUntagged()) return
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
    // MOCK DESIGN: the invited signatory stays the signatory on the list (the viewer's role on the request is a backend ask).
    router.push({ path: '/my-requests', query: props.asSignatory ? { as: 'signatory' } : {} })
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
  <section data-testid="application-wizard" class="mx-auto max-w-full px-3 py-10 desktop:max-w-content desktop:px-9">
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
        class="mb-5 rounded-[14px] border border-line bg-white px-5 py-5 desktop:px-6"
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
              <!-- On a phone the rail shows only the numbers, so the names never overlap; a screen reader still hears them. -->
              <span class="max-desktop:sr-only">{{ t(`applicant.apply.nav.${key}`) }}</span>
            </button>
          </li>
        </ol>
        <h1 class="mb-1 text-[26px] font-bold tracking-[-0.02em] text-ink">
          {{ t(`applicant.apply.${activeKey}.${signatoryCopy ? 'signatoryHeading' : 'heading'}`) }}
        </h1>
        <p data-testid="wizard-step-lead" class="text-[14px] text-ink-secondary">
          {{
            activeKey === 'complete' && waitsForSignatory
              ? t('applicant.apply.complete.inviteLead')
              : t(`applicant.apply.${activeKey}.${signatoryCopy ? 'signatoryLead' : 'lead'}`)
          }}
        </p>
      </div>

      <!-- The invited signatory's welcome, on Step 1 where they land from the invitation. -->
      <div
        v-if="props.asSignatory && step === 1"
        data-testid="signatory-welcome"
        class="mb-5 rounded-card border border-line bg-surface p-5 desktop:p-7"
      >
        <h2 class="text-empty-title font-semibold tracking-[-0.01em] text-ink">
          {{ t('applicant.apply.signatoryWelcome.title') }}
        </h2>
        <p class="mt-1 text-body text-ink-secondary">
          {{
            t('applicant.apply.signatoryWelcome.text', {
              inviter: form.representativeName || '—',
              organisation: current.legalName || t('applicant.apply.verification.yourOrganisation'),
            })
          }}
        </p>
        <!-- Who invited them, so the signatory can check it is a real colleague before signing. -->
        <DataCard
          class="mt-4"
          compact
          testid="signatory-welcome-inviter"
          :heading="t('applicant.apply.signatoryWelcome.invitedBy')"
          :rows="inviterRows"
        />
      </div>

      <!-- The reviewer's note stays above the steps, outside their v-show
           panels, so every step shows it while the request is SentBack. -->
      <SentBackNotice
        v-if="isSentBack"
        class="mb-5"
        :note="current.lastDecisionNote"
        :items="sentBackItems"
        @open-item="openRejectedItem"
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
        v-model:verification-draft="verificationDraft"
        :identifier-editable="identifierEditable"
        :saving="saving"
        :documents="documents"
        :identifier-id="identifierId"
        :as-signatory="props.asSignatory"
        @upload="onUploadEvidence"
        @cancel="onCancel"
        @next="goto(2)"
      />
      <StepVerification
        ref="stepVerification"
        v-model:verification-draft="verificationDraft"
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
        :as-signatory="props.asSignatory"
        :sign-self="props.signSelf"
        @upload="onUploadEvidence"
        @previous="goto(1)"
        @next="goto(3)"
        @mock-step-up="onMockStepUp"
      />
      <StepComplete
        :verification-draft="verificationDraft"
        :intake-country="editCountry"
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
        :as-signatory="props.asSignatory"
        :terms-rejected="termsRejected"
        :terms-changed="termsChanged"
        :signed-terms-version="current ? signedTermsVersion(current) : undefined"
        :waits-for-signatory="waitsForSignatory"
        @submit="onSubmit"
        @finish="onFinish"
        @previous="goto(2)"
        @edit="goto"
      />

      <!-- Below every step, apart from the step's own buttons: the same foot as the request's status page. -->
      <RequestFooter
        data-testid="wizard-footer"
        class="mt-14"
        :contact-href="contactHref"
        :action="footerAction"
        @action="confirmingRefuse = true"
      />
      <RefuseToSignModal
        :visible="confirmingRefuse"
        :requestor-name="current?.applicantName || form.representativeName || ''"
        @cancel="confirmingRefuse = false"
        @confirm="confirmRefuse"
      />
    </template>
  </section>
</template>
