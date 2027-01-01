<script lang="ts">
import { registerLogo } from '@/lib/registerLogo'
import DetailHeaderCard from '@/components/DetailHeaderCard.vue'
import StatusBanner, { type BannerLine } from '@/components/StatusBanner.vue'
import { onboardingDataSource, type CheckResult, type AdmissionSummary } from '@/data'

/**
 * Module-scope, not component-scope (COMP-422): keyed by requestId so two
 * instances of this view mounted against the same request — a rapid
 * re-open, or a second mount while the first enrichNow is still in flight —
 * share one in-flight call instead of piling up concurrent runs.
 */
const enrichInFlight = new Map<string, Promise<void>>()

function ensureEnrichedOnce(requestId: string): Promise<void> {
  let inFlight = enrichInFlight.get(requestId)
  if (!inFlight) {
    inFlight = onboardingDataSource
      .enrichNow(requestId)
      .finally(() => enrichInFlight.delete(requestId))
    enrichInFlight.set(requestId, inFlight)
  }
  return inFlight
}
</script>

<script setup lang="ts">
import ActivityCard from '@/components/ActivityCard.vue'

import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import type {
  AdminOnboardingRequest,
  EnrichmentRun,
  ParticipantAssessment,
  ParticipantShownStatus,
  Evaluation,
  Evidence,
  OnboardingActivity,
  OnboardingRequestAsks,
  OnboardingStatus,
} from '@/data'
import { enrichmentFailureReason, enrichmentStepLabel } from '@/lib/enrichmentStepLabel'
import { actorLabel } from '@/lib/actorLabel'
import { enteredAddress } from '@/lib/addressDiffers'
import { formatDate, formatDateTime, regionName, shortRef } from '@/lib/format'
import { REGISTRATION_COUNTRIES, registerIdField, type RegistrationCountryCode } from '@/lib/registrationCountries'
import { evidenceReasonRow, evidenceTypeLabel } from '@/lib/evidenceVocabulary'
import { isMarkerAlreadyApplied, markerErrorMessage, type MarkerVerb } from '@/lib/markerErrors'
import { activityDot, activityLabel, activityVerdictReason } from '@/lib/activityPresentation'
import { presentationFor } from '@/lib/presentationFor'
import { isArchivable } from '@/lib/requestMarkers'
import { reviewDocumentLabel, reviewDocumentMeta } from '@/lib/reviewDocument'
import { decisionOptions, reviewProgress, toneLabelKey, type ReviewTone } from '@/lib/reviewSteps'
import { unoverridableApprovalBlocks } from '@/lib/checkSeverityRules'
import { checkLabel } from '@/lib/checkLabel'
import { useToasts } from '@/composables/useToasts'
import Toast from '@/components/Toast.vue'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { useSettingsStore } from '@/stores/settings'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import EvidenceDetailsModal from '@/components/EvidenceDetailsModal.vue'
import StatusChip from '@/components/StatusChip.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import RequestDetailsSkeleton from '@/components/RequestDetailsSkeleton.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import ColumnSplitter from '@/components/ColumnSplitter.vue'
import DecisionPanel from './DecisionPanel.vue'
import NotesCard from './NotesCard.vue'
import NotesTab from './NotesTab.vue'
import ReviewNoticeCard, { type ReviewNoticeTone } from './ReviewNoticeCard.vue'
import ReviewSteps from './ReviewSteps.vue'
import DocumentKindsPanel from './DocumentKindsPanel.vue'
import DocumentTypeTags from '@/components/DocumentTypeTags.vue'
import { useDocumentKinds } from '@/composables/useDocumentKinds'
import type { IntakeCountry } from '@/data'
import UploadDocumentDialog from './UploadDocumentDialog.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ControlButton from '@/components/ControlButton.vue'
import { errorMessage } from '@/lib/errorTranslations'
import { findingNames, findingsOf, needsLook, standingFailures, type FindingKind } from '@/lib/assessmentChanges'
import MessageBox from '@/components/MessageBox.vue'
import ReassessmentDecisionBar from './ReassessmentDecisionBar.vue'

/**
 * Request-details screen: intake facts, the evidence documents, the live
 * evaluation checklist and the admin decisions. Actions are gated on status
 * exactly like the API's transitions (only UnderReview can be decided, only
 * Submitted can enter review), and reject/send-back demand the decision note
 * the contract requires — the design omitted that input, the contract wins.
 */
const props = defineProps<{
  requestId: string
  /**
   * A participant's reassessment, shown in this screen: `requestId` is then its review record. The page says whose
   * reassessment it is, compares with the baseline, and ends in the reassessment's one decision instead of a request's.
   */
  assessment?: ParticipantAssessment
  /** The reassessed participant's status, shown in the header instead of a request status. */
  participantStatus?: ParticipantShownStatus
}>()
const emit = defineEmits<{
  /** The reassessment changed (resumed, information requested, decided): read it again. */
  assessmentChanged: []
}>()
const admission = ref<AdmissionSummary | null>(null)
watch(() => props.requestId, () => { admission.value = null })

const { t, te, locale } = useI18n()
const requests = useOnboardingRequestsStore()
const settings = useSettingsStore()
const router = useRouter()

/**
 * The read-one view of this request, source of the evidence rows. The shared queue store's
 * request (`request` below) carries the admin-list projection, which never populates an
 * evidence's `details` — only this byId read enriches `Document` evidence with `documentId`.
 * Refreshed on the same trigger as the evaluation/enrichment read below, so it does not need its
 * own guard against the queue store briefly losing the row: that watch key already holds steady while the queue
 * store is mid-refresh.
 */
const requestDetail = ref<AdminOnboardingRequest | undefined>()
// A reassessment's review record is not in the onboarding queue: the page reads it on its own.
const liveRequest = computed(() => (props.assessment ? requestDetail.value : requests.byId(props.requestId)))
/**
 * COMP-908: stable request ref. During a store refresh, the shared list may
 * briefly miss the current request, causing the computed `liveRequest` to become
 * undefined for a tick. We hold onto the last known request object while
 * loading to prevent the whole view from unmounting and wiping local state
 * (like NotesTab input or open modals).
 */
const request = ref<AdminOnboardingRequest | undefined>(liveRequest.value)
watch(
  () => props.requestId,
  (newId) => {
    request.value = requests.byId(newId)
    // The byId view belongs to the previous request; drop it so its documents never show here.
    requestDetail.value = undefined
    // Evaluation, activity feed and enrichment run likewise belong to the previous request.
    evaluation.value = undefined
    activities.value = []
    enrichmentRun.value = undefined
  },
)
watch(liveRequest, (val) => {
  if (val || !requests.loading) {
    request.value = val
  }
})

const evaluation = ref<Evaluation | undefined>()
const enrichmentRun = ref<EnrichmentRun | undefined>()

/** The register's extract that never arrived: the document card's head shows it, in red, with fetching again. */
const FAILED_EXTRACT: Evidence = {
  id: '',
  type: 'RegisterExtract',
  validationStatus: 'Rejected',
  source: 'Automatic',
  reason: null,
  reasonCode: null,
  details: {},
  createdAt: '',
  createdBy: null,
  updatedAt: null,
  supersededAt: null,
  supersededByEvidenceId: null,
}

/**
 * One display line per FAILED enricher outcome — `<step display name>: <its own failureReason>`
 * — so an admin sees which step actually broke. Empty when the run recorded no FAILED outcomes, in
 * which case the banner falls back to a generic message with no reason: the run-level
 * `failureReason` is the joined enricher-level summary and can carry a raw `getName()` value, which
 * the banner never shows.
 */
const failedEnrichmentLines = computed<string[]>(() =>
  (enrichmentRun.value?.enricherOutcomes ?? [])
    .filter((outcome) => outcome.outcome === 'FAILED')
    .map((outcome) => `${enrichmentStepLabel(t, te, outcome)}: ${enrichmentFailureReason(t, te, outcome)}`),
)
/**
 * The request's real, recorded activity feed (COMP-424) — read from the audit trail and the
 * notes table, never derived from the request's current status: an Approved request whose feed
 * still names an earlier send-back renders that event, which a status-derived timeline could not.
 */
const activities = ref<OnboardingActivity[]>([])

