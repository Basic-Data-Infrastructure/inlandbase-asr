<script setup lang="ts">
import ehLogo from '@/assets/logos/eherkenning.png'
import euFlag from '@/assets/logos/eu-flag.svg'
import { computed, nextTick, reactive, ref, useSlots, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import {
  type AdminOnboardingRequest,
  type AssessmentChange,
  type AssessmentOverride,
  type OnboardingRequestAsks,
  type CheckResult,
  type Evaluation,
  type Evidence,
  type OnboardingActivity,
} from '@/data'
import ReasonVerdict from '@/components/ReasonVerdict.vue'
import ToneMark from '@/components/ToneMark.vue'
import ChangedNote, { type ChangedNoteProps } from '@/components/ChangedNote.vue'
import DataCard, { type DataCardRow } from '@/components/DataCard.vue'
import SourceHead from '@/components/SourceHead.vue'
import StatusChip from '@/components/StatusChip.vue'
import { changeNote, findingsOf, isDropped, overrideLine, withChanges } from '@/lib/assessmentChanges'
import ReviewGuideDrawer from './ReviewGuideDrawer.vue'
import SortDocumentsStep from './SortDocumentsStep.vue'
import ParticipantCheckStep from './ParticipantCheckStep.vue'
import type { DocumentKinds } from '@/composables/useDocumentKinds'
import { checkLabel } from '@/lib/checkLabel'
import { errorMessage } from '@/lib/errorTranslations'
import type { DocumentOption } from '@/components/ProofDocumentList.vue'
import { actorLabel } from '@/lib/actorLabel'
import { evidenceDetailActor } from '@/lib/evidenceVocabulary'
import { formatDate, formatTime } from '@/lib/format'
import { ADMIN_JUDGEMENT_TYPE } from '@/lib/judgementRecord'
import {
  extractDetailsOf,
  identifierRow,
  registerExtractRows,
  type ExtractDetails,
  type IdentifierKey,
  type IdentifierState,
} from '@/lib/registerCards'
import { reviewDocumentLabel, reviewDocumentMeta } from '@/lib/reviewDocument'
import { IDENTITY_TYPE_ID } from '@/lib/documentTypes'
import {
  acceptCompletesStep,
  CHECK_TITLE_KEY,
  checkTone,
  COMPANY_DECISION_IDS,
  IDENTIFIER_CHECK_ID,
  isAnsweredOnRow,
  participantCheck,
  reviewProgress,
  toneLabelKey,
  type ReviewStep,
  type ReviewTone,
  type Verdict,
} from '@/lib/reviewSteps'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'

/**
 * The review on Request details, in three steps: Organisation, then the contact person's identity, then signing
 * authority. Each step is one of the evaluation's acceptance decisions; each row is one of its checks, with what the
 * register or the applicant supplied in a grey box under it, and a reason box with Accept / Reject on the rows an
 * administrator judges. A step is good once its decision is verified: steps 1 and 2 by the administrator's own answer
 * on the step, step 3 by the same answer that accepts its last open check, or by approving it once every check holds.
 * Approving past a step that is not good is the decision bar's override, not this component's. A country without a
 * identity step (currently Belgium) shows two steps, numbered by position.
 */
const props = defineProps<{
  request: AdminOnboardingRequest
  evaluation: Evaluation | undefined
  /** Every evidence row of the request, with its details (the byId read). */
  documents: readonly Evidence[]
  decidable: boolean
  /** The country's own name for the register identifier, e.g. "KvK number". */
  registerIdLabel: string
  /** The request's activity feed, where the reason given with a step's verdict and the EUID's verdict is read back. */
  activities?: readonly OnboardingActivity[]
  /** The register could not be reached and returned no extract: step 1's register row says so, in red. */
  registerFailed?: boolean
  /** When the identifiers were last fetched: the grey line under the identifiers card's title. */
  identifiersFetchedAt?: string
  /**
   * The documents sorted by kind: the review opens with step 0, "check the documents", when one has no kind, keeps
   * steps 1 to 3 locked until every document has a kind, and every answer names the evidence it rests on.
   */
  kinds: DocumentKinds
  /**
   * A participant's reassessment rather than a request's review: the steps show what the checks found, compared with
   * the baseline, and nobody answers a check or a step here. Only the organisation is assessed again: who signed, and
   * whether they may, was settled at the admission. Holds the line that names the baseline, the changes, and the
   * overrides that still stand.
   */
  reassessment?: {
    readonly baseline: string
    readonly changes: readonly AssessmentChange[]
    readonly overrides: readonly AssessmentOverride[]
    /** Closed with nothing against the participant: the admin settled the changed values. */
    readonly settled: boolean
    /** Decided, whatever the outcome: what still does not hold then reads as such, no longer as under review. */
    readonly decided: boolean
    /** The country's register is not queried: the admin compares the extract by hand. */
    readonly byHand: boolean
  }
}>()

const emit = defineEmits<{
  /** A write landed; the evaluation, the documents and the activity need a fresh read. */
  changed: []
  /** A row's value names a document to look at, e.g. the signed terms' version. */
  open: [evidence: Evidence]
  /** Step 0's "show in the panel": the Documents panel shows the documents without a kind. */
  showUntagged: []
}>()

const { t, te, locale } = useI18n()
const requests = useOnboardingRequestsStore()

/**
 * The review's steps. An expired extract fails "entry present", which would read step 1 as rejected; nobody rejected
 * it, the extract only has to be fetched again, so the step stays under review.
 */
const progress = computed(() => {
  const read = lockedBySorting(reviewProgress(props.evaluation))
  if (!extractExpired.value) return read
  return {
    ...read,
    steps: read.steps.map((step) =>
      step.number === 1 && step.tone === 'rejected' && step.decision.validationStatus !== 'Rejected'
        ? { ...step, tone: 'toReview' as const }
        : step,
    ),
  }
})

// ---- Documents sorted by kind ---------------------------------------------------------------------------------------

/** Step 0 is not done: steps 1 to 3 wait for every document to have a kind. */
const sortingOpen = computed(() => !props.kinds.sorted.value)

/**
 * Step 0 shows only when a document arrived without a kind: the wizard asks one for every upload, so a request it sent
 * has none open. Once shown it stays, also when the last kind is given, so the steps do not jump.
 */
const sortStepShown = ref(false)
watch(
  () => props.kinds.untagged.value.length,
  (open) => {
    if (open > 0) sortStepShown.value = true
  },
  { immediate: true },
)

function lockedBySorting(read: ReturnType<typeof reviewProgress>): ReturnType<typeof reviewProgress> {
  if (!sortingOpen.value) return read
  return { ...read, steps: read.steps.map((step) => (step.tone === 'good' ? step : { ...step, tone: 'locked' as const })) }
}

const automaticExtract = computed(() =>
  props.documents.find((evidence) => evidence.type === 'RegisterExtract' && evidence.source === 'Automatic' && !evidence.supersededAt),
)

/** Whether a document's kind counts for this step, so it starts ticked as the step's proof. */
function countsFor(step: ReviewStep, evidence: Evidence): boolean {
  const kinds = props.kinds
  // An identity document counts for the identity step, or for the signing step where the country has none (as the ID copy).
  const idStep = progress.value.steps.some((candidate) => candidate.number === 2) ? 2 : 3
  return kinds.stepsOf(evidence).map((number) => (number === 2 ? idStep : number)).includes(step.number)
}

/** A document's name: the one the administrator gave it in this visit, else its file name. */
const fileNameOf = (evidence: Evidence) =>
  props.kinds.nameOf(evidence) ??
  (evidence.details as { fileName?: string } | undefined)?.fileName ??
  reviewDocumentLabel(t, te, evidence)

/**
 * What an answer on this step can rest on: every document of the request, the applicant's and the administrator's,
 * each by its name. The ones that count for the step start ticked: the register's extract where it proves the step
 * (the organisation and who may sign), the power of attorney and the ID copy for the identity step, and every
 * document whose kind counts for it. The administrator may tick any other.
 */
function proofOptions(step: ReviewStep): DocumentOption[] {
  // The ID copy proves who signs: the identity step's, or the signing step's where the country has no identity step.
  const idStep = progress.value.steps.some((candidate) => candidate.number === 2) ? 2 : 3
  const extract = automaticExtract.value
    ? [{ id: automaticExtract.value.id ?? '', title: t('evidence.type.RegisterExtract'), meta: '', kind: 'register-extract', suggested: step.number !== 2 }]
    : []
  const powerOfAttorney = mandate.value
    ? [{ id: mandate.value.id ?? '', title: fileNameOf(mandate.value), meta: '', suggested: step.number === idStep }]
    : []
  const idCopy = props.kinds.idCopy.value
  const identityCopy = idCopy
    ? [{ id: idCopy.id ?? '', title: fileNameOf(idCopy), meta: '', kind: IDENTITY_TYPE_ID, suggested: step.number === idStep }]
    : []
  return [
    ...extract,
    ...powerOfAttorney,
    ...identityCopy,
    ...props.kinds.sortable.value.map((evidence) => ({
      id: evidence.id ?? '',
      title: fileNameOf(evidence),
      meta: reviewDocumentMeta(t, locale.value, evidence, props.request.legalName),
      kind: props.kinds.kindOf(evidence),
      suggested: countsFor(step, evidence),
    })),
  ]
}

/** "Already a participant?", on its own card above the steps; never part of step 1. */
const participant = computed(() => participantCheck(props.evaluation))

/**
 * Steps 2 and 3 that a matched eHerkenning settled: green by themselves, and the administrator cannot change them, so
 * they show no answer box.
 */
function settledByEherkenning(step: ReviewStep): boolean {
  return !!eHerkenning.value && step.number !== 1 && step.tone === 'good'
}

/** A done step the administrator accepted can be opened again: Accept clicked again takes it back. */
function reopenOf(step: ReviewStep): (() => Promise<boolean>) | undefined {
  if (!props.decidable || pending.value || settledByEherkenning(step)) return undefined
  if (step.decision.validationStatus !== 'Verified') return undefined
  return () => write(step, stepBox(step), () => requests.reopenDecision(requestId(), step.decision.id ?? ''))
}

/** A check's accepted answer is taken back with its step: the EUID's verdict on the identifier is final. */
function reopenRow(step: ReviewStep, check: CheckResult): (() => Promise<boolean>) | undefined {
  if (check.checkId === IDENTIFIER_CHECK_ID || rowAnswer(step, check) !== 'accepted') return undefined
  if (!props.decidable || pending.value || settledByEherkenning(step)) return undefined
  return () => write(step, checkBox(check), () => requests.reopenDecision(requestId(), step.decision.id ?? ''))
}

/** "How the review works": the drawer explaining the steps and the three decisions, opened from the title row. */
const howReviewWorksOpen = ref(false)
const howReviewWorksButtonRef = ref<HTMLElement | null>(null)

const TONE_TEXT: Record<ReviewTone, string> = {
  good: 'text-status-approved',
  toReview: 'text-status-review',
  waiting: 'text-status-review',
  locked: 'text-ink-muted',
  rejected: 'text-status-rejected',
}


/**
 * A reassessment's step, from its checks and its identifiers: good when every one holds and no changed value
 * is left to settle, waiting while one has no answer, else to review. A failed one an admin set aside earlier asks
 * nothing again. Where the admin compares by hand, it waits for the decision. Once decided, a check that fails or a
 * document that expired or is missing makes it red.
 */
function reassessedTone(step: ReviewStep): ReviewTone {
  const checks = [...step.checks, ...step.minor].filter((check) => !(check.outcome === 'FAILED' && overrideOf(check)))
  if (props.reassessment?.decided && checks.some((check) => check.outcome === 'FAILED' || evidenceGap(check))) return 'rejected'
  const tones = checks.map(foundTone)
  if (tones.includes('waiting')) return 'waiting'
  const toSettle =
    !props.reassessment?.settled &&
    (props.reassessment?.byHand || findingsOf(props.reassessment?.changes ?? [], props.evaluation).some(({ kind }) => kind === 'changed'))
  return !toSettle && tones.every((tone) => tone === 'good') ? 'good' : 'toReview'
}

/** The steps as the page shows them: a reassessment's tones come from its checks. */
const shownSteps = computed(() =>
  props.reassessment
    ? progress.value.steps.filter((step) => step.number === 1).map((step) => ({ ...step, tone: reassessedTone(step) }))
    : progress.value.steps,
)

// ---- Changes since the baseline (a reassessment) ------------------------------------------------------------------

/** A check's own outcome changed: the note under its title. */
function checkChange(check: CheckResult): ChangedNoteProps | undefined {
  const own = (props.reassessment?.changes ?? []).filter((change) => change.checkId === check.checkId && !change.field && !change.evidence)
  const finding = findingsOf(own, props.evaluation)[0]
  const changed = finding && changeNote(t, date, finding)
  const override = overrideOf(check)
  return changed && override ? { ...changed, override: overrideLine(t, override) } : changed
}

/** The check was added since the assessment it is compared with. */
const isAdded = (check: CheckResult) =>
  !!props.reassessment?.changes.some((change) => change.added && change.checkId === check.checkId)

/** An admin's earlier override that still stands on a check. */
const overrideOf = (check: CheckResult) =>
  props.reassessment?.overrides.find((override) => override.checkId === check.checkId)

/** Rows with what the reassessment says on them: a changed value coloured, a new check, a standing override. */
const markChanges = <T,>(rows: DataCardRow<T>[]) =>
  props.reassessment ? withChanges(t, date, rows, props.reassessment, props.evaluation) : rows

function stepBadgeClass(step: ReviewStep): string {
  if (step.tone === 'good') return 'border-status-approved bg-status-approved text-white'
  if (step.tone === 'rejected') return 'border-status-rejected bg-status-rejected text-white'
  if (step.tone === 'locked') return 'border-line-strong text-ink-muted'
  return 'border-accent text-accent'
}

// ---- What the register and the applicant supplied -----------------------------------------------------------------

const live = (type: string) => props.documents.find((evidence) => evidence.type === type && !evidence.supersededAt)
const registerExtract = computed(() => live('RegisterExtract'))
/** The register's extract has expired: the service then reports it on "entry present" instead of "active". */
const extractExpired = computed(() => registerExtract.value?.validationStatus === 'Expired')
/** The check that carries the register's extract in step 1: "active", or "entry present" once the extract expired. */
const carriesExtract = (check: CheckResult) =>
  check.checkId === 'register.active' || (check.checkId === 'register.entry-present' && extractExpired.value)
/** The register's own data; empty for an uploaded extract, which is a file rather than structured data. */
const extract = computed<ExtractDetails>(() => extractDetailsOf(registerExtract.value?.details))
const mandate = computed(() => live('Mandate'))
const signature = computed(() => live('TermsAndConditionsSignature'))
const eHerkenning = computed(() =>
  props.request.evidenceDetails?.type === 'EHerkenning' && props.request.evidenceDetails.matched
    ? props.request.evidenceDetails
    : undefined,
)

const date = (iso: string | null | undefined) => (iso ? formatDate(iso, locale.value) : '')

/** The request's EUID, which a German review verifies by hand. */
const euidIdentifier = computed(() =>
  props.request.identifiers?.find((identifier) => identifier.identifierUri?.scheme?.value === 'urn:bdi:legal-id:euid'),
)

/** A row of a check's card; a row that names a document (the signed terms) opens it. */
type BoxRow = DataCardRow<Evidence>

function boxFor(check: CheckResult): BoxRow[] {
  const r = props.request
  switch (carriesExtract(check) ? 'register.active' : check.checkId) {
    case 'register.active':
      // The register's facts, as the KvK's own site lists them; the participant page shows the same rows.
      return registerExtractRows<Evidence>(t, locale.value, extract.value, props.registerIdLabel)
    case IDENTIFIER_CHECK_ID:
      // The applicant's own block, under this row, already shows the name and number they entered.
      if (slots['applicant-entry']) return []
      return [
        {
          label: t('details.review.field.nameEntered'),
          value: r.legalName ?? '—',
        },
        {
          label: t('details.review.field.registerEntered'),
          value: euidIdentifier.value?.label ?? r.identifiers?.[0]?.label ?? '—',
        },
      ]
    case 'identity.signatory-verified':
      return [
        { label: t('details.review.field.signatory'), value: r.applicantName || '—' },
        { label: t('details.review.field.method'), value: t('details.review.check.signatoryIdentity.manual') },
      ]
    case 'verification.on-file':
      // With eHerkenning, this card holds only what eHerkenning returned: who acted is not in it, so no name. What the
      // signatory entered stands in its own card below (PO and lead dev, 14 Dec).
      if (eHerkenning.value) return ehRows()
      return [
        {
          label: t('details.review.field.authorisedSignatory'),
          value: r.applicantName || '—',
        },
        {
          label: t('details.representative.email'),
          value: r.applicantEmail || '—',
        },
        ...controlRows(),
      ]
    case 'terms.signed': {
      const version = (signature.value?.details as { version?: string } | undefined)?.version
      return signature.value
        ? [
            { label: t('details.review.field.version'), value: version ?? '—', opens: signature.value },
            {
              label: t('details.review.field.signedBy'),
              value: [signature.value.createdBy?.name ?? r.applicantName, date(signature.value.createdAt)]
                .filter(Boolean)
                .join(' · '),
            },
          ]
        : []
    }
    case 'terms.signatory-authorized':
      // Signing herself on documents: the documents that show who may sign stand above the answer, nothing else to list.
      if (!mandate.value) return []
      return eHerkenning.value ? [] : controlRows()
    default:
      return []
  }
}

/** What eHerkenning returned: the company acted for and its register number. Its level and date are in the head. */
function ehRows(): BoxRow[] {
  return [
    { label: t('details.review.field.representedCompany'), value: props.request.legalName ?? '—' },
    {
      label: props.registerIdLabel,
      value: extract.value.registrationNumber ?? euidIdentifier.value?.label ?? props.request.identifiers?.[0]?.label ?? '—',
    },
  ]
}

/** What the signatory entered, beside eHerkenning's answer. */
const signatoryEntryRows = computed<BoxRow[]>(() => [
  { label: t('details.representative.name'), value: props.request.applicantName || '—' },
  { label: t('details.representative.email'), value: props.request.applicantEmail || '—' },
])
const hostsSignatoryEntry = (check: CheckResult) => check.checkId === 'verification.on-file' && !!eHerkenning.value

/** How the contact person proved control of the company: eHerkenning or a mandate, never an ID document. */
function controlRows(): BoxRow[] {
  const eh = eHerkenning.value
  // eHerkenning proves control by itself, so a mandate row would only read "—".
  return [
    {
      label: t('details.review.field.eHerkenning'),
      value: eh
        ? t('details.review.field.ehLine', {
            person: props.request.applicantName ?? '—',
            company: props.request.legalName ?? '—',
            level: eh.assuranceLevel ?? '',
          })
        : t('details.review.field.notUsed'),
    },
    ...(eh
      ? []
      : [
            {
              label: t('details.review.field.mandate'),
              value: mandate.value
                ? t('details.review.field.supplied', {
                    date: date(mandate.value.createdAt),
                  })
                : eh
                  ? '—'
                  : t('details.review.field.notSupplied'),
            },
        ]),
  ]
}

// ---- Row titles and descriptions ---------------------------------------------------------------------------------

function titleOf(check: CheckResult): string {
  // One plain title in every state: the row's mark and the line below it say what the state is.
  if (carriesExtract(check)) return t('details.review.check.registerActive.title')
  const key = CHECK_TITLE_KEY[check.checkId ?? '']
  return key ? t(key) : checkLabel(t, te, check)
}

function descriptionOf(check: CheckResult): string {
  const fetched = date(registerExtract.value?.createdAt)
  if (check.checkId === 'register.entry-present' && extractExpired.value) {
    return t('details.review.check.registerActive.expiredDesc')
  }
  switch (check.checkId) {
    case 'register.active':
      // Nothing fetched from the register yet (the lookup failed, or has not run): say so, not a date that is not there.
      if (!registerExtract.value) {
        return props.registerFailed
          ? t('details.review.check.registerActive.fetchFailedDesc')
          : t('details.review.check.registerActive.pendingDesc')
      }
      if (check.outcome === 'FAILED') {
        return extract.value.registrationEndDate
          ? t('details.review.check.registerActive.inactiveDesc', {
              end: date(extract.value.registrationEndDate),
              date: fetched,
            })
          : t('details.review.check.registerActive.inactiveDescNoDate', { date: fetched })
      }
      return t('details.review.check.registerActive.desc', { date: fetched })
    case IDENTIFIER_CHECK_ID:
    case 'register.manual-judgement':
      // No extract to compare with: the card above says it is missing.
      if (evidenceGap(check) === 'Missing') return ''
      return t('details.review.check.registerManual.desc')
    case 'identifier.available':
      return checkTone(check) === 'rejected'
        ? t('details.review.check.notYetParticipant.failedDesc')
        : t('details.review.check.notYetParticipant.desc')
    case 'contact.email-confirmed':
      return t('details.review.check.emailConfirmed.desc')
    case 'identity.signatory-verified':
      return t('details.review.check.signatoryIdentity.descManual')
    case 'verification.on-file':
      if (eHerkenning.value) return t('details.review.check.contactIdentity.descEh')
      return mandate.value
        ? t('details.review.check.contactIdentity.descMandate')
        : t('details.review.check.contactIdentity.descMissing')
    case 'terms.signed':
      return t('details.review.check.termsSigned.desc')
    case 'terms.signatory-authorized':
      if (eHerkenning.value) {
        return t('details.review.check.signatoryAuthorised.descEh', {
          level: eHerkenning.value.assuranceLevel ?? '',
        })
      }
      if (mandate.value) return t('details.review.check.signatoryAuthorised.descMandate')
      return t('details.review.check.signatoryAuthorised.descDocuments')
    default:
      return ''
  }
}

/**
 * The identifiers the system fetched or derived, one row each in one card: EUID, LEI and btw, the KBO number first on
 * a Belgian request whose extract did not come in. Every row says whether its number holds, as a pill; hovering the pill
 * names where the number came from and, when it does not hold, what is wrong (designer, FigJam comment 14).
 */
const IDENTIFIER_ROWS: readonly { readonly checkId: string; readonly key: IdentifierKey; readonly scheme: string }[] = [
  { checkId: 'identifier.kbo.verified', key: 'kbo', scheme: 'urn:iso6523:0208' },
  { checkId: IDENTIFIER_CHECK_ID, key: 'euid', scheme: 'urn:bdi:legal-id:euid' },
  { checkId: 'identifier.lei.verified', key: 'lei', scheme: 'urn:iso6523:0199' },
  { checkId: 'identifier.vat-valid', key: 'vat', scheme: 'urn:bdi:legal-id:vat' },
]

/** The number the system fetched or derived for a scheme; undefined when it has none. */
function fetchedNumber(scheme: string): string | undefined {
  return props.request.identifiers?.find((identifier) => identifier.identifierUri?.scheme?.value === scheme)
    ?.identifierUri?.value
}

/** Where an identifier row stands: its pill's tone and word, and the hover line that says what is wrong, if anything. */
function identifierState(check: CheckResult | undefined, number: string | undefined): { tone: ReviewTone; state: IdentifierState } {
  if (!check || !number || check.outcome === 'NOT_APPLICABLE') return { tone: 'locked', state: 'notFound' }
  if (check.outcome === 'SATISFIED') return { tone: 'good', state: 'verified' }
  if (check.outcome === 'FAILED') return { tone: checkTone(check), state: 'invalid' }
  return { tone: 'waiting', state: 'pending' }
}

/** The rows of the identifiers card. The KBO number has one only when the register's extract, which shows it, did not come in. */
function identifierRows(step: ReviewStep): DataCardRow[] {
  return IDENTIFIER_ROWS.flatMap(({ checkId, key, scheme }) => {
    if (key === 'kbo' && (registerExtract.value || props.request.intakeCountry !== 'BE')) return []
    // A check that stops approval is a row of its own in the step (a German EUID), so it is not repeated here.
    if (step.checks.some((check) => check.checkId === checkId)) return []
    if (props.reassessment && isDropped(props.evaluation, props.reassessment.changes, checkId)) return []
    const check = step.minor.find((candidate) => candidate.checkId === checkId)
    const number = fetchedNumber(scheme)
    const { tone, state } = identifierState(check, number)
    return [
      identifierRow(t, {
        key,
        number,
        state,
        tone,
        reason: state === 'verified' ? undefined : check?.awaitingStepFailureReason ?? undefined,
      }),
    ]
  })
}

/**
 * The register never answered (the KvK fetch failed): step 1 waits on a check nobody can run, so the administrator may
 * accept it by hand, on a linked document, which accepting then requires.
 */
function checkedByHand(step: ReviewStep): boolean {
  return step.number === 1 && !!props.registerFailed
}



// ---- Who answers a row -------------------------------------------------------------------------------------------

/** The judgement recorded on a check, read from its attestations; undefined while none stands. */
function judgementOf(check: CheckResult) {
  return check.evidence?.find((attestation) => attestation.evidenceType === ADMIN_JUDGEMENT_TYPE)
}

/** Accept / Reject show on a row the administrator answers: while it waits for her, and after, pressed. */
function showsVerdict(check: CheckResult): boolean {
  return isAnsweredOnRow(check) && (checkTone(check) === 'toReview' || !!answeredBy(check))
}

/** A row's box, where its step is not one eHerkenning settled; a reassessment has none. */
const rowShowsVerdict = (step: ReviewStep, check: CheckResult) =>
  !props.reassessment && !settledByEherkenning(step) && showsVerdict(check)

/** A row's pair takes clicks only while the request is open and the step neither locked nor done. */
function verdictLocked(step: ReviewStep): boolean {
  return !props.decidable || pending.value || step.tone === 'good' || step.tone === 'locked'
}

/** A step's own verdict, as its box shows it: accepted once good, rejected once refused. */
function stepAnswer(step: ReviewStep): Verdict | undefined {
  if (step.tone === 'good') return 'accepted'
  if (step.decision.validationStatus === 'Rejected') return 'rejected'
  return undefined
}

/**
 * The minor checks join the register's block of step 1, under their own small heading, rather than a block of their
 * own: the first row after "not yet a participant", which leads the step.
 */
function minorIn(step: ReviewStep, check: CheckResult): boolean {
  if (step.number !== 1 || identifierRows(step).length === 0) return false
  const host = step.checks.find((candidate) => candidate.checkId !== 'identifier.available') ?? step.checks[0]
  return host === check
}

/** The document a check of a reassessment leans on is expired or missing. */
const evidenceGap = (check: CheckResult) =>
  props.reassessment?.changes.find((change) => change.checkId === check.checkId && change.evidence)?.evidence?.state

/** What a reassessment's check found: never good on a document that expired or is missing. */
const foundTone = (check: CheckResult): ReviewTone => {
  const tone = checkTone(check)
  return tone === 'good' && evidenceGap(check) ? 'toReview' : tone
}

/**
 * A row's mark. The contact person's step shows no tick until the administrator accepted it: a mandate on file is not
 * yet a checked identity.
 */
function rowTone(step: ReviewStep, check: CheckResult): ReviewTone {
  // A reassessment answers nothing: a row shows what its check found.
  if (props.reassessment) return foundTone(check)
  // No extract: red until the administrator accepted the step by hand, on documents.
  if (check.checkId === 'register.active' && props.registerFailed && !registerExtract.value) {
    return step.tone === 'good' ? 'good' : 'rejected'
  }
  const tone = checkTone(check)
  // The step's only box: its answer is the row's, so a rejected or accepted step marks the row the same.
  if (tone === 'toReview' && rowSettlesStep(step) && (step.tone === 'rejected' || step.tone === 'good')) return step.tone
  // Green only once the administrator accepted the step: a check the system passed still waits for her. A locked
  // step, or a request no longer under review, shows a dash; an open step a question mark.
  if (tone === 'good' && step.tone !== 'good') {
    return step.tone === 'locked' || !props.decidable ? 'locked' : 'toReview'
  }
  return tone
}

/** The row records her answer: accepted or rejected, by judgement or on the identifier. */
function answeredBy(check: CheckResult): Verdict | undefined {
  if (check.checkId === IDENTIFIER_CHECK_ID) {
    if (euidIdentifier.value?.validationStatus === 'Verified') return 'accepted'
    if (euidIdentifier.value?.validationStatus === 'Rejected') return 'rejected'
    return undefined
  }
  const judgement = judgementOf(check)
  if (!judgement) return undefined
  return judgement.support === 'Supported' ? 'accepted' : 'rejected'
}

// ---- Writes ------------------------------------------------------------------------------------------------------

const pending = ref(false)

/**
 * Why a box's last write failed, by the box's field test id. It is said in the box itself, where the button was
 * pressed, not in a banner at the top of the page that may be out of view; the typed reason stays in the box.
 */
const boxErrors = reactive<Record<string, string>>({})

/**
 * Runs a write started from `box`. A write of two steps can move its failure to another box with `failIn`: once the
 * first write has landed, the box pressed reads only, so a failure of the second belongs where it can be tried again.
 */
async function write(step: ReviewStep, box: string, action: (failIn: (other: string) => void) => Promise<unknown>): Promise<boolean> {
  if (pending.value) return false
  pending.value = true
  answeredStep = step.number
  let target = box
  delete boxErrors[box]
  try {
    await action((other) => {
      target = other
      delete boxErrors[other]
    })
    return true
  } catch (error) {
    answeredStep = undefined
    boxErrors[target] = errorMessage(t, te, error)
    return false
  } finally {
    pending.value = false
    // Read again even after a failure: the first of two writes may have landed, and the page must show it.
    emit('changed')
  }
}

const requestId = () => props.request.id ?? ''

/** The field test id of a check's reason box, and of a step's: also the key its write error is kept under. */
const checkBox = (check: CheckResult) => `review-reason-${check.checkId}`
const stepBox = (step: ReviewStep) => `review-reason-step-${step.number}`

function answer(check: CheckResult, verdict: 'Approved' | 'Rejected', reason: string, documentIds: readonly string[]) {
  // The EUID is answered on the identifier itself, as the service's identifier verify and reject do; the check
  // follows the identifier's status. It is final.
  if (check.checkId === IDENTIFIER_CHECK_ID && euidIdentifier.value?.id) {
    const id = euidIdentifier.value.id
    return verdict === 'Approved'
      ? requests.verifyIdentifier(requestId(), id, reason)
      : requests.rejectIdentifier(requestId(), id, reason)
  }
  return requests.recordJudgement(
    requestId(),
    check.checkId ?? '',
    verdict,
    reason,
    documentIds[0] ?? mandate.value?.id,
  )
}

/**
 * Answers a check with the reason the administrator typed. Accepting a step's last open check verifies the step with
 * that reason too.
 */
function submitCheck(step: ReviewStep, check: CheckResult) {
  return (verdict: Verdict, reason: string, documentIds: readonly string[]) =>
    write(step, checkBox(check), async (failIn) => {
      await linkDocuments(checkBox(check), documentIds)
      await answer(check, verdict === 'accepted' ? 'Approved' : 'Rejected', reason, documentIds)
      if (verdict === 'accepted' && acceptCompletesStep(step, check.checkId ?? '')) {
        // The check's answer stands now; if the step's own does not, the step's box says so, where it can be approved.
        failIn(stepBox(step))
        await requests.verifyDecision(requestId(), step.decision.id ?? '', reason)
      } else if (verdict === 'rejected' && rowSettlesStep(step)) {
        // The row is the step's only box, so its rejection is the step's too.
        failIn(stepBox(step))
        await requests.rejectDecision(requestId(), step.decision.id ?? '', reason)
      }
    })
}

/** Answers a step itself: step 1's own verdict, or approving a later step whose checks are all good. */
function submitStep(step: ReviewStep) {
  return (verdict: Verdict, reason: string, documentIds: readonly string[]) =>
    write(step, stepBox(step), async () => {
      await linkDocuments(stepBox(step), documentIds)
      await (verdict === 'accepted'
        ? requests.verifyDecision(requestId(), step.decision.id ?? '', reason)
        : requests.rejectDecision(requestId(), step.decision.id ?? '', reason))
    })
}

// ---- Documents linked to an answer -------------------------------------------------------------------------------

/**
 * The documents linked to each answered box, by the box's field test id. Read again whenever the activity moves,
 * which every write does.
 */
const links = ref<Record<string, string[]>>({})

async function readLinks() {
  if (!props.request.id) return
  try {
    links.value = await requests.listReviewDocumentLinks(props.request.id)
  } catch {
    links.value = {}
  }
}

watch(() => [props.request.id, props.activities], readLinks, { immediate: true })

async function linkDocuments(box: string, documentIds: readonly string[]) {
  if (documentIds.length === 0) return
  await requests.linkReviewDocuments(requestId(), box, documentIds)
  links.value = { ...links.value, [box]: [...documentIds] }
}

/** A linked document's chip was clicked: show it in the document viewer. */
function openDocument(documentId: string) {
  const evidence = props.documents.find((document) => document.id === documentId)
  if (evidence) emit('open', evidence)
}

// ---- Reasons read back -------------------------------------------------------------------------------------------

interface SavedReason {
  readonly text?: string
  /** When the answer was given: date and time. */
  readonly at?: string
  /** The administrator who gave it, by full name. */
  readonly by?: string
}

const dateTime = (iso: string) => `${formatDate(iso, locale.value)} · ${formatTime(iso, locale.value)}`

/** The newest feed event of one of `kinds` whose detail is `detail`, as the reason it carried, when and by whom. */
function savedFrom(kinds: readonly string[], detail: string | undefined): SavedReason {
  if (!detail) return {}
  const event = (props.activities ?? [])
    .filter((activity) => kinds.includes(activity.kind ?? '') && activity.reason === detail)
    .sort((a, b) => (b.occurredAt ?? '').localeCompare(a.occurredAt ?? ''))[0]
  return {
    text: event?.verdictReason ?? undefined,
    at: event?.occurredAt ? dateTime(event.occurredAt) : undefined,
    by: event?.actorName ?? undefined,
  }
}

const DECISION_KINDS = ['decision-verified', 'decision-rejected']
const IDENTIFIER_KINDS = ['identifier-verified', 'identifier-rejected']

/** A step's verdict carries its decision's id on the feed, so its reason can be found again. */
const stepReason = (step: ReviewStep) => savedFrom(DECISION_KINDS, step.decision.id)

/**
 * A judged check's answer, read off the request's own judgement row: the check's judgement attestation names that
 * row, which says who judged, when and why, so a page loaded again still shows them. Without such a row in the read,
 * the box shows the answer and invents nothing about it.
 */
function judgementReason(check: CheckResult): SavedReason {
  const evidenceId = judgementOf(check)?.evidenceId
  const row = evidenceId ? props.request.judgements?.find((judgement) => judgement.id === evidenceId) : undefined
  const { judgedBy, judgedAt, rationale } = (row?.details ?? {}) as Record<string, unknown>
  return {
    text: rationale == null ? undefined : String(rationale),
    at: typeof judgedAt === 'string' && judgedAt ? dateTime(judgedAt) : undefined,
    by: actorLabel(t, evidenceDetailActor(judgedBy) ?? {}) ?? undefined,
  }
}

/** The reason on a check's row: the EUID's from the feed, by its label; a judged check's from its judgement row. */
/** A row that is its step's only box shows the step's answer and reason when the row holds none of its own. */
function rowAnswer(step: ReviewStep, check: CheckResult): Verdict | undefined {
  return answeredBy(check) ?? (rowSettlesStep(step) ? stepAnswer(step) : undefined)
}
function rowReason(step: ReviewStep, check: CheckResult): SavedReason {
  const own = checkReason(check)
  return own.text || !rowSettlesStep(step) ? own : stepReason(step)
}

function checkReason(check: CheckResult): SavedReason {
  if (check.checkId === IDENTIFIER_CHECK_ID) return savedFrom(IDENTIFIER_KINDS, euidIdentifier.value?.label)
  return judgementOf(check) ? judgementReason(check) : {}
}

interface StepFooter {
  readonly text: string
  readonly tone: 'plain' | 'good' | 'rejected'
  readonly approve?: string
}

function footerOf(step: ReviewStep): StepFooter {
  if (step.tone === 'good') {
    return {
      // A good step says nothing more: its pill, its number and every check already show it. Only a step set good by
      // hand, with a check still open, says so.
      text: step.overridden ? t('details.review.foot.doneOverride') : '',
      tone: 'good',
    }
  }
  // A request no longer under review: the banner at the top says so, so the step adds no line of its own.
  if (!props.decidable) return { text: '', tone: 'plain' }
  if (step.tone === 'rejected') {
    return {
      // The rejected check already shows its answer and reason, so the step adds no line of its own.
      text: '',
      tone: 'rejected',
    }
  }
  // A locked step waits on the step before it; it asks for nothing yet.
  if (step.tone === 'locked') return { text: '', tone: 'plain' }
  if (step.allChecksGood) {
    return {
      text: t('details.review.foot.allGood'),
      tone: 'plain',
      approve: t(step.number === 1 ? 'details.review.action.approveStep1' : 'details.review.action.approveStep'),
    }
  }
  if (step.number === 1) {
    return {
      text: t('details.review.foot.acceptFirst'),
      tone: 'plain',
      approve: t('details.review.action.approveStep1'),
    }
  }
  // Not good yet: the step's own pill says where it stands, and the request cannot be approved until it is.
  return { text: '', tone: 'plain' }
}

/**
 * Every step shows its box, a locked one too, greyed like its checks; the signing step only once it can be approved,
 * or has been, or has a line to say.
 */
function showsFooter(step: ReviewStep): boolean {
  if (props.reassessment) return false
  if (settledByEherkenning(step)) return false
  if (step.number !== 3) return showsStepBox(step)
  return !!footerOf(step).text || showsStepBox(step)
}

/**
 * The step's one open question is a row the administrator answers itself (Germany's EUID, France's register check): its
 * answer is the step's answer, so the step shows that one box, not a second one under it.
 */
function rowSettlesStep(step: ReviewStep): boolean {
  const answered = step.checks.filter(showsVerdict)
  return answered.length === 1 &&
    !(answeredBy(answered[0]!) && step.decision.validationStatus === 'Pending') &&
    acceptCompletesStep(step, answered[0]!.checkId ?? '')
}

/**
 * The signing step's own box: to approve it once all its checks hold, or its answer once given. A step answered by
 * the same click that answered one of its checks shows that check's box only, not the same answer twice.
 */
function showsStepBox(step: ReviewStep): boolean {
  if (rowSettlesStep(step)) return false
  if (step.number !== 3) return true
  if (stepAnswer(step)) return !step.checks.some((check) => showsVerdict(check) && !!answeredBy(check))
  return !!footerOf(step).approve
}

const FOOTER_TEXT: Record<StepFooter['tone'], string> = {
  good: 'text-status-approved',
  rejected: 'text-status-rejected',
  plain: 'text-ink-secondary',
}

function stepNumberMark(step: ReviewStep): string {
  if (step.tone === 'good') return '✓'
  if (step.tone === 'rejected') return '✕'
  return String(step.position)
}

const slots = useSlots()

/**
 * The checks a step lists. "No participant yet" shows only when it fails: the service blocks a number already in the
 * register anyway, so a passing row tells the administrator nothing.
 */
const shownChecks = (step: ReviewStep) =>
  step.checks.filter((check) => check.checkId !== 'identifier.available' || checkTone(check) !== 'good')
/** Whether this check's box is headed by the register's extract: the register row, when the page passes one in. */
const headsWithExtract = (check: CheckResult) => carriesExtract(check) && !!slots['register-extract']
/**
 * The row the applicant's own entry sits under: the register's row. Where no register is queried (Germany, France)
 * that is the row the administrator checks the register by hand on.
 */
const MANUAL_REGISTER_ROWS: readonly string[] = [IDENTIFIER_CHECK_ID, 'register.manual-judgement']
function hostsApplicant(step: ReviewStep, check: CheckResult): boolean {
  if (carriesExtract(check)) return true
  return MANUAL_REGISTER_ROWS.includes(check.checkId ?? '') && !step.checks.some(carriesExtract)
}
/**
 * The contact person's row is headed by eHerkenning's own card when she signed in with it: the source, recognisable.
 * The signatory's authority, which eHerkenning confirmed too, shows the same head on its own, as proof at a glance; its
 * rows stand in step 2 already (designer).
 */
const EH_HEADED_CHECKS = ['verification.on-file', 'terms.signatory-authorized']
const headsWithEh = (check: CheckResult) => EH_HEADED_CHECKS.includes(check.checkId ?? '') && !!eHerkenning.value

const reviewSection = ref<HTMLElement | null>(null)

/**
 * Documents sorted by kind: a step the admin's answer just completed stays open, and the page glides on to the next
 * step still waiting for an answer, so the review reads top to bottom without folding anything away.
 */
let answeredStep: ReviewStep['number'] | undefined
watch(() => progress.value.steps, async (steps, previousSteps) => {
  const number = answeredStep
  if (number === undefined) return
  const done = steps.find((step) => step.number === number)?.tone === 'good'
  const wasDone = previousSteps.find((step) => step.number === number)?.tone === 'good'
  if (!done) return
  answeredStep = undefined
  if (wasDone) return
  const next = steps.find((step) => step.number > number && step.tone !== 'good' && step.tone !== 'locked')
  if (!next) return
  await nextTick()
  reviewSection.value?.querySelector<HTMLElement>(`[data-testid="review-step-${next.number}"]`)?.scrollIntoView({
    block: 'start',
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
})
</script>

<template>
  <section
    ref="reviewSection"
    data-testid="review-steps"
    :aria-label="reassessment ? t('assessment.title') : t('details.review.title')"
    class="rounded-card border border-line bg-white"
  >
    <div class="flex min-h-13 items-center justify-between gap-3 px-5 pt-5">
      <h2 v-if="reassessment" class="flex items-baseline gap-2 text-panel-title font-bold text-ink">
        <span>{{ t('assessment.title') }}</span>
        <small data-testid="review-baseline" class="text-note font-normal text-ink-muted">{{ reassessment.baseline }}</small>
      </h2>
      <h2 v-else class="text-panel-title font-bold text-ink">
        {{ t('details.review.title') }}
      </h2>
      <button
        v-if="!reassessment"
        ref="howReviewWorksButtonRef"
        type="button"
        data-testid="how-review-works"
        class="cursor-pointer text-note font-medium text-accent hover:underline"
        @click="howReviewWorksOpen = !howReviewWorksOpen"
      >
        {{ t('details.howReviewWorks.link') }}
      </button>
      <ReviewGuideDrawer
        v-if="!reassessment"
        :open="howReviewWorksOpen"
        :trigger-el="howReviewWorksButtonRef"
        :criterion-ids="progress.steps.map((step) => (step.number === 1 ? COMPANY_DECISION_IDS[0]! : (step.decision.id ?? '')))"
        @close="howReviewWorksOpen = false"
      />
    </div>
    <div class="flex flex-col gap-5 p-5 pt-3">
      <!-- Where a reassessment stands: the same card, in the same place, as a request's participant check. -->
      <slot name="notice" />
      <ParticipantCheckStep
        v-if="participant"
        :taken="participant.taken"
        :earlier-termination="(request as OnboardingRequestAsks).earlierTermination"
      />
      <SortDocumentsStep
        v-if="sortStepShown && !reassessment"
        :total="kinds.sortable.value.length"
        :untagged="kinds.untagged.value.length"
        @show-untagged="emit('showUntagged')"
      />
      <article
        v-for="step in shownSteps"
        :key="step.decision.id"
        :data-testid="`review-step-${step.number}`"
        :data-tone="step.tone"
        class="scroll-mt-6 rounded-card bg-canvas pb-5"
      >
        <header class="relative flex items-center gap-3 px-5 pt-5 pb-3">
          <span
            class="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-note font-bold"
            :class="stepBadgeClass(step)"
            aria-hidden="true"
            >{{ stepNumberMark(step) }}</span
          >
          <div class="min-w-0 flex-1">
            <h3 class="text-body-lg font-bold" :class="step.tone === 'locked' ? 'text-ink-muted' : 'text-ink'">
              {{ t(`details.review.step.${step.number}.title`) }}
            </h3>
          </div>
          <span
            v-if="!(sortingOpen && step.tone === 'locked')"
            :data-testid="`review-step-${step.number}-status`"
            class="shrink-0 rounded-pill border px-2.5 py-0.5 text-hint font-semibold whitespace-nowrap"
            :class="[
              TONE_TEXT[step.tone],
              step.tone === 'locked' ? 'border-dashed border-line-strong' : 'border-current',
            ]"
            >{{ t(reassessment && step.tone === 'rejected' ? 'assessment.summary.fails' : toneLabelKey(step.tone)) }}</span
          >
        </header>

        <!-- A locked step shows everything it will ask, greyed and out of reach until step 1 is good, so the
             administrator sees the whole review ahead rather than a closed box. -->
        <div
          :id="`review-step-${step.number}-body`"
          :data-testid="`review-step-${step.number}-body`"
          :inert="step.tone === 'locked'"
          :class="{ 'opacity-50': step.tone === 'locked' }"
        >
          <div
            v-for="check in shownChecks(step)"
            :key="check.checkId"
            :data-testid="`review-check-${check.checkId}`"
            class="relative py-3.5 pr-5 pl-14 last:pb-0"
          >
            <!-- No rules between the checks: the spacing and the white boxes separate them. -->
            <ToneMark :tone="rowTone(step, check)" class="absolute top-3.5 left-5" />
            <div class="flex items-baseline gap-2.5">
              <span class="text-body font-semibold text-ink">
                <!-- Overridden earlier: who and why on hover. The register's own check says it on its row, as the identifiers do. -->
                <ChangedNote
                  v-if="overrideOf(check) && !checkChange(check) && check.checkId !== 'register.active'"
                  :override="overrideLine(t, overrideOf(check)!)"
                  >{{ titleOf(check) }}</ChangedNote
                >
                <template v-else>{{ titleOf(check) }}</template>
              </span>
              <StatusChip v-if="isAdded(check)" tone="active" :label="t('assessment.new')" />
              <!-- Changed since the assessment it is compared with: what it was on hover. -->
              <ChangedNote v-if="checkChange(check)" v-bind="checkChange(check)!" class="text-note font-semibold" />
              <!-- The check's status is its icon; the word is for screen readers only, so the step's pill stays the
                   one visible status label. -->
              <span :data-testid="`review-check-${check.checkId}-status`" class="sr-only">{{
                t(toneLabelKey(rowTone(step, check)))
              }}</span>
            </div>
            <p v-if="descriptionOf(check)" class="mt-0.5 text-label text-ink-muted">
              {{ descriptionOf(check) }}
            </p>

            <!-- What the register or the applicant supplied, open on its row rather than behind a toggle. The
                 register's data appears here only, once on the page; a row that differs from the request is flagged
                 inside it. -->
            <!-- The register's extract itself (fetching again, expiring) or eHerkenning heads the data it returned. -->
            <DataCard
              v-if="headsWithExtract(check) || headsWithEh(check) || boxFor(check).length > 0"
              :rows="markChanges(boxFor(check))"
              :testid="`review-check-${check.checkId}-box`"
              :head-testid="headsWithExtract(check) ? 'review-register-extract' : 'review-eherkenning'"
              flag-testid="review-address-differs"
              :open-testid="`review-open-${check.checkId}`"
              @open="(evidence: Evidence) => emit('open', evidence)"
            >
              <template v-if="headsWithExtract(check) || headsWithEh(check)" #head>
                <slot v-if="headsWithExtract(check)" name="register-extract" />
                <!-- eHerkenning's own answer is the system's: green once the administrator accepted the step. -->
                <SourceHead
                  v-else
                  :logo="ehLogo"
                  title="eHerkenning"
                  :meta="t('details.review.eh.meta', { date: date(eHerkenning?.verifiedAt), level: eHerkenning?.assuranceLevel ?? '' })"
                  :tone="step.tone === 'good' ? 'good' : 'toReview'"
                />
              </template>
            </DataCard>
            <!-- What the signatory entered, its own card under eHerkenning's, so the two compare line by line. -->
            <DataCard
              v-if="hostsSignatoryEntry(check)"
              :rows="signatoryEntryRows"
              :heading="t('details.review.details.signatoryEnteredHeading')"
              testid="review-signatory-entry"
            />
            <!-- What the applicant entered, its own card right under the register's, so the two compare line by line. -->
            <DataCard
              v-if="hostsApplicant(step, check) && slots['applicant-entry']"
              testid="review-applicant-entry"
            >
              <slot name="applicant-entry" />
            </DataCard>
            <!-- The identifiers the system fetched or derived (EUID, LEI, btw): not part of the extract, so a card of their
                 own under it. -->
            <!-- Its numbers come from other sources than the extract (GLEIF, VIES), so the card fetches them again
                 itself; its button lines up under the extract's. -->
            <DataCard
              v-if="minorIn(step, check)"
              :rows="markChanges(identifierRows(step))"
              testid="review-minor-box"
            >
              <!-- Headed like the register's extract, with the EU flag as its logo: these are EU identifiers. -->
              <template #head>
                <SourceHead
                  :logo="euFlag"
                  :title="t('details.review.identifier.heading')"
                  :meta="identifiersFetchedAt ? t('details.review.identifier.meta', { date: date(identifiersFetchedAt) }) : t('details.review.identifier.metaNoDate')"
                >
                  <template v-if="slots['identifiers-refetch']" #actions>
                    <slot name="identifiers-refetch" />
                  </template>
                </SourceHead>
              </template>
            </DataCard>

            <ReasonVerdict
              v-if="rowShowsVerdict(step, check)"
              class="mt-2.5"
              :accept-testid="`review-accept-${check.checkId}`"
              :reject-testid="`review-reject-${check.checkId}`"
              :field-testid="checkBox(check)"
              :answer="rowAnswer(step, check)"
              :saved-reason="rowReason(step, check).text"
              :saved-at="rowReason(step, check).at"
              :saved-by="rowReason(step, check).by"
              :documents="proofOptions(step)"
              documents-required
              :kind-tags="kinds.options.value"
              :linked-documents="links[checkBox(check)]"
              :error="boxErrors[checkBox(check)]"
              :disabled="verdictLocked(step)"
              :submit="submitCheck(step, check)"
              :reopen="reopenRow(step, check)"
              @open="openDocument"
            />
          </div>

          <footer
            v-if="showsFooter(step)"
            :data-testid="`review-step-${step.number}-footer`"
            class="flex flex-col gap-2.5 pt-2.5 pr-5 pl-14 text-label"
            :class="FOOTER_TEXT[footerOf(step).tone]"
          >
            <!-- The organisation and the contact person are answered by the administrator herself, with her own
                 reason. The signing step turns good with its last check, or with a box to approve it once all its
                 checks are good; once answered, the box stays, tinted, with both buttons and the chosen one pressed, as
                 on every other box. -->
            <span v-if="step.number === 3 && footerOf(step).text"
              >{{ footerOf(step).tone === 'good' ? '✓ ' : '' }}{{ footerOf(step).text }}</span
            >
            <ReasonVerdict
              v-if="step.number !== 3 && showsStepBox(step)"
              :accept-testid="`review-approve-step-${step.number}`"
              :reject-testid="`review-reject-step-${step.number}`"
              :field-testid="stepBox(step)"
              :error="boxErrors[stepBox(step)]"
              :answer="stepAnswer(step)"
              :saved-reason="stepReason(step).text"
              :saved-at="stepReason(step).at"
              :saved-by="stepReason(step).by"
              :documents="proofOptions(step)"
              documents-required
              :kind-tags="kinds.options.value"
              :linked-documents="links[stepBox(step)]"
              :disabled="!decidable || pending || step.tone === 'locked'"
              :accept-disabled="!step.acceptable && step.tone !== 'good' && !checkedByHand(step)"
              :submit="submitStep(step)"
              :reopen="reopenOf(step)"
              @open="openDocument"
            />
            <ReasonVerdict
              v-else-if="showsStepBox(step)"
              :accept-testid="`review-approve-step-${step.number}`"
              :reject-testid="`review-reject-step-${step.number}`"
              :field-testid="stepBox(step)"
              :error="boxErrors[stepBox(step)]"
              :answer="stepAnswer(step)"
              :saved-reason="stepReason(step).text"
              :saved-at="stepReason(step).at"
              :saved-by="stepReason(step).by"
              :documents="proofOptions(step)"
              documents-required
              :kind-tags="kinds.options.value"
              :linked-documents="links[stepBox(step)]"
              :disabled="!decidable || pending"
              :accept-disabled="!step.allChecksGood"
              :submit="submitStep(step)"
              :reopen="reopenOf(step)"
              @open="openDocument"
            />
          </footer>
        </div>
      </article>
    </div>

  </section>
</template>
