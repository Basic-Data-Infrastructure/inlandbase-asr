<script setup lang="ts">
import { computed, nextTick, ref, toRefs } from 'vue'
import { useI18n } from 'vue-i18n'

import ehLogo from '@/assets/logos/eherkenning.png'
import { fullPageNavigate } from '@/lib/navigation'
import { isMockBuild } from '@/data/dataSource'
import { matchMockEherkenning } from '@/data/mock'
import ControlButton from '@/components/ControlButton.vue'
import DocumentTile from '@/components/DocumentTile.vue'
import LucideIcon from '@/components/icons/LucideIcon.vue'
import VerificationDocuments from '@/components/VerificationDocuments.vue'
import type { Evidence, IntakeCountry } from '@/data'
import { applicantDocumentTypes } from '@/lib/documentTypes'
import SignatoryChoice from './SignatoryChoice.vue'
import {
  createVerificationDraft,
  documentScope,
  documentTags,
  hasIdentityDocument,
  type VerificationDraft,
  type VerificationMethod,
} from './verificationDraft'

/**
 * Wizard Step 2 "Verification" (COMP-262, prototype frame m_eherk). Offers the
 * two verification paths D4/D6 define and renders the step-up outcome on return:
 *
 *   - eHerkenning — a FULL-PAGE navigation to the BFF one-shot step-up start
 *     path (`/link/{id}`, COMP-261). It must leave the SPA so the OIDC idp_link
 *     dance owns the page; a fetch/XHR could not follow the Keycloak redirects.
 *     On return the BFF 302s back to Step 2 with `stepup=matched|mismatch|
 *     abandoned|insufficient-assurance|missing-kvk`, which the parent passes in as {@link stepUpOutcome}.
 *   - document upload — the manual-review branch (no volmacht): the applicant picks a
 *     file and the parent posts it to the existing evidence endpoint (emitted
 *     as `upload`), after which the request reports a document on file.
 *
 * The two paths are option tiles and one panel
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
 */
const props = defineProps<{
  requestId: string
  /** The onboarding's country; gates the eHerkenning path (NL only). */
  country: IntakeCountry
  /** The organisation's legal name, named in the could-not-match return. */
  organisation?: string | null
  /** The identifier a document is uploaded against; the upload control hides without it. */
  identifierId?: string
  /** The step-up result the BFF returned, read from the route query by the parent. */
  stepUpOutcome?: string
  /** The request itself carries a matched eHerkenning verification; the address parameter alone never says so. */
  matched?: boolean
  /** eHerkenning assurance level (EHx) to show on a match, when the backend reports one. */
  assuranceLevel?: string | null
  /** The verification documents already uploaded against the request (Document evidences). */
  documents?: Evidence[]
  /** The viewer is the invited signatory: they sign themselves, so "who signs" is not asked. */
  asSignatory?: boolean
  /** The requestor confirmed "Ik teken zelf" on the status page, handed to "who signs". */
  signSelf?: boolean
  /** A save/upload round-trip is in flight; the upload control disables. */
  uploading?: boolean
  /** Whether verification is on file (eHerkenning match or uploaded document), letting Next advance (TDR-CORE-0057). */
  verified?: boolean
  /** Say that verification comes before the terms can be signed again (a sent-back applicant arriving from the terms line). */
  verifyFirst?: boolean
}>()

const emit = defineEmits<{
  next: []
  previous: []
  upload: [file: File]
  /** MOCK: the step-up came back matched without leaving the page. */
  mockStepUp: []
}>()

const { t } = useI18n()

/** Full-page navigation to the BFF step-up start for THIS request (COMP-261). */
function startStepUp() {
  // MOCK DESIGN: no eHerkenning broker in the mock, so the step-up comes straight back matched, as if it worked.
  if (isMockBuild(import.meta.env)) {
    matchMockEherkenning(props.requestId)
    emit('mockStepUp')
    return
  }
  fullPageNavigate(`/link/${props.requestId}`)
}