const activityItems = computed(() => activities.value.map((event) => ({
  label: activityLabel(t, event),
  reason: activityVerdictReason(t, event),
  date: event.occurredAt ? formatDate(event.occurredAt, locale.value) : '',
  dateTitle: event.occurredAt ? formatDateTime(event.occurredAt, locale.value) : undefined,
  actor: activityActor(event),
  dot: activityDot(event),
})))

onMounted(() => {
  requests.load()
  settings.load()
})

/**
 * Enriches once per mount, on the first tick the request is known (COMP-422)
 * — not on every later status change, so a decision doesn't re-trigger it —
 * then reads the evaluation (now reflecting the fresh run) and the run
 * report. Later ticks (a decision, an evidence verdict, a reminder) take one
 * of two paths. When a store write has left a read matching the request's
 * `updatedAt`, the view shows that read (`requests.readBack`) and re-reads
 * only the activity list. Otherwise it falls back to re-reading both the
 * evaluation and the byId request view, plus the activity list. A switch to
 * another request also reads that request's run report, without enriching it.
 *
 * The enrich call is best-effort: a transport-level failure (expired
 * session, 403, 500, dropped connection) must not stop the evaluation read
 * that follows — this screen showed the stale-but-present evaluation before
 * this ticket, and "fresh rather than stale" must not regress to "nothing
 * rather than stale". A FAILED *run* (the enrichment completed but a check
 * errored) is unaffected: EnrichmentRun.run catches enricher failures and
 * the endpoint still answers 200, so it never reaches this catch.
 */
let enrichedThisMount = false
// A read a store write left before this mount belongs to that earlier visit: the evaluation and evidence
// rows have moved on since, and `updatedAt` does not say so.
requests.forgetRead(props.requestId)
/**
 * The request whose enrichment run was last requested; a watcher tick for any
 * other request reads that request's run.
 */
let enrichmentRunReadFor: string | undefined
// Two sources, compared one by one: a reassessment's request is a fresh read each time, and a new object with the
// same version must not read it all again.
watch(
  [() => props.requestId, () => request.value?.updatedAt],
  async ([id]) => {
    if (!id) {
      if (!requests.loading) {
        evaluation.value = undefined
      }
      return
    }
    const firstTick = !enrichedThisMount
    if (firstTick) {
      enrichedThisMount = true
      try {
        // A reassessment fetched its sources when it started; opening it again changes nothing.
        if (!props.assessment) await ensureEnrichedOnce(props.requestId)
        await readEnrichmentRun(props.requestId)
      } catch (error) {
        console.error('enrichNow failed; falling back to the existing evaluation', error)
      }
    } else if (enrichmentRunReadFor !== id) {
      await Promise.all([
        readEnrichmentRun(props.requestId).catch((error) =>
          console.error('getLatestEnrichmentRun failed; the enrichment banner stays empty', error),
        ),
        refreshEvaluationAndActivity(),
        refreshRequestDetail(),
      ])
      return
    }
    // A store write has just read this request and its evaluation: show that read, refresh only the feed.
    if (!firstTick && showStoreRead(request.value?.updatedAt)) {
      await refreshActivity()
      return
    }
    await Promise.all([refreshEvaluationAndActivity(), refreshRequestDetail()])
  },
  { immediate: true },
)

/** Reads a request's latest enrichment run; a read for a request the view has since left is dropped. */
async function readEnrichmentRun(id: string) {
  enrichmentRunReadFor = id
  const run = await onboardingDataSource.getLatestEnrichmentRun(id)
  if (id === props.requestId) enrichmentRun.value = run
}

/**
 * The three-step review read from the evaluation: the steps and the approve gate read it, so the steps and the bar
 * under them never disagree. The header's chip is the request's own status, which only a decision in the bar changes.
 */
const review = computed(() => reviewProgress(evaluation.value))

/** What the decision bar offers, by how far the review got: see {@link decisionOptions}. */
const decisionChoice = computed(() => decisionOptions(review.value))

/**
 * The header's register line: the identifier alone. Whether the register confirmed it is said in step 1, where the
 * administrator looks; the header only tells which file this is.
 */
const registerHeadline = computed(() => {
  const id = primaryIdentifier.value?.label ?? registerIdentifierValue.value
  return id && id !== '—' ? id : null
})

/** The EUID for the header, as "EUID …"; the register's number comes first, so the two say which company this is. */
const euidHeadline = computed(() => {
  const euid = request.value?.identifiers?.find((identifier) => identifier.identifierUri?.scheme?.value === 'urn:bdi:legal-id:euid')
  const value = euid?.identifierUri?.value
  return value ? `EUID ${value}` : null
})

/** The legal form, from the register's live extract, for the header's short summary. */
const headLegalForm = computed(() => {
  const extract = documents.value.find((evidence) => evidence.type === 'RegisterExtract' && !evidence.supersededAt)
  return (extract?.details as { legalForm?: string } | undefined)?.legalForm ?? null
})

/** The request's contact person, handed to the decision panel for the mandate evidence row. */
const representative = computed(() => ({
  name: request.value?.applicantName,
  role: request.value?.representativeRole,
}))

/**
 * The register identifier the applicant's own country issues. The backend flags it and sorts it
 * first, so the fallback to entry 0 only carries a payload predating the flag.
 */
const primaryIdentifier = computed(
  () => request.value?.identifiers?.find((i) => i.primary) ?? request.value?.identifiers?.[0],
)

/**
 * The register-identifier row's label, named after the country's own identifier — KvK number,
 * Enterprise number, Register number — from the same table the public register form reads. A
 * country outside that table keeps the generic label.
 */
const registerIdentifierLabel = computed(() => {
  const country = request.value?.intakeCountry as RegistrationCountryCode | undefined
  const config = country ? REGISTRATION_COUNTRIES[country] : undefined
  const labelKey = config ? registerIdField(config)?.labelKey : undefined
  return t(labelKey ?? 'details.company.registerIdentifier')
})

/**
 * The intake's own business-register identifier, shown as its own Company details row
 * (design/admin-portal 2026-08-17) — the raw URI value where present, falling back to the
 * label the identifier already carries for the header subtitle.
 */
const registerIdentifierValue = computed(
  () => primaryIdentifier.value?.identifierUri?.value || primaryIdentifier.value?.label || '—',
)

const documents = computed<Evidence[]>(() => {
  if (!requestDetail.value) return []
  const identifierEvidence = (requestDetail.value.identifiers ?? []).flatMap(
    (identifier) => identifier.evidences ?? [],
  )
  const termsEvidence = requestDetail.value.termsAndConditionsSigned?.evidences ?? []
  const all = [...identifierEvidence, ...termsEvidence]
  const seen = new Set<string>()
  return all.filter((evidence) => {
    if (!evidence.id || seen.has(evidence.id)) return false
    seen.add(evidence.id)
    return true
  })
})

/**
 * What the decision bar resolves a check's evidence references against (the evidence an override names): the
 * documents, plus the administrators' recorded judgements. A judgement is not a document the applicant supplied, so
 * it stays off the Documents card; the review steps read who judged a check, when and why off the same rows.
 */
const evidencePool = computed<Evidence[]>(() => [...documents.value, ...(requestDetail.value?.judgements ?? [])])

// The evidence vocabulary lives in the neutral top-level `evidence.*`
// namespace (COMP-397), shared with the participant's own profile — not the
// admin-only `details.*` namespace this view used to key off. The 'register'
// voice keeps this view's long-standing behaviour of showing the raw constant
// for an unmapped type: an admin triaging one needs to see which type it was.
const evidenceLabel = (evidence: Evidence) => evidenceTypeLabel(t, te, evidence.type, 'register')

/** A document card's meta line: who supplied it and on which day. The large view and the Activity keep the time. */
const documentRowMeta = (evidence: Evidence) => reviewDocumentMeta(t, locale.value, evidence, request.value?.legalName)

/**
 * The backing document of an evidence row. Only a real DocumentEvidence carries `details.documentId`
 * — evidence kinds that never stored a file (e.g. an EHerkenning step-up) have none, so callers must
 * check {@link hasDocument} before calling this.
 *
 * Kept local rather than reconciled onto `useDocumentPreview`/`DocumentRow`: this screen gates on the
 * raw `Evidence` shape (`evidence.details.documentId`), not the flattened `DocumentRow` the
 * participant-profile Documents tabs build via `documentRows`. Reshaping the row here to fit that
 * composable's gate would need a mapping step this screen has no other use for, for a shape the rest
 * of this view already keys everything else off.
 */
function evidenceDocumentId(evidence: Evidence): string {
  return (evidence.details as { documentId?: string } | undefined)?.documentId ?? ''
}

/** Whether this evidence row has a stored document to view or download. */
function hasDocument(evidence: Evidence): boolean {
  return evidenceDocumentId(evidence) !== ''
}

/** Whether this evidence row has inspectable electronic structured details to view. */
function hasInspectableEvidence(evidence: Evidence): boolean {
  if (hasDocument(evidence)) return false
  if (evidenceReasonRow(t, te, evidence)) return true
  const details = evidence.details as Record<string, unknown> | undefined
  if (!details) return false
  return Object.values(details).some((val) => val !== null && val !== undefined && val !== '')
}

/** The stored file name, falling back to the row's own type label so a download is never named "document". */
function evidenceFileName(evidence: Evidence): string {
  return (evidence.details as { fileName?: string } | undefined)?.fileName ?? evidenceLabel(evidence)
}

/** The name a note's document tag shows: the review's name for that evidence, while the request still holds it. */
function noteDocumentLabel(documentId: string): string | undefined {
  const evidence = documents.value.find((candidate) => candidate.id === documentId)
  return evidence ? documentLabel(evidence) : undefined
}

/** A document's name as the review calls it (a mandate is a mandate), shared by its card and its notes. */
const documentLabel = (evidence: Evidence) => reviewDocumentLabel(t, te, evidence)



const documentKinds = useDocumentKinds(documents, computed(() => (request.value?.intakeCountry ?? undefined) as IntakeCountry | undefined))
const documentsPanel = ref<InstanceType<typeof DocumentKindsPanel> | null>(null)
/** A kind picked in the large view goes through the panel, so the card keeps its place in a filtered list. */
function pickKind(evidence: Evidence, ids: string[]) {
  if (documentsPanel.value) documentsPanel.value.pick(evidence, ids)
  else documentKinds.setKind(evidence, ids[0])
}

/** The administrator's own upload to the file, from the Documents column's header. */
const uploadOpen = ref(false)

/** The register's own extract, fetched by the system: shown on top of the register's data in step 1. */
const automaticExtract = computed(() =>
  documents.value.find(
    (evidence) => evidence.type === 'RegisterExtract' && evidence.source === 'Automatic' && !evidence.supersededAt,
  ),
)

/**
 * The register could not be reached and no extract ever arrived. Step 1 then shows a red extract card that says so,
 * with fetching again, in place of the failure banner above the steps (the banner stays while the steps have not loaded).
 */
const registerFetchFailed = computed(() => !automaticExtract.value && enrichmentRun.value?.status === 'FAILED')

/**
 * The status the register's extract card shows. Its own "Goed" is the system's answer, not the administrator's: amber
 * until she accepted step 1. An expired extract and a deregistered company read red, in their own word.
 */
const extractCardStatus = computed<{ tone: ReviewTone; label: string } | undefined>(() => {
  const extract = automaticExtract.value
  if (!extract) return undefined
  if (extract.validationStatus === 'Expired') {
    return { tone: 'rejected', label: t('details.review.extractStatus.expired') }
  }
  const checks = (evaluation.value?.attributeRequirements ?? []).flatMap((decision) => decision.checks ?? [])
  if (checks.some((check) => check.checkId === 'register.active' && check.outcome === 'FAILED')) {
    return { tone: 'rejected', label: t('details.review.extractStatus.deregistered') }
  }
  // Nobody accepts a step of a reassessment: the extract then shows its own result.
  if (props.assessment || extract.validationStatus !== 'Approved') return undefined
  if (reviewProgress(evaluation.value).steps[0]?.tone === 'good') return undefined
  return { tone: 'toReview', label: t(toneLabelKey('toReview')) }
})

/** The register's own extract, while the request is open: the one document that can be fetched again. */
function refetchable(evidence: Evidence): boolean {
  return refetchAllowed.value && evidence.type === 'RegisterExtract' && evidence.source === 'Automatic' && !evidence.supersededAt
}

const refetching = ref(false)
const toasts = useToasts()

/**
 * Fetches the register's data again. A pill at the bottom says it is under way and then how it went; on success the
 * page reads the fresh data, and when the register cannot be reached the pill says so (the failure banner above the
 * steps keeps saying it after the pill is gone).
 */
async function refetchRegister() {
  const id = request.value?.id
  if (!id || refetching.value) return
  refetching.value = true
  const pill = toasts.push(t('details.review.refetch.busy'), 'loading')
  try {
    await onboardingDataSource.enrichNow(id)
    await readEnrichmentRun(id)
    if (enrichmentRun.value?.status === 'FAILED') {
      toasts.update(pill, t('details.review.refetch.down'), 'error')
      return
    }
    await onVerdictRecorded()
    emitRefetched()
    toasts.update(pill, t('details.review.refetch.done'), 'success')
  } catch {
    toasts.update(pill, t('details.review.refetch.down'), 'error')
  } finally {
    refetching.value = false
  }
}

/** A source fetched again can find another change, or take one away: a reassessment is then read again too. */
function emitRefetched() {
  if (props.assessment) emit('assessmentChanged')
}

const refetchingIdentifiers = ref(false)

/**
 * Fetches the identifiers again (EUID, LEI, btw), on their own: they come from other sources than the register's
 * extract (GLEIF, VIES), so their card's button runs on its own and leaves the extract's button alone, and the other way
 * round. For the backend: connect this button to a fetch of the identifiers only (the mock calls the full enrichment).
 */
async function refetchIdentifiers() {
  const id = request.value?.id
  if (!id || refetchingIdentifiers.value) return
  refetchingIdentifiers.value = true
  const pill = toasts.push(t('details.review.identifier.refetch.busy'), 'loading')
  try {
    await onboardingDataSource.enrichNow(id)
    await readEnrichmentRun(id)
    if (enrichmentRun.value?.status === 'FAILED') {
      toasts.update(pill, t('details.review.identifier.refetch.down'), 'error')
      return
    }
    await onVerdictRecorded()
    emitRefetched()
    toasts.update(pill, t('details.review.identifier.refetch.done'), 'success')
  } catch {
    toasts.update(pill, t('details.review.identifier.refetch.down'), 'error')
  } finally {
    refetchingIdentifiers.value = false
  }
}

/**
 * The review column's share of the width, in percent, as the administrator last dragged it; the documents get the
 * rest. Kept in this browser, so the next request opens the same way. The limits keep the steps and a document both
 * readable, with a floor in rem under each column on a narrow screen; the default is the layout's own 6 : 5.
 */
const REVIEW_SHARE_KEY = 'asr.admin.requestDetails.reviewShare'
const REVIEW_SHARE_DEFAULT = 54.5
const REVIEW_SHARE_MIN = 40
const REVIEW_SHARE_MAX = 75
function storedReviewShare(): number {
  const stored = Number(localStorage.getItem(REVIEW_SHARE_KEY))
  return stored >= REVIEW_SHARE_MIN && stored <= REVIEW_SHARE_MAX ? stored : REVIEW_SHARE_DEFAULT
}
const reviewShare = ref(storedReviewShare())
/** Until the bar is dragged the documents get room for their full tags; dragged, their tags may shrink to icons. */
const documentsMinWidth = computed(() => (reviewShare.value === REVIEW_SHARE_DEFAULT ? '38rem' : '28rem'))
watch(reviewShare, (share) => localStorage.setItem(REVIEW_SHARE_KEY, String(share)))

/** Bumped when a note is added on a document, so the request's own notes list reads it too. */
const notesVersion = ref(0)

const previewEvidence = ref<Evidence | null>(null)
const inspectEvidence = ref<Evidence | null>(null)

/**
 * View and Download are offered whatever the validation status (COMP-720): reading a document or inspecting
 * evidence is how an admin decides its verdict, so gating it on the verdict would invert the workflow.
 */
function openEvidenceView(evidence: Evidence) {
  if (hasDocument(evidence)) {
    previewEvidence.value = evidence
  } else if (hasInspectableEvidence(evidence)) {
    inspectEvidence.value = evidence
  }
}

function closeDocumentPreview() {
  previewEvidence.value = null
}