/**
 * MOCK DESIGN: the NFC + selfie check runs at an external verification service whose provider is not chosen yet
 *, so its start goes nowhere. Like eHerkenning, it will leave the page and come back to this step.
 */
function startIdCheck() {}

/** The documents on file for this step, newest last; Step 1's organisation documents stay on Step 1. */
const documents = computed(() =>
  (props.documents ?? []).filter(
    (document) =>
      !removed.value.has(keyOf(document)) && documentScope(verificationDraft.value, keyOf(document)) === 'signatory',
  ),
)

/** A document row's stable key: the evidence id, else its stored document id. */
function keyOf(document: Evidence): string {
  return document.id ?? documentId(document)
}

/**
 * The type the applicant tagged each document with, by row key. MOCK DESIGN: held
 * for this wizard visit only; the backend stores the document categories per document (backend ask), and the administrator
 * can change them or add more later.
 */
const verificationDraft = defineModel<VerificationDraft>('verificationDraft', { default: createVerificationDraft })
const { removed, signer, invitation, method } = toRefs(verificationDraft.value)
const types = computed(() => applicantDocumentTypes(props.country))

/** The row's picked types, an empty list until the applicant picks one. */
function tagsOf(document: Evidence): string[] {
  return documentTags(verificationDraft.value, keyOf(document), document, types.value.map((type) => type.id))
}

/** Who signs, asked of the requestor before the tiles. MOCK DESIGN: held for this wizard visit, like the tags. */
const signatoryChoice = ref<InstanceType<typeof SignatoryChoice> | null>(null)
/** Whether Next was pressed before "who signs" had a full answer. */
const signatoryAttempted = ref(false)

/**
 * Whether this visit verifies anyone: the invited signatory always, the requestor only when they sign themselves. A
 * requestor who invited someone else verifies nothing; the invitation is all Step 2 asks of them.
 */
const verifiesSigner = computed(() => props.asSignatory || signer.value === 'self')

/** The signer's ID copy, a document tagged as one on the upload path; Next was pressed without it. */
const documentsCard = ref<InstanceType<typeof VerificationDocuments> | null>(null)
const hasIdCopy = computed(() => hasIdentityDocument(verificationDraft.value, props.documents ?? []))
const idCopyAttempted = ref(false)

/** The drop card hands over each accepted file; the parent posts it and the request's documents list it. */
function uploadOne(file: File) {
  emit('upload', file)
}

function documentId(document: Evidence): string {
  return (document.details as { documentId?: string } | undefined)?.documentId ?? ''
}

/** eHerkenning is only wired up for NL onboarding. */
const showEherkenning = computed(() => props.country === 'NL')

/** Whether Next was pressed with a document still untagged; each untagged row then says so. */
const untaggedAttempted = ref(false)
const untagged = computed(() => documents.value.filter((document) => tagsOf(document).length === 0))
const documentList = ref<HTMLElement | null>(null)

/** Whether Next was pressed without verification; the message shows from then until verified. */
const nextAttempted = ref(false)
const verificationOptions = ref<HTMLElement | null>(null)