function closeEvidenceDetails() {
  inspectEvidence.value = null
}

// The actor is named, a former user or currently unavailable (TDR-CORE-0051), never a bare `sub`.
// null covers the one actor-less event: an anonymous applicant's own intake.
function activityActor(event: OnboardingActivity): string | null {
  const actor = actorLabel(t, { id: event.actor, name: event.actorName, resolution: event.actorResolution })
  return actor ? t('details.activity.actor', { actor }) : null
}

// COMP-410 folded the admin's separate startReview claim step into submit:
// a request reaches NeedsReview straight from the applicant's own submit,
// so there is no more intermediate "reviewable but not yet claimed" state.
const decidable = computed(() => !props.assessment && request.value?.status === 'NeedsReview')

/** A reassessment's checks have all run and it is not decided yet: its decision bar shows, and its sources can be fetched again. */
const assessmentOpen = computed(
  () => props.participantStatus !== 'Terminated' && (props.assessment?.state === 'Open' || props.assessment?.state === 'InfoRequested'),
)
/** Fetching the register or the identifiers again: on a request under review, or on a reassessment still open. */
const refetchAllowed = computed(() => decidable.value || assessmentOpen.value)

/** The reassessment's line under the review's title: what it is compared with. */
const reassessment = computed(() => {
  const assessment = props.assessment
  if (!assessment) return undefined
  const baseline = assessment.baseline
  return {
    baseline: baseline ? t(`assessment.baseline.${baseline.kind}`, { date: formatDate(baseline.decidedAt, locale.value) }) : '',
    changes: assessment.changes,
    overrides: assessment.overrides ?? [],
    settled: assessment.outcome === 'NoAction' || assessment.outcome === 'Reactivated',
    decided: assessment.state === 'Finished',
    byHand: noRegisterCheck.value,
  }
})

const resuming = ref(false)
/** Runs the checks an interrupted reassessment did not get to. */
async function resumeAssessment() {
  if (!props.assessment || resuming.value) return
  resuming.value = true
  try {
    await onboardingDataSource.resumeReassessment(props.assessment.id)
    emit('assessmentChanged')
  } catch (error) {
    actionError.value = errorMessage(t, te, error)
  } finally {
    resuming.value = false
  }
}

/** A reassessment's progress, step and outcome move its review on: read the evaluation, the record and the feed again. */
watch(
  () => [props.assessment?.progress.done, props.assessment?.state],
  () => {
    if (props.assessment) void Promise.all([refreshEvaluationAndActivity(), refreshRequestDetail()])
  },
)

/** The reassessed participant's status, for its decision: suspend or reactivate. */
const participantActiveStatus = computed(() => (props.participantStatus === 'Suspended' ? 'Suspended' : 'Active'))

const OUTCOME_TONE: Record<string, ReviewNoticeTone> = {
  NoAction: 'good',
  Reactivated: 'good',
  Admitted: 'good',
  Suspended: 'toReview',
  Terminated: 'rejected',
}

/** What the reassessment found, one per fact; none until its checks are read, as they say which finding is bad news. */
const findings = computed(() => (evaluation.value ? findingsOf(props.assessment?.changes ?? [], evaluation.value) : []))
const toLookAt = computed(() => needsLook(findings.value))
/** What failed at the baseline too: no change to count, but never "No changes". */
const standing = computed(() => standingFailures(props.assessment?.changes ?? [], props.assessment?.overrides ?? [], evaluation.value))

/** The findings named, a line per kind: what fails first. The values themselves are marked in the step. */
const FINDING_LINES: readonly (readonly [FindingKind, string])[] = [
  ['failed', 'assessment.summary.failedLine'],
  ['expired', 'assessment.summary.expiredLine'],
  ['missing', 'assessment.summary.missingLine'],
  ['changed', 'assessment.summary.changesLine'],
]
const checkName = (checkId: string) =>
  checkLabel(t, te, (evaluation.value?.checks ?? []).find((check) => check.checkId === checkId) ?? ({ checkId } as CheckResult))
const findingLines = computed<BannerLine[]>(() =>
  FINDING_LINES.flatMap(([kind, key]) => {
    const own = [...toLookAt.value, ...standing.value].filter((finding) => finding.kind === kind)
    return own.length ? [{ text: t(key, { fields: findingNames(t, locale.value, own, checkName) }) }] : []
  }),
)

/** What the admin asked the participant and what it answered, as the messages on the card; it stays once decided. */
const conversation = computed(() => {
  const info = props.assessment?.infoRequest
  if (!info) return []
  const by = (actor: string, at: string) => t('assessment.message.by', { actor, date: formatDate(at, locale.value) })
  return [
    { tone: 'sent' as const, label: by(info.sentBy, info.sentAt), text: info.message, testid: 'assessment-question' },
    ...(info.answer
      ? [{ tone: 'received' as const, label: by(info.answer.by, info.answer.at), text: info.answer.text, testid: 'assessment-answer' }]
      : []),
  ]
})

/** The country's register is not queried (Germany): the admin compares the uploaded extract by hand. */
const noRegisterCheck = computed(() => !!requestDetail.value && !automaticExtract.value && !registerFetchFailed.value)

/** The sources a run queries: the country's own register, where it has one to query, then the EU ones. */
const REGISTER_SOURCE: Readonly<Record<string, string>> = { NL: 'KvK', BE: 'KBO' }
const querySources = computed(() => {
  const register = REGISTER_SOURCE[request.value?.intakeCountry ?? '']
  return new Intl.ListFormat(locale.value).format([...(register ? [register] : []), 'GLEIF', 'VIES'])
})

/**
 * Where a reassessment stands, on the card above its steps: once decided, the outcome, who, when and why; the
 * information asked of the participant and its answer, in full; else its run (busy, stopped, a source that did not
 * answer) or how much changed.
 */
const assessmentNotice = computed<
  { tone: ReviewNoticeTone; title: string; lines: readonly BannerLine[]; alert?: boolean } | undefined
>(() => {
  const assessment = props.assessment
  if (!assessment) return undefined
  const day = (iso: string) => formatDate(iso, locale.value)
  if (assessment.state === 'Finished' && assessment.outcome) {
    const incomplete = assessment.incompleteSources ?? []
    const tone = OUTCOME_TONE[assessment.outcome] ?? 'good'
    return {
      // Decided while a source had not answered: never the green card of a complete one.
      tone: incomplete.length > 0 && tone === 'good' ? 'toReview' : tone,
      title: t(`assessment.outcome.${assessment.outcome}`),
      lines: [
        ...(incomplete.length > 0
          ? [{ text: t('assessment.banner.incomplete', { sources: new Intl.ListFormat(locale.value).format(incomplete) }), testid: 'assessment-incomplete' }]
          : []),
        {
          text: t('assessment.banner.line', {
            actor: assessment.decidedBy ?? '',
            date: day(assessment.decidedAt ?? ''),
            text: assessment.outcomeReason ?? '',
          }),
        },
      ],
    }
  }
  if (assessment.state === 'Running') {
    return { tone: 'busy', title: t('assessment.summary.running'), lines: [{ text: t('assessment.summary.runningLine', { sources: querySources.value }) }] }
  }
  if (assessment.state === 'Interrupted') {
    return { tone: 'toReview', title: t('assessment.summary.interrupted'), lines: [{ text: t('assessment.summary.interruptedLine') }] }
  }
  const info = assessment.infoRequest
  if (info) {
    return {
      tone: 'toReview',
      title: t(info.answer ? 'assessment.banner.infoAnswered' : 'assessment.banner.infoRequested'),
      lines: fetchProblems.value,
    }
  }
  const fails = [...toLookAt.value, ...standing.value].some((finding) => finding.kind === 'failed')
  if (fetchProblems.value.length > 0) {
    // A silent source is no failed participant: orange, unless a check fails too.
    return { tone: fails ? 'rejected' : 'toReview', title: t('assessment.summary.sourceFailed'), lines: [...fetchProblems.value, ...findingLines.value], alert: true }
  }
  const n = toLookAt.value.length
  const byHand = noRegisterCheck.value && !toLookAt.value.some((finding) => finding.kind === 'missing') ? [{ text: t('details.review.check.registerManual.desc') }] : []
  if (n === 0) {
    if (standing.value.length > 0) {
      const names = findingNames(t, locale.value, standing.value, checkName)
      return { tone: 'rejected', title: t('assessment.summary.fails'), lines: [{ text: t('assessment.summary.changesLine', { fields: names }) }, ...byHand] }
    }
    if (byHand.length > 0) return { tone: 'toReview', title: t('assessment.summary.noChanges'), lines: byHand }
    // Only better news: the green card counts and names it.
    const better = findings.value.length
    return better > 0
      ? {
          tone: 'good',
          title: t('assessment.summary.changes', { n: better }, better),
          lines: [{ text: t('assessment.summary.changesLine', { fields: findingNames(t, locale.value, findings.value, checkName) }) }],
        }
      : { tone: 'good', title: t('assessment.summary.noChanges'), lines: [] }
  }
  return {
    // Red when a check fails now (struck off the register), orange when the admin only has to look at it.
    tone: fails ? 'rejected' : 'toReview',
    title: t('assessment.summary.changes', { n }, n),
    lines: [...findingLines.value, ...byHand],
  }
})