/** Brings one document's row into view: the sent-back notice's "go to the document" lands on the one to replace. */
async function revealDocument(evidenceId: string | undefined) {
  if (!evidenceId) return
  method.value = 'document'
  await nextTick()
  documentList.value
    ?.querySelector<HTMLElement>(`[data-evidence-id="${CSS.escape(evidenceId)}"]`)
    ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
/**
 * Every way on to Step 3 (Next, the step rail, Submit) stops while a document has no type: says so on the row and
 * focuses it. True when it stopped.
 */
async function stopIfUntagged(): Promise<boolean> {
  if (!untagged.value.length) return false
  untaggedAttempted.value = true
  method.value = 'document'
  await nextTick()
  documentList.value?.querySelector<HTMLElement>('[data-untagged="true"] [data-testid="evidence-type-tag"]')?.focus()
  return true
}
/** Whether a document still has no type: Step 3 waits for it. */
const hasUntagged = () => untagged.value.length > 0
defineExpose({ revealDocument, stopIfUntagged, hasUntagged })

async function onNext() {
  if (!props.asSignatory && signatoryChoice.value && !signatoryChoice.value.complete) {
    signatoryAttempted.value = true
    signatoryChoice.value.focusMissing()
    return
  }
  signatoryAttempted.value = false
  if (!verifiesSigner.value) {
    emit('next')
    return
  }
  if (await stopIfUntagged()) return
  if (activeMethod.value === 'document' && !hasIdCopy.value) {
    idCopyAttempted.value = true
    documentsCard.value?.focus()
    return
  }
  idCopyAttempted.value = false
  if (props.verified) {
    nextAttempted.value = false
    emit('next')
    return
  }
  nextAttempted.value = true
  await nextTick()
  verificationOptions.value?.focus()
}

/**
 * The paths offered, in tile order: eHerkenning first where it exists (NL), then the NFC +
 * selfie check, then document upload as the fallback the register team reviews by hand.
 */
const tileOrder = computed<VerificationMethod[]>(() =>
  showEherkenning.value ? ['eherkenning', 'nfc', 'document'] : ['nfc', 'document'],
)

/** MOCK DESIGN, milestone 1.1: only document upload works yet; the other tiles show, greyed out. */
const unavailableMethods: ReadonlySet<VerificationMethod> = new Set(['eherkenning', 'nfc'])

/** The path whose panel is open; outside NL, or while a path is unavailable, upload opens first. */
const activeMethod = computed<VerificationMethod>(() =>
  tileOrder.value.includes(method.value) && !unavailableMethods.has(method.value) ? method.value : 'document',
)

const organisationName = computed(
  () => props.organisation?.trim() || t('applicant.apply.verification.yourOrganisation'),
)

const tiles = ref<HTMLElement | null>(null)

/**
 * Arrow keys move the radiogroup's selection and focus, wrapping at the ends;
 * only the selected tile is a tab stop (roving tabindex).
 */
async function onTilesKeydown(event: KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
  if (step === undefined) return
  event.preventDefault()
  const order = tileOrder.value.filter((m) => !unavailableMethods.has(m))
  const next = order[(order.indexOf(activeMethod.value) + step + order.length) % order.length]!
  method.value = next
  await nextTick()
  tiles.value?.querySelector<HTMLElement>(`[data-method="${next}"]`)?.focus()
}

const mismatch = computed(() => props.stepUpOutcome === 'mismatch')
const insufficientAssurance = computed(() => props.stepUpOutcome === 'insufficient-assurance')
const missingKvk = computed(() => props.stepUpOutcome === 'missing-kvk')
const abandoned = computed(() => props.stepUpOutcome === 'abandoned')

/** The step-up's outcome as the eHerkenning card shows it, or null before any step-up. */
const eherkenningOutcome = computed(() => {
  if (props.matched) return 'matched'
  if (mismatch.value) return 'mismatch'
  if (insufficientAssurance.value) return 'insufficient-assurance'
  if (missingKvk.value) return 'missing-kvk'
  if (abandoned.value) return 'abandoned'
  return null
})

const eherkenningTitle = computed(() => {
  const base = 'applicant.apply.verification'
  switch (eherkenningOutcome.value) {
    case 'matched': return t(`${base}.outcome.matched.title`)
    case 'mismatch':
    case 'missing-kvk': return t(`${base}.outcome.mismatch.title`, { org: organisationName.value })
    case 'insufficient-assurance': return t(`${base}.outcome.insufficientAssurance.title`)
    case 'abandoned': return t(`${base}.outcome.abandoned.title`)
    default: return t(`${base}.eherkenning.title`)
  }
})

const eherkenningText = computed(() => {
  const base = 'applicant.apply.verification'
  switch (eherkenningOutcome.value) {
    case 'matched': return t(`${base}.eherkenning.descriptionAgain`)
    case 'mismatch':
    case 'missing-kvk': return t(`${base}.outcome.mismatch.detail`, { org: organisationName.value })
    case 'insufficient-assurance': return t(`${base}.outcome.insufficientAssurance.detail`)
    case 'abandoned': return t(`${base}.outcome.abandoned.detail`)
    default: return t(`${base}.eherkenning.description`)
  }
})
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

    <!-- Who signs, first: only the person who signs verifies themselves. The invited signatory is never asked. -->
    <SignatoryChoice
      v-if="!asSignatory"
      ref="signatoryChoice"
      v-model:signer="signer"
      v-model:invitation="invitation"
      class="mb-4"
      :organisation="organisationName"
      :missing="signatoryAttempted"
      :sign-self="signSelf"
    />

    <template v-if="verifiesSigner">
    <!-- Every path stays reachable: a match never retires the upload path, and a document on file never retires
         the step-up. The option tiles choose which panel shows: eHerkenning (NL only), the NFC + selfie
         check, and document upload, as on the onboarding flowchart. -->
    <div
      role="radiogroup"
      :aria-label="t('applicant.apply.verification.lead')"
      ref="tiles"
      data-testid="verification-tiles"
      class="mb-4 grid gap-4"
      :class="tileOrder.length === 3 ? 'desktop:grid-cols-3' : 'desktop:grid-cols-2'"
      @keydown="onTilesKeydown"
    >
      <button
        v-for="tile in tileOrder"
        :key="tile"
        type="button"
        role="radio"
        data-testid="verification-tile"
        :data-method="tile"
        :aria-checked="activeMethod === tile ? 'true' : 'false'"
        :tabindex="activeMethod === tile ? 0 : -1"
        :disabled="unavailableMethods.has(tile)"
        :aria-disabled="unavailableMethods.has(tile) ? 'true' : undefined"
        class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 rounded-[14px] border p-5 text-left aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        :class="
          activeMethod === tile
            ? 'border-accent bg-accent-soft'
            : unavailableMethods.has(tile)
              ? 'border-line bg-surface'
              : 'border-line bg-surface hover:border-line-strong'
        "
        @click="method = tile"
      >
        <!-- eHerkenning shows its own logo, on the same tile the admin portal uses for it. -->
        <DocumentTile v-if="tile === 'eherkenning'" :logo="ehLogo" class="mb-1" />
        <span v-else-if="tile === 'nfc'" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-icon bg-accent-soft text-accent mt-1 mb-2">
          <LucideIcon name="id-card" :size="20" />
        </span>
        <span v-else class="flex h-10 w-10 shrink-0 items-center justify-center rounded-icon bg-accent-soft text-accent mt-1 mb-2">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" /><path d="M14 3v5h5" /><path d="M12 17v-5" /><path d="M9.5 14.5L12 12l2.5 2.5" /></svg>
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
      <!-- Path 1: eHerkenning full-page step-up (NL only). The step-up's outcome shows in this card itself, never as
           a box above the tiles: green with the EHx level on a match, red when refused, plain when abandoned. -->
      <div
        v-if="showEherkenning"
        v-show="activeMethod === 'eherkenning'"
        data-testid="verification-eherkenning"
        :data-outcome="eherkenningOutcome ?? undefined"
        class="flex flex-col items-center rounded-[14px] border p-5 desktop:p-6 text-center"
        :class="
          eherkenningOutcome === 'matched'
            ? 'border-status-approved bg-status-approved-soft'
            : eherkenningOutcome && eherkenningOutcome !== 'abandoned'
              ? 'border-status-rejected bg-status-rejected-soft'
              : 'border-line bg-surface'
        "
      >
        <DocumentTile :logo="ehLogo" class="mb-3" />
        <h2
          :data-testid="eherkenningOutcome ? `stepup-${eherkenningOutcome}` : undefined"
          class="text-[15px] font-semibold"
          :class="
            eherkenningOutcome === 'matched'
              ? 'text-status-approved'
              : eherkenningOutcome && eherkenningOutcome !== 'abandoned'
                ? 'text-status-rejected'
                : 'text-ink'
          "
        >
          {{ eherkenningTitle }}
        </h2>
        <p v-if="matched && assuranceLevel" data-testid="stepup-level" class="mt-1 text-body-sm font-semibold text-ink">
          {{ t('applicant.apply.verification.outcome.matched.detail', { level: assuranceLevel }) }}
        </p>
        <p class="mb-5 mt-1 flex-1 text-[13px] text-ink-secondary">
          {{ eherkenningText }}
        </p>
        <ControlButton
          :data-testid="abandoned ? 'stepup-retry' : 'eherkenning-start'"
          variant="secondary"
          size="lg"
          @click="startStepUp"
        >
          {{
            abandoned
              ? t('applicant.apply.verification.outcome.abandoned.retry')
              : matched
                ? t('applicant.apply.verification.eherkenning.again')
                : t('applicant.apply.verification.eherkenning.start')
          }}
        </ControlButton>
      </div>

      <!-- Path 2: the NFC + selfie check at an external verification service (provider not chosen yet). -->
      <div
        v-show="activeMethod === 'nfc'"
        data-testid="verification-nfc"
        class="flex flex-col items-center rounded-[14px] border border-line bg-surface p-5 desktop:p-6 text-center"
      >
        <span class="mb-3 flex h-12 w-12 items-center justify-center rounded-icon bg-accent-soft text-accent">
          <LucideIcon name="id-card" :size="24" />
        </span>
        <h2 class="text-[15px] font-semibold text-ink">
          {{ t('applicant.apply.verification.nfc.title') }}
        </h2>
        <p class="mb-5 mt-1 flex-1 text-[13px] text-ink-secondary">
          {{ t('applicant.apply.verification.nfc.description') }}
        </p>
        <ControlButton
          data-testid="nfc-start"
          variant="secondary"
          size="lg"
          @click="startIdCheck"
        >
          {{ t('applicant.apply.verification.nfc.start') }}
        </ControlButton>
      </div>

      <!-- Path 3: document upload. The applicant drops any number of files, the ID copy among them, and says for each
           what it IS; what it proves follows from that type, so they never sort files into the register team's review
           steps. With the register vouching, the ID copy is all it asks. -->
      <div v-show="activeMethod === 'document'" ref="documentList">
        <VerificationDocuments
          ref="documentsCard"
          v-model:verification-draft="verificationDraft"
          data-testid="verification-document"
          scope="signatory"
          :documents="props.documents ?? []"
          :country="country"
          :disabled="!identifierId || uploading"
          :untagged-attempted="untaggedAttempted"
          @upload="uploadOne"
        />
      </div>
    </div>

    </template>

    <div class="mt-6 flex flex-col gap-2">
      <div class="flex justify-between">
        <ControlButton
          data-testid="wizard-prev"
          variant="secondary"
          size="lg"
          @click="emit('previous')"
        >
          {{ t('applicant.apply.previous') }}
        </ControlButton>
        <ControlButton
          data-testid="wizard-next"
          variant="primary"
          size="lg"
          @click="onNext"
        >
          {{ t('applicant.apply.next') }}
        </ControlButton>
      </div>
      <p
        v-if="untaggedAttempted && untagged.length"
        data-testid="wizard-untagged-hint"
        role="alert"
        class="self-end text-label text-status-rejected"
      >
        {{ t('applicant.apply.verification.document.tagging.untaggedHint') }}
      </p>
      <p
        v-else-if="signatoryAttempted && signatoryChoice && !signatoryChoice.complete"
        data-testid="wizard-signatory-hint"
        role="alert"
        class="self-end text-label text-status-rejected"
      >
        {{ t('applicant.apply.verification.signatory.hint') }}
      </p>
      <p
        v-else-if="idCopyAttempted && !hasIdCopy"
        data-testid="wizard-id-copy-hint"
        role="alert"
        class="self-end text-label text-status-rejected"
      >
        {{ t('applicant.apply.verification.signatory.errors.idMissing') }}
      </p>
      <p
        v-else-if="verifiesSigner && nextAttempted && !props.verified"
        data-testid="wizard-verification-required-hint"
        role="alert"
        class="self-end text-[12.5px] text-status-rejected"
      >
        {{ t('applicant.apply.verification.verificationRequiredHint') }}
      </p>
    </div>

  </section>
</template>