// COMP-572: archived is the `Archived` status itself, not the tab-level
// "closed more than 14 days ago" concept (requestQueue's isArchived) — the
// backend's delete guard reads the status, so a request that only aged into the
// Archived tab is not deletable and shows no archived banner.
const archived = computed(() => request.value?.status === 'Archived')
// The same rule as the request list (canGetReminder / isRemindable): only a request the applicant is still
// filling in or was sent back to change can get a reminder, and only with an applicant email to send it to. Without
// one the menu still shows the item, disabled, with the reason as its line, so the admin is not left guessing.
const canGetReminder = computed(() => request.value?.status === 'InProgress' || request.value?.status === 'SentBack')
const remindable = computed(() => canGetReminder.value && !!request.value?.applicantEmail)
// COMP-775: legality is read from the backend-derived edge table via
// `isArchivable`, not hand-restated here — see `lib/onboardingLifecycle.ts`.
const archivable = computed(() => request.value !== undefined && isArchivable(request.value))

// The status-to-visual/copy table lives in `lib/presentationFor.ts`; every status except
// NeedsReview carries a banner there.
/**
 * What stops Approve outright, whatever reason the administrator gives (an identifier another participant already
 * holds, say). The decision bar at the top says it in Approve's place, so nobody reviews a request that cannot be
 * approved.
 */
const approvalBlockers = computed(() =>
  decidable.value ? unoverridableApprovalBlocks(evaluation.value?.checks ?? []) : [],
)


/**
 * Why one check blocks approval, as a sentence saying what is wrong: the check's name states what should hold, so on
 * its own it read as if all were well ("…is geaccepteerd" under "Goedkeuren geblokkeerd").
 */
function blockerText(check: CheckResult): string {
  const missing = check.outcome === 'MISSING'
  const refused = check.outcome === 'FAILED'
  switch (check.checkId) {
    case 'identifier.available':
      return t('details.review.check.notYetParticipant.failedDesc')
    case 'identifier.present':
      return t('details.review.blocker.identifierMissing')
    case 'identifier.alias-scheme':
      return t(refused ? 'details.review.blocker.schemeTwice' : 'details.review.blocker.schemeMissing')
    case 'identifier.euid.verified':
      return t(refused ? 'details.review.blocker.euidRejected' : 'details.review.blocker.euidOpen')
    case 'register.entry-present':
      return t(refused ? 'details.review.blocker.registerNotFound' : 'details.review.blocker.registerOpen')
    case 'terms.signed':
      return t('details.review.blocker.termsMissing')
    case 'terms.signature-accepted':
      return t(
        missing ? 'details.review.blocker.termsMissing' : refused ? 'details.review.blocker.signatureRejected' : 'details.review.blocker.signatureOpen',
      )
    default:
      return t('details.review.blocker.generic', { check: checkLabel(t, te, check) })
  }
}

const banner = computed(() =>
  request.value?.status ? presentationFor(request.value.status, 'adminDetails', request.value.cancellationReason).banner : undefined,
)

/** The statuses someone decided (an admin, the system, or the applicant withdrawing), by the feed event that records it. */
const DECISION_EVENT: Partial<Record<OnboardingStatus, string>> = {
  Approved: 'approved',
  Declined: 'declined',
  Archived: 'archived',
  SentBack: 'sent-back',
  Cancelled: 'cancelled',
}

/**
 * "Door A. Smit op 22-07-2026" from the newest matching feed event: the banner's title already names the decision, so
 * the line only says who and when. An event without an actor was the system's own; an actor whose name cannot be
 * resolved is left out rather than shown as an id. Undefined when the status is not a decision, or the feed has no
 * event for it, so the banner keeps its generic text.
 */
const bannerDecidedLine = computed(() => {
  const eventKind = request.value?.status ? DECISION_EVENT[request.value.status] : undefined
  if (!eventKind) return undefined
  const event = activities.value
    .filter((activity) => activity.kind === eventKind)
    .sort((a, b) => (b.occurredAt ?? '').localeCompare(a.occurredAt ?? ''))[0]
  if (!event?.occurredAt) return undefined
  const date = formatDate(event.occurredAt, locale.value)
  if (!event.actor) return t('details.banner.decidedBy.bySystemOn', { date })
  if (event.actorName) return t('details.banner.decidedBy.byOn', { actor: event.actorName, date })
  return t('details.banner.decidedBy.on', { date })
})

/** The banner's second line: who decided and when (or the generic text), then the decision note, if any. */
const bannerLine = computed(() => {
  if (!banner.value) return ''
  const lead = bannerDecidedLine.value ?? t(banner.value.textKey)
  const note = request.value?.lastDecisionNote
  return note ? `${lead} · “${note}”` : lead
})

/**
 * What could not be fetched when the page opened, one line each with its reason: a source that failed (the register
 * too, though step 1 says so as well, so a failure is never missed), or the run stopped by a conflict, after which
 * the later checks never ran.
 */
const fetchProblems = computed<BannerLine[]>(() => {
  const run = enrichmentRun.value
  if (!run) return []
  const lines: BannerLine[] = []
  if (run.status === 'CONFLICT') lines.push({ text: t('details.enrichmentConflict'), testid: 'enrichment-run-conflict' })
  lines.push(...failedEnrichmentLines.value.map((text) => ({ text })))
  if (lines.length === 0 && run.status === 'FAILED') lines.push({ text: t('details.enrichmentFailed') })
  return lines
})

/**
 * The one banner over the page. Red while something could not be fetched; otherwise the request's status. A decided
 * request whose fetch failed keeps its status and lists the failure under it.
 */
const pageBanner = computed(() => {
  // A reassessment says where it stands on the card above its steps.
  if (props.assessment) return undefined
  const statusBanner = banner.value ?? (admission.value ? presentationFor('Approved', 'adminDetails').banner : undefined)
  const admissionLines: BannerLine[] = admission.value ? [
    { text: t('details.admission.participant', { name: request.value?.legalName ?? '', participantId: shortRef(admission.value.participantId) }), strong: true, testid: 'admission-participant' },
    ...(admission.value.superseded?.length ? [{ text: `${t('details.admission.superseded')} ${admission.value.superseded.map((rival) => `${rival.legalName} (${rival.identifiers?.join(', ') ?? '—'})`).join('; ')}`, testid: 'admission-superseded' }] : []),
  ] : []
  const problems = fetchProblems.value
  if (problems.length > 0 && !statusBanner) {
    return {
      tint: 'bg-status-rejected-soft',
      titleClass: 'text-status-rejected',
      title: t('details.banner.fetchFailed.title'),
      lines: problems,
      linesTestid: 'enrichment-run-failure',
      alert: true,
    }
  }
  if (!statusBanner) return undefined
  return {
    tint: statusBanner.soft,
    titleClass: statusBanner.text,
    title: t(statusBanner.titleKey),
    line: bannerLine.value,
    lines: [...admissionLines, ...problems],
    linesTestid: problems.length > 0 ? 'enrichment-run-failure' : undefined,
    alert: problems.length > 0,
  }
})

// Approve/reject/sendBack moved into DecisionPanel (COMP-419) — they own
// their own mandatory-reason modal now. This modal only serves the
// marker/lifecycle verbs below.
type Decision = 'archive' | 'delete' | 'flag' | 'unflag' | 'remind'
const modal = ref<Decision | null>(null)
const note = ref('')
// COMP-413: flag's reason is mandatory — same modal shape, same
// disabled-until-filled confirm.
const noteRequired = computed(() => modal.value === 'flag')
const confirmDisabled = computed(() => noteRequired.value && note.value.trim() === '')
// Delete is the one irreversible verb (COMP-412): its own modal styling reads
// as a warning rather than a routine confirm, distinct from archive.


function openModal(decision: Decision) {
  modal.value = decision
  note.value = ''
}

const actionError = ref<string | null>(null)

/**
 * Buttons are gated on status, but the real queue is shared: another admin may
 * have moved the request first and asr-service answers 409. Surface the
 * backend's own words instead of swallowing the rejection. Every remaining
 * decision here is a marker/lifecycle verb — approve/reject/sendBack moved
 * into DecisionPanel (COMP-419) and report their own errors via `error`.
 */
async function runAction(action: () => Promise<void>, decision: Decision) {
  actionError.value = null
  try {
    await action()
  } catch (error) {
    actionError.value = markerErrorMessage(t, te, error, decision as MarkerVerb)
    // Already applied means nothing changed on THIS call, but another admin
    // may have applied it first — the row and queue are stale, so refresh
    // them. A not-applicable refusal changed nothing to refresh for.
    if (isMarkerAlreadyApplied(error)) await requests.load({ force: true })
  }
}

async function confirmDecision() {
  if (!modal.value || !request.value?.id) return
  const id = request.value.id
  const decision = modal.value
  await runAction(async () => {
    if (decision === 'archive') await requests.archive(id)
    if (decision === 'flag') {
      await requests.flag(id, note.value.trim())
      toasts.push(t('requests.toast.flagged', { name: request.value?.legalName ?? '' }))
    }
    if (decision === 'remind') {
      await requests.sendReminder(id)
      toasts.push(t('requests.toast.reminderSent', { name: request.value?.legalName ?? '' }))
    }
    if (decision === 'unflag') {
      await requests.unflag(id)
      toasts.push(t('requests.toast.unflagged', { name: request.value?.legalName ?? '' }))
    }
    if (decision === 'delete') {
      await requests.deleteRequest(id)
      // The row is gone the instant delete succeeds — leave the now-404 detail
      // screen for the queue rather than render "not found" underneath it.
      await router.push('/admin/requests')
      return
    }
  }, decision)
  modal.value = null
}

/** DecisionPanel's own approve/reject/sendBack errors, surfaced the same way. */
function onDecisionError(message: string) {
  actionError.value = message
}

/**
 * A verdict, judgement or step answer landed in the review steps (or the decision bar). Both refreshes are needed
 * and neither substitutes for the other: the evaluation carries the check outcomes and step answers a write moved,
 * while the byId read carries the evidence rows whose `validationStatus` an evidence verdict moved and the judgement
 * rows the steps read who judged, when and why from. Without both, a box would keep showing the state before the
 * write.
 */
async function onVerdictRecorded() {
  await refreshAfterWrite()
}

/**
 * Shows what the store's last single-row refresh of this request read (its byId view and its
 * evaluation), so a write is not followed by the same two reads a second time. With `updatedAt`
 * given, the read is used only when it is of that very version of the row. False when the store
 * holds no usable read — a failed re-read drops it — and the caller reads for itself.
 */
function showStoreRead(updatedAt?: string | null): boolean {
  const read = requests.readBack(props.requestId)
  if (!read) return false
  if (updatedAt !== undefined && read.request.updatedAt !== updatedAt) return false
  requestDetail.value = read.request
  evaluation.value = read.evaluation
  return true
}

/** After a store write on this request: its own re-read already covers the request and evaluation. */
async function refreshAfterWrite() {
  if (showStoreRead()) await refreshActivity()
  else await Promise.all([refreshRequestDetail(), refreshEvaluationAndActivity()])
}

async function refreshActivity() {
  const id = props.requestId
  if (!id) return
  try {
    const activityVal = await onboardingDataSource.listActivity(id)
    if (id === props.requestId) activities.value = activityVal
  } catch (error) {
    console.error('listActivity failed', error)
  }
}

/**
 * Reads the byId view for its enriched evidence `details`. Best-effort like the evaluation
 * read beside it: a transport failure here must not crash the whole view — it only means the
 * document actions stay unavailable until the next refresh.
 */
async function refreshRequestDetail() {
  const id = props.requestId
  if (!id) return
  try {
    const detail = await onboardingDataSource.getOnboardingRequest(id)
    // A read for a request the view has since left must not overwrite the current one's detail.
    if (id === props.requestId) requestDetail.value = detail
  } catch (error) {
    console.error('getOnboardingRequest failed; evidence document actions may be unavailable', error)
  }
}

async function refreshEvaluationAndActivity() {
  const id = props.requestId
  if (!id) return
  try {
    const [evalVal, activityVal] = await Promise.all([
      onboardingDataSource.getEvaluation(id),
      onboardingDataSource.listActivity(id),
    ])
    // Reads for a request the view has since left must not overwrite the current one's.
    if (id !== props.requestId) return
    evaluation.value = evalVal
    activities.value = activityVal
  } catch (error) {
    // A transport-level failure on the auxiliary reads must not crash the
    // whole view — enrichment/evaluation are best-effort, the request
    // itself is the primary record.
    console.error('refreshEvaluationAndActivity failed', error)
  }
}

</script>

<template>
  <div class="relative px-[40px] py-[32px]">
    <!-- A reassessment sits under its participant, never under the onboarding requests. -->
    <nav v-if="assessment" :aria-label="t('common.breadcrumb')" class="text-meta text-ink-secondary">
      <RouterLink to="/admin/participants" data-testid="assessment-back" class="text-ink-secondary hover:underline">{{
        t('participantsList.title')
      }}</RouterLink>
      /
      <RouterLink
        :to="{ name: 'admin-participant-detail', params: { participantId: assessment.participantId } }"
        data-testid="assessment-participant-link"
        class="text-ink-secondary hover:underline"
        >{{ request?.legalName }}</RouterLink
      >
      /
      <span class="font-medium text-ink">{{ t('assessment.breadcrumb', { date: formatDate(assessment.startedAt, locale) }) }}</span>
    </nav>
    <p v-else class="text-[12.5px] text-ink-secondary">
      <RouterLink to="/admin/requests" data-testid="details-back" class="text-ink-secondary">{{
        t('details.back')
      }}</RouterLink>
      <template v-if="request">
        /
        <span class="font-medium text-ink">{{ request.legalName }}</span></template
      >
    </p>

    <!--
      COMP-908: transient guard. If the request list is refreshing, request.value may
      become undefined for a tick. We stay mounted if we were already loaded,
      distinguishing a background refresh from a genuine "not found" (which only
      shows once the refresh finishes and the request is still missing).
    -->
    <template v-if="request || requests.loading || (assessment && !requestDetail)">
      <!-- The request itself is not here yet: the page's shape in grey, rather than an empty screen. -->
      <RequestDetailsSkeleton v-if="!request" />
      <!-- Which company this is: the same head as the participant page (team FigJam feedback, 4 Dec 2026). No signal
           marks: the steps are where the administrator looks. -->
      <DetailHeaderCard
        v-if="request"
        testid="details-head-card"
        :title="assessment ? t('assessment.head.title', { name: request.legalName ?? '' }) : (request.legalName ?? '')"
        :identifiers="[registerHeadline, euidHeadline]"
        :country-code="request.intakeCountry"
        :country-name="regionName(request.intakeCountry, locale)"
        :date="assessment
          ? t('assessment.head.started', { date: formatDate(assessment.startedAt, locale) })
          : request.createdAt ? `${t('details.head.created')} ${formatDate(request.createdAt, locale)}` : null"
        :summary="[headLegalForm, request.city]"
      >
        <template v-if="assessment" #actions>
          <!-- The participant keeps its own status while it is reassessed. -->
          <StatusChip v-if="participantStatus" :status="participantStatus" size="large" data-testid="assessment-participant-status" />
        </template>
        <template v-else #actions>
          <StatusChip v-if="request.status" :status="request.status" size="large" data-testid="details-status-chip" />
          <!-- Send reminder, Flag, Archive and Delete behind one ⋮ menu, each with a line on what it does. Flag and unflag are
               legal on any status, independent of archive. Archive is the soft reject, offered only under
               review; an archived request offers Delete alone, as there is no way back out. -->
          <MoreActionsMenu
            :label="t('details.menu.more')"
            trigger-testid="header-menu-toggle"
            menu-testid="header-menu"
          >
            <MoreActionsItem
              v-if="canGetReminder"
              data-testid="action-remind"
              :disabled="!remindable"
              :hint="t(remindable ? 'details.menu.remindHint' : 'details.menu.remindNoEmailHint')"
              @select="openModal('remind')"
            >
              {{ t('requests.rowMenu.remind') }}
            </MoreActionsItem>
            <MoreActionsItem
              v-if="!request.flaggedAt"
              data-testid="action-flag"
              :hint="t('details.menu.flagHint')"
              @select="openModal('flag')"
            >
              {{ t('details.flag') }}
            </MoreActionsItem>
            <MoreActionsItem v-else data-testid="action-unflag" @select="openModal('unflag')">
              {{ t('details.unflag') }}
            </MoreActionsItem>
            <MoreActionsItem
              v-if="archivable"
              data-testid="action-archive"
              :hint="t('details.menu.archiveHint')"
              @select="openModal('archive')"
            >
              {{ t('details.archive') }}
            </MoreActionsItem>
            <MoreActionsItem
              v-if="archived"
              data-testid="action-delete"
              tone="destructive"
              :hint="t('details.menu.deleteHint')"
              @select="openModal('delete')"
            >
              {{ t('details.delete') }}
            </MoreActionsItem>
          </MoreActionsMenu>
        </template>
      </DetailHeaderCard>

      <!-- Full-width, with an icon and a working Dismiss control, per the
           2026-08-31 admin-portal drop — previously a narrow strip squeezed
           beside the header, with no way to clear it before the next action. -->
      <div
        v-if="actionError"
        data-testid="action-error"
        class="mb-[22px] flex w-full items-center gap-3 rounded-row border border-status-rejected/30 bg-status-rejected-soft px-[18px] py-[14px]"
        role="alert"
      >
        <svg
          class="h-[18px] w-[18px] shrink-0 text-status-rejected"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5" stroke-linecap="round" />
          <circle cx="12" cy="16" r="0.5" fill="currentColor" stroke="none" />
        </svg>
        <span data-testid="action-error-message" class="flex-1 text-[13px] font-medium text-status-rejected">{{
          actionError
        }}</span>
        <button
          type="button"
          data-testid="action-error-dismiss"
          class="shrink-0 cursor-pointer text-label font-semibold text-status-rejected underline hover:opacity-80"
          @click="actionError = null"
        >
          {{ t('details.actionError.dismiss') }}
        </button>
      </div>

      <StatusBanner v-if="pageBanner" class="mb-5.5" v-bind="pageBanner" />

      <!-- Two columns once the content area is wide enough; stacked below that (a narrow window, or 200% zoom). Measured
           on the content area itself, as the sidebar takes a fixed share of the window. -->
      <div v-if="request" class="@container">
      <!-- Side by side, the bar between the columns sets how wide each is; the gap is the bar's own track. -->
      <div
        class="grid grid-cols-1 items-start gap-6 @4xl:grid-cols-(--review-columns) @4xl:gap-x-0"
        :style="{ '--review-columns': `minmax(30rem, ${reviewShare}%) 1.5rem minmax(min(${documentsMinWidth}, calc(100% - 31.5rem)), 1fr)` }"
      >
        <!-- Left: the three-step review, then the company details as entered. -->
        <div id="review-column" class="flex min-w-0 flex-col gap-5">
          <!-- The steps wait for the evaluation, which on the real service follows a fresh register read. -->
          <RequestDetailsSkeleton v-if="!evaluation" part="steps" />
          <ReviewSteps
            v-else
            :request="requestDetail ?? request"
            :evaluation="evaluation"
            :documents="documents"
            :decidable="decidable"
            :register-id-label="registerIdentifierLabel"
            :activities="activities"
            :register-failed="registerFetchFailed"
            :identifiers-fetched-at="enrichmentRun?.ranAt"
            :kinds="documentKinds"
            :reassessment="reassessment"
            @show-untagged="documentsPanel?.showUntagged()"
            @changed="onVerdictRecorded"
            @open="openEvidenceView"
          >
            <template v-if="assessmentNotice" #notice>
              <ReviewNoticeCard
                data-testid="assessment-notice"
                :tone="assessmentNotice.tone"
                :title="assessmentNotice.title"
                :role="assessmentNotice.alert ? 'alert' : 'status'"
              >
                <template v-if="assessmentNotice.lines.length > 0 || conversation.length > 0" #default>
                  <p v-for="(line, index) in assessmentNotice.lines" :key="index" :data-testid="line.testid">{{ line.text }}</p>
                  <div v-if="conversation.length > 0" class="mt-2 flex flex-col gap-2.5">
                    <MessageBox
                      v-for="message in conversation"
                      :key="message.tone"
                      :tone="message.tone"
                      :label="message.label"
                      white
                    >
                      <p :data-testid="message.testid" class="px-4 pt-2 pb-3 text-body-sm whitespace-pre-line">{{ message.text }}</p>
                    </MessageBox>
                  </div>
                </template>
                <template v-if="assessment?.state === 'Interrupted' && participantStatus !== 'Terminated'" #action>
                  <ControlButton
                    size="md"
                    icon="undo"
                    data-testid="assessment-resume"
                    :disabled="resuming"
                    @click="resumeAssessment"
                  >
                    {{ t('assessment.progress.resume') }}
                  </ControlButton>
                </template>
              </ReviewNoticeCard>
            </template>
            <template v-if="automaticExtract" #register-extract>
              <ReviewDocumentCard
                :evidence="automaticExtract"
                :meta="documentRowMeta(automaticExtract)"
                :logo="registerLogo(request?.intakeCountry)"
                :status="extractCardStatus"
                head-only
                status-marker
              >
                <template v-if="refetchable(automaticExtract)" #actions>
                  <button
                    type="button"
                    data-testid="review-refetch-register"
                    :disabled="refetching"
                    :title="t('details.review.action.refetch')"
                    class="h-8 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink disabled:cursor-wait disabled:opacity-50 enabled:hover:bg-canvas"
                    @click="refetchRegister"
                  >
                    <span aria-hidden="true">↻</span>
                    {{ refetching ? t('details.review.action.refetching') : t('details.review.action.refetchShort') }}
                  </button>
                </template>
              </ReviewDocumentCard>
            </template>
            <!-- No extract arrived: the same card's head, in red, with fetching again. -->
            <template v-else-if="registerFetchFailed" #register-extract>
              <ReviewDocumentCard
                data-testid="review-register-failed"
                :evidence="FAILED_EXTRACT"
                :title="t('evidence.type.RegisterExtract')"
                :meta="t('details.review.registerFailed.meta', { date: formatDate(enrichmentRun?.ranAt ?? '', locale) })"
                :logo="registerLogo(request?.intakeCountry)"
                :status="{ tone: 'rejected', label: t('details.review.registerFailed.status') }"
                head-only
                status-marker
              >
                <template v-if="refetchAllowed" #actions>
                  <button
                    type="button"
                    data-testid="review-refetch-register"
                    :disabled="refetching"
                    :title="t('details.review.action.refetch')"
                    class="h-8 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink disabled:cursor-wait disabled:opacity-50 enabled:hover:bg-canvas"
                    @click="refetchRegister"
                  >
                    <span aria-hidden="true">↻</span>
                    {{ refetching ? t('details.review.action.refetching') : t('details.review.action.refetchShort') }}
                  </button>
                </template>
              </ReviewDocumentCard>
            </template>
            <!-- The identifiers come from several sources (the register, GLEIF, VIES): their card fetches them again
                 itself, also on a German request, which has no extract to fetch. -->
            <template v-if="refetchAllowed" #identifiers-refetch>
              <button
                type="button"
                data-testid="review-refetch-identifiers"
                :disabled="refetchingIdentifiers"
                :title="t('details.review.identifier.refetch.title')"
                class="h-8 shrink-0 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink disabled:cursor-wait disabled:opacity-50 enabled:hover:bg-canvas"
                @click="refetchIdentifiers"
              >
                <span aria-hidden="true">↻</span>
                {{ refetchingIdentifiers ? t('details.review.action.refetching') : t('details.review.action.refetchShort') }}
              </button>
            </template>
            <template #applicant-entry>
              <h4 class="col-span-2 text-label font-semibold text-ink-secondary">
                {{ t('details.review.details.enteredHeading') }}
              </h4>
              <dt class="text-ink-muted">{{ t('details.company.country') }}</dt>
              <dd data-testid="company-country" class="text-ink">{{ regionName(request.intakeCountry, locale) || '—' }}</dd>
              <dt class="text-ink-muted">{{ t('details.review.field.tradeName') }}</dt>
              <dd data-testid="company-registered-name" class="text-ink">{{ (request as OnboardingRequestAsks).tradeName || '—' }}</dd>
              <!-- One line, as the register writes it, so the two addresses compare at a glance. -->
              <dt class="text-ink-muted">{{ t('details.review.field.address') }}</dt>
              <dd data-testid="address-entered" class="text-ink">{{ enteredAddress(request) || '—' }}</dd>
              <dt class="text-ink-muted">{{ t('details.company.website') }}</dt>
              <dd data-testid="company-website" class="break-all text-ink">
                <a
                  v-if="request.website"
                  class="text-accent hover:underline"
                  :href="request.website"
                  target="_blank"
                  rel="noopener noreferrer"
                  >{{ request.website }}</a
                >
                <template v-else>—</template>
              </dd>
              <!-- The contact person, as entered: under the register's extract with the rest of the applicant's entry. -->
              <h4 class="col-span-2 mt-3 text-label font-semibold text-ink-secondary">
                {{ t('details.review.details.contact') }}
              </h4>
              <dt class="text-ink-muted">{{ t('details.representative.name') }}</dt>
              <dd data-testid="representative-name" class="text-ink">{{ request.applicantName || '—' }}</dd>
              <dt class="text-ink-muted">{{ t('details.representative.role') }}</dt>
              <dd data-testid="representative-role" class="text-ink">{{ request.representativeRole || '—' }}</dd>
              <dt class="text-ink-muted">{{ t('details.representative.email') }}</dt>
              <dd data-testid="representative-email" class="break-all text-ink">{{ request.applicantEmail || '—' }}</dd>
              <dt class="text-ink-muted">{{ t('details.representative.phone') }}</dt>
              <dd data-testid="representative-phone" class="text-ink">{{ request.representativePhone || '—' }}</dd>
            </template>
          </ReviewSteps>

          <!-- The decision, right under the last step: where the reviewer finishes, so deciding needs no scroll back to
               the top. It stays in its place rather than following the scroll. Once decided, the banner says the
               outcome, so the bar is gone rather than repeating it. The panel has more than one root, so the wrapper
               is what sits in the column. -->
          <!-- A reassessment's one decision, once its checks have run and until it is decided: the request's decision bar,
               in its place and at its width. -->
          <ReassessmentDecisionBar
            v-if="assessment && assessmentOpen"
            :assessment="assessment"
            :participant-name="request.legalName ?? ''"
            :participant-status="participantActiveStatus"
            :new-data="findings.length > 0 && !noRegisterCheck"
            @changed="emit('assessmentChanged')"
            @error="onDecisionError"
          />
          <div v-if="request && decidable" data-testid="decision-bar">
            <DecisionPanel
              variant="actions"
              :blocked-reason="approvalBlockers.length > 0 ? blockerText(approvalBlockers[0]) : undefined"
              :can-approve="decisionChoice.approve"
              :can-send-back="decisionChoice.sendBack"
              :request-id="request.id ?? ''"
              :legal-name="request.legalName ?? ''"
              :evaluation="evaluation"
              :decidable="decidable"
              :identifiers="request.identifiers"
              :representative="representative"
              :evidence-pool="evidencePool"
              :status="request.status"
              :last-decision-note="request.lastDecisionNote"
              :activities="activities"
              :cancellation-reason="request.cancellationReason"
              @approved="(summary) => { admission = summary }"
              @error="onDecisionError"
              @verdict="onVerdictRecorded"
            />
          </div>

          <!-- Internal notes, under what the applicant entered: written while reviewing, read with the review. The
               activity log stays in the right column. -->
          <NotesCard :version="notesVersion" :request-id="request.id ?? ''" :document-label="noteDocumentLabel" />
        </div>

        <ColumnSplitter
          v-model="reviewShare"
          class="hidden @4xl:flex"
          :min="REVIEW_SHARE_MIN"
          :max="REVIEW_SHARE_MAX"
          :initial="REVIEW_SHARE_DEFAULT"
          controls="review-column"
          :label="t('details.review.splitter.label')"
        />

        <!-- Right: every uploaded document, open and readable, then the activity log under them. -->
        <div data-testid="documents-column" class="flex flex-col gap-5">
          <DocumentKindsPanel
            ref="documentsPanel"
            :kinds="documentKinds"
            :meta-of="documentRowMeta"
            :readonly="!!assessment"
            :open-id="assessment?.infoRequest?.answer?.evidenceId ?? undefined"
            :loading="!requestDetail"
            @upload="uploadOpen = true"
            @enlarge="openEvidenceView"
          >
            <template #notes="{ evidence }">
              <NotesTab
                :key="evidence.id"
                :version="notesVersion"
                :request-id="request.id ?? ''"
                :document-id="evidence.id"
                dense
                @success="notesVersion++"
              />
            </template>
          </DocumentKindsPanel>
          <UploadDocumentDialog
            v-model:open="uploadOpen"
            :request-id="request.id ?? ''"
            @uploaded="onVerdictRecorded"
          />

          <!-- The activity log, under the documents. -->
          <ActivityCard
            data-testid="activity-card"
            :title="t('details.review.activity.title')"
            :items="activityItems"
            :empty-label="t('details.activity.empty')"
          />
        </div>
      </div>
      </div>

      <!-- Decision confirm modal: PrimeVue Dialog owns the modal-dialog contract (focus trap,
           Escape, mask-click and focus restore) — this component only toggles `visible`. -->
      <ConfirmModal
        v-model="note" :visible="!!modal" :action="modal ?? 'archive'"
        :title="modal ? t(`details.modal.${modal}.title`) : ''"
        :description="modal ? t(`details.modal.${modal}.text`, { name: request?.legalName }) : ''"
        :confirm-label="modal ? t(`details.modal.${modal}.confirm`) : ''"
        :cancel-label="t('details.modal.cancel')"
        :note-label="noteRequired ? t('details.modal.noteLabel') : undefined"
        :note-placeholder="t('details.modal.notePlaceholder')" :note-required="noteRequired"
        :disabled="confirmDisabled" test-id="header-action-modal"
        @cancel="modal = null" @confirm="confirmDecision"
      />
    </template>

    <p v-else-if="requests.loaded && !requests.loading" class="mt-6 text-[14px] text-ink-secondary">
      {{ t('details.notFound') }}
    </p>

    <DocumentPreviewModal
      v-if="previewEvidence"
      :document-id="evidenceDocumentId(previewEvidence)"
      :file-name="documentKinds.nameOf(previewEvidence) ?? evidenceFileName(previewEvidence)"
      :renamable="documentKinds.sortable.value.some((evidence) => evidence.id === previewEvidence?.id)"
      @rename="(name: string) => previewEvidence && documentKinds.rename(previewEvidence, name)"
      @close="closeDocumentPreview"
    >
      <template v-if="documentKinds.sortable.value.some((evidence) => evidence.id === previewEvidence?.id)" #tags>
        <DocumentTypeTags
          :model-value="documentKinds.kindOf(previewEvidence) ? [documentKinds.kindOf(previewEvidence) ?? ''] : []"
          :options="documentKinds.options.value"
          :invalid="!documentKinds.kindOf(previewEvidence)"
          :aria-label="t('details.review.tagging.typeLabel')"
          @update:model-value="(ids: string[]) => previewEvidence && pickKind(previewEvidence, ids)"
        />
      </template>
      <template #notes>
        <NotesTab
          :request-id="request?.id ?? ''"
          :document-id="previewEvidence.id"
          @success="notesVersion++"
        />
      </template>
    </DocumentPreviewModal>

    <EvidenceDetailsModal v-if="inspectEvidence" :evidence="inspectEvidence" @close="closeEvidenceDetails" />
    <Toast />
  </div>
</template>

