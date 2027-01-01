<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import CheckOutcomeIcon from '@/components/CheckOutcomeIcon.vue'
import type { CheckResult, Evidence, Identifier, Judgement, OnboardingStatus } from '@/data'
import { isAdminDecidable } from '@/lib/checkSeverityRules'
import { resolveDecisionEvidence } from '@/lib/checkEvidence'
import { actorLabel } from '@/lib/actorLabel'
import { errorMessage } from '@/lib/errorTranslations'
import { checkLabel as sharedCheckLabel } from '@/lib/checkLabel'
import {
  EVIDENCE_STATUS_CHIP,
  evidenceFieldLabel,
  evidenceProvenanceLine,
  evidenceReasonRow,
  evidenceTypeLabel,
  legalEvidenceVerdicts,
  type EvidenceValidationStatus,
  type EvidenceVerdict,
} from '@/lib/evidenceVocabulary'
import { formatDate } from '@/lib/format'
import { ADMIN_JUDGEMENT_TYPE, readRecordedJudgement, type RecordedJudgement } from '@/lib/judgementRecord'
import { MANDATE_EVIDENCE_TYPE } from '@/lib/wizardVerification'
import type { ReviewState } from '@/lib/reviewDecision'
import { useAuthStore } from '@/stores/auth'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'

/**
 * The evidence modal opened from a Decision-panel row: one row per check in
 * that decision's own evidence, in payload order, each showing its own
 * outcome, label and — where present — its own evidence field/value pairs,
 * resolved via {@link resolveDecisionEvidence} rather than pooled at the
 * decision level. Otherwise a renderer of what the evaluation and the
 * read-one projection already state — it fetches nothing of its own — except
 * for two writes, which are different records and stay that way:
 *
 * - A restatable row's approve/reject **verdict on its evidence**, driving the
 *   exact same EvidenceLifecycle-backed approveEvidence/rejectEvidence path the
 *   Documents-tab kebab already calls (RequestDetailsView.vue's
 *   `runEvidenceVerdict`). No new status and no new transition:
 *   `legalEvidenceVerdicts()` is the one source of which verdicts a given
 *   evidence row admits, shared with the Documents tab, so this modal's
 *   affordances cannot drift from the backend's own 409 boundary.
 * - An administrator's **judgement on a check** the register cannot decide
 *   itself, via the same endpoint this modal and no other surface calls. A
 *   judgement is a standing Evidence row that survives re-enrichment; an
 *   evidence verdict moves one existing row's lifecycle. Neither implies the
 *   other.
 */
const props = defineProps<{
  requestId: string
  label: string
  reviewState: ReviewState
  checks: CheckResult[]
  evidencePool: Evidence[]
  /** The request's status; a closed one is read-only, so no row offers a verdict. */
  requestStatus?: OnboardingStatus
  /**
   * The request's identifiers, so an identifier check row can show the value it actually
   * judges (e.g. the KBO/BCE number a `identifier.kbo.verified` row is deciding on) rather
   * than sending the admin to a different screen to read it. Undefined/empty renders this
   * modal exactly as before — no extra block, no layout shift.
   */
  identifiers?: Identifier[]
  /**
   * The request's contact person (`applicantName` + `representativeRole`), shown on the mandate's
   * evidence row so the admin sees whom the mandate must name while judging it. Absent or empty
   * renders no such row.
   */
  representative?: { name?: string | null; role?: string | null }
}>()

/** The contact person as one line, "Name (Role)"; empty when the request records no name. */
const representativeLine = computed(() => {
  const name = props.representative?.name?.trim()
  if (!name) return ''
  const role = props.representative?.role?.trim()
  return role ? `${name} (${role})` : name
})

/**
 * The per-scheme check id an identifier's own scheme URI verifies against (TDR-MARKETPLACE-0056's
 * `identifier.<scheme>.verified` pattern, mirroring the reusable check classes under
 * `org.bdinetwork.marketplace.asr.checks` on asr-service): the association is by scheme, not by
 * a second hard-coded id list, so a future scheme gains this row the moment its own
 * `Identifier<Scheme>VerifiedCheck` names it here.
 */
const CHECK_SUFFIX_BY_SCHEME: Record<string, string> = {
  'urn:iso6523:0208': 'kbo',
  'urn:iso6523:0106': 'kvk',
  'urn:bdi:legal-id:euid': 'euid',
  'urn:iso6523:0199': 'lei',
}

function verifiedCheckIdFor(identifier: Identifier): string | undefined {
  const scheme = identifier.identifierUri?.scheme?.value
  const suffix = scheme ? CHECK_SUFFIX_BY_SCHEME[scheme] : undefined
  return suffix ? `identifier.${suffix}.verified` : undefined
}

/**
 * Every identifier the request carries, matched to the check row it judges — as a list, not a
 * single value: a scheme (e.g. `urn:iso6523:0106`) can legally appear on more than one of the
 * request's identifiers, and a `Record<checkId, Identifier>` here silently kept only the last one
 * written, making every earlier identifier of that scheme unreachable from this modal. Absent for
 * a scheme no known check id names.
 */
const identifiersByCheckId = computed<Record<string, Identifier[]>>(() => {
  const byCheckId: Record<string, Identifier[]> = {}
  for (const identifier of props.identifiers ?? []) {
    const checkId = verifiedCheckIdFor(identifier)
    if (checkId) (byCheckId[checkId] ??= []).push(identifier)
  }
  return byCheckId
})

/**
 * The check ids actually rendered by *this* decision — not every scheme
 * {@link CHECK_SUFFIX_BY_SCHEME} knows about, but only the check rows
 * {@link resolveDecisionEvidence} resolved from `props.checks`. A scheme can be in the map
 * while its `identifier.<scheme>.verified` check is not part of this decision — that identifier
 * must fall through to
 * {@link unmatchedIdentifiers} rather than being counted "matched" and rendered nowhere.
 */
const renderedCheckIds = computed<Set<string>>(() => new Set(props.checks.map((check) => check.checkId).filter((id): id is string => !!id)))

/**
 * An identifier this decision's checks name no row for — still reachable here rather than
 * silently dropped, since a check id this decision does not render (a new scheme, an identifier
 * the evaluator has not composed a check for, or simply a check not part of *this* decision) is
 * exactly the case a fixed row-per-check rendering would otherwise lose.
 */
const unmatchedIdentifiers = computed<Identifier[]>(() => {
  return (props.identifiers ?? []).filter((identifier) => {
    const checkId = verifiedCheckIdFor(identifier)
    return !checkId || !renderedCheckIds.value.has(checkId)
  })
})

function identifierValue(identifier: Identifier): string {
  return identifier.identifierUri?.value ?? identifier.label ?? ''
}

/**
 * `modal-check-identifier-${checkId}` unsuffixed for the single-identifier-per-scheme case
 * (unchanged from before this fix, and what the existing single-identifier tests already
 * address by), suffixed by index only once a scheme resolves more than one of the request's
 * identifiers to the same check row — the only case that used to collide.
 */
function checkIdentifierTestId(checkId: string, index: number): string {
  const count = identifiersByCheckId.value[checkId]?.length ?? 0
  return count > 1 ? `modal-check-identifier-${checkId}-${index}` : `modal-check-identifier-${checkId}`
}

const emit = defineEmits<{
  close: []
  /**
   * A write of this modal's own landed — an evidence verdict or a judgement. The in-place
   * update is modal-local, so without telling the screen around it the panel keeps rendering
   * the outcome it was handed at mount: reopen the modal and a judged check reads
   * AWAITING_JUDGEMENT again, offering a verdict that now meets a 409. Emitted only on
   * success; a refused write changed nothing and has nothing to re-read.
   */
  recorded: []
}>()

const { t, te, locale } = useI18n()
const requests = useOnboardingRequestsStore()
const auth = useAuthStore()

const REVIEW_STATE_KEY: Record<ReviewState, string> = {
  pending: 'details.reviewStatus.pending',
  yes: 'details.reviewStatus.confirmed',
  no: 'details.reviewStatus.flagged',
}

/** Every check in this decision, each carrying its own resolved evidence rows. */
const resolved = computed(() => resolveDecisionEvidence(props.checks, props.evidencePool))

/** True when no check in this decision has any evidence to show — the empty-state case. */
const hasNoEvidence = computed(() => resolved.value.every((row) => row.evidenceRows.length === 0))

/**
 * A verdict this modal recorded, in this session, keyed by evidence id — an
 * overlay applied over the evidence pool's own `validationStatus` so a row
 * updates in place the moment the write lands, without waiting on the
 * parent's own evaluation/evidence-pool refetch (which the panel triggers on
 * a beat all its own, via the `verdict` event other panel writes already
 * use). Never persisted anywhere itself: on the next real read, the pool's
 * own status simply agrees with it.
 */
const verdictOverrides = ref<Record<string, EvidenceValidationStatus>>({})

/** The check whose evidence verdict is awaiting its mandatory reason, and which verdict that is. */
const reasoningCheckId = ref<string | null>(null)
const reasoningVerdict = ref<'approve' | 'reject'>('reject')
const verdictReason = ref('')
/** The check whose judgement is being changed (expired), and the reason typed for it. */
const changingCheckId = ref<string | null>(null)
const changeReason = ref('')

/** One inline error per check row, from that row's own last failed verdict write. */
const verdictErrors = ref<Record<string, string>>({})

/** One row's resolved evidence, its effective status (override-aware) and the verdicts legal from it. */
interface VerdictRow {
  readonly check: CheckResult
  readonly evidenceRows: ReturnType<typeof resolveDecisionEvidence>[number]['evidenceRows']
  readonly primaryEvidence?: Evidence
  readonly effectiveStatus?: EvidenceValidationStatus
  readonly legalVerdicts: readonly EvidenceVerdict[]
}

/**
 * {@link resolved}, each row additionally carrying the evidence a verdict
 * would apply to and which verdicts are legal from its current (override-aware)
 * status. A row offers a verdict only when its check is `restatableByAdmin`
 * and it resolved exactly one evidence item with an id and a status — a
 * register-computed row, or one whose evidence the pool does not (yet) carry,
 * offers none, and neither does a superseded row. `expire` is never offered here: that verb stays a
 * Documents-tab-only affordance.
 */
const verdictRows = computed<VerdictRow[]>(() =>
  resolved.value.map((row) => {
    // Exactly one, not the first of several: a check resolving two evidence items has no
    // single obvious verdict target, and silently picking index 0 would apply the admin's
    // verdict to an order-dependent one of them while the others sat untouched and unlabelled.
    const primaryEvidence = row.evidenceRows.length === 1 ? row.evidenceRows[0]?.evidence : undefined
    const effectiveStatus =
      primaryEvidence?.id && primaryEvidence.validationStatus
        ? (verdictOverrides.value[primaryEvidence.id] ?? primaryEvidence.validationStatus)
        : undefined
    const legalVerdicts =
      row.check.restatableByAdmin && primaryEvidence?.id && effectiveStatus
        ? legalEvidenceVerdicts({ ...primaryEvidence, validationStatus: effectiveStatus }, props.requestStatus).filter(
            (verdict) => verdict !== 'expire',
          )
        : []
    return { ...row, primaryEvidence, effectiveStatus, legalVerdicts }
  }),
)

function startVerdict(checkId: string, verdict: 'approve' | 'reject') {
  reasoningCheckId.value = checkId
  reasoningVerdict.value = verdict
  verdictReason.value = ''
}

function cancelVerdict() {
  if (reasoningCheckId.value) clearVerdictError(reasoningCheckId.value)
  reasoningCheckId.value = null
  verdictReason.value = ''
}

function clearVerdictError(checkId: string) {
  const remaining = { ...verdictErrors.value }
  delete remaining[checkId]
  verdictErrors.value = remaining
}

/**
 * Records one verdict, through the exact same store actions the
 * Documents-tab kebab calls. The admin's typed reason is mandatory and travels
 * with the verdict itself, so it lands on the evidence's own audit record and
 * Activity event rather than on a separate request note. A refused verdict
 * leaves the form open and the typed reason untouched; only a successful write
 * clears them and moves the row's own status forward.
 */
async function recordVerdict(checkId: string, evidence: Evidence, verdict: EvidenceVerdict, reason: string) {
  if (!evidence.id) return
  clearVerdictError(checkId)

  try {
    await requests.recordEvidenceVerdict(props.requestId, evidence, verdict, reason)
  } catch (error) {
    verdictErrors.value = { ...verdictErrors.value, [checkId]: errorMessage(t, te, error) }
    return
  }

  verdictOverrides.value = {
    ...verdictOverrides.value,
    [evidence.id]: verdict === 'approve' ? 'Approved' : 'Rejected',
  }
  cancelVerdict()
  emit('recorded')
}

function confirmVerdict(checkId: string, evidence: Evidence) {
  const reason = verdictReason.value.trim()
  if (reason === '') return
  return recordVerdict(checkId, evidence, reasoningVerdict.value, reason)
}

const checkLabel = (check: CheckResult): string => sharedCheckLabel(t, te, check)
const fieldLabel = (field: string): string => evidenceFieldLabel(t, te, 'details.evidenceModal.field', field)

/**
 * Each shown evidence row's source line, keyed by evidence id: the evidence type
 * (which names the register or derivation, e.g. "LEI check") followed by the
 * provenance line every evidence surface shares — so an automatic check shows its
 * source and timestamp, not only an admin judgement. Built once per render.
 */
const evidenceMetaById = computed<Record<string, string>>(() => {
  const metaById: Record<string, string> = {}
  for (const row of resolved.value) {
    for (const { evidence } of row.evidenceRows) {
      // An admin judgement's own recorded line already says who judged and when.
      if (!evidence.id || evidence.type === ADMIN_JUDGEMENT_TYPE) continue
      metaById[evidence.id] = [
        evidenceTypeLabel(t, te, evidence.type, 'register'),
        evidenceProvenanceLine(t, evidence, locale.value),
      ]
        .filter((part) => part !== '')
        .join(' · ')
    }
  }
  return metaById
})

/**
 * A check's outcome as this modal instance has locally observed it since it
 * opened, overriding the prop's own value once a judgement action here
 * succeeds — the row updates in place, with no whole-evaluation reload and
 * the modal staying open, exactly as a plain re-read from the prop could not
 * show until the next mount. Falls back to the check's own `outcome` for
 * every check this modal has not itself just judged.
 */
const outcomeOverride = reactive<Record<string, NonNullable<CheckResult['outcome']>>>({})
function outcomeOf(check: CheckResult): CheckResult['outcome'] {
  return (check.checkId && outcomeOverride[check.checkId]) || check.outcome
}

/**
 * The judgement this modal instance itself just recorded, by check id — its
 * verdict, rationale, author and timestamp, known before the screen re-reads
 * the request whose `judgements` carry the same row. A check judged before
 * this modal opened is read off that row instead (see `recordedJudgements`).
 */
const sessionJudgements = reactive<Record<string, Judgement>>({})

/** The rationale textarea's own text per check, preserved across a failed submit. */
const rationaleByCheck = reactive<Record<string, string>>({})
/** Which check is mid-submit, disabling its own buttons only. */
const pendingCheckId = ref<string | null>(null)
/** The inline error under a check's own judgement form, cleared on its next attempt. */
const errorByCheck = reactive<Record<string, string>>({})

function judgementVerdictLabel(verdict: Judgement['verdict']): string {
  return verdict ? t(`evidence.status.${verdict}`) : ''
}


/**
 * What to say about a check that has already been judged, keyed by check id.
 *
 * A judgement recorded in this session is known directly. One recorded earlier — by another
 * administrator, on a screen freshly loaded — is read off the `AdminJudgement` evidence row
 * the check's evidence ids reference, whose `details` the backend's own
 * `AdminJudgementEvidenceDetailsProvider` fills with `judgedBy`, `judgedAt` and `rationale`.
 * The evaluation carries only that reference; the row itself comes from the request read's
 * `judgements` list, which RequestDetailsView merges into this modal's evidence pool.
 *
 * Absent from this map means the row falls back to the bare "already decided" line — correct
 * when a judged check's judgement row is not in the pool, since nothing may be invented about
 * who judged it or why.
 */
const recordedJudgements = computed<Record<string, RecordedJudgement>>(() => {
  const byCheckId: Record<string, RecordedJudgement> = {}
  for (const row of resolved.value) {
    const checkId = row.check.checkId
    if (!checkId) continue

    const session = sessionJudgements[checkId]
    if (session) {
      byCheckId[checkId] = {
        verdict: judgementVerdictLabel(session.verdict),
        // The judge of a session judgement is the signed-in admin, named from the session: the response carries the sub only.
        // A session without a name reads "name currently unavailable ({sub})": a signed-in admin is never a former user.
        author:
          actorLabel(t, {
            id: session.judgedBy,
            name: auth.user?.name,
            resolution: auth.user?.name ? 'Known' : 'Unavailable',
          }) ?? '',
        timestamp: judgedAtLabel(session.judgedAt),
        rationale: session.rationale ?? '',
      }
      continue
    }

    const evidence = row.evidenceRows.find((it) => it.evidence.type === ADMIN_JUDGEMENT_TYPE)?.evidence
    const recorded = readRecordedJudgement(t, locale.value, evidence)
    if (recorded) byCheckId[checkId] = recorded
  }
  return byCheckId
})

function judgedAtLabel(judgedAt: Judgement['judgedAt']): string {
  return judgedAt ? formatDate(judgedAt, locale.value) : ''
}

async function submitJudgement(check: CheckResult, verdict: 'Approved' | 'Rejected') {
  const checkId = check.checkId
  if (!checkId) return
  const rationale = (rationaleByCheck[checkId] ?? '').trim()
  if (!rationale) return
  errorByCheck[checkId] = ''
  pendingCheckId.value = checkId
  const examinedEvidenceId = resolved.value.find((row) => row.check.checkId === checkId)?.evidenceRows[0]?.evidence.id
  try {
    const judgement = await requests.recordJudgement(props.requestId, checkId, verdict, rationale, examinedEvidenceId)
    sessionJudgements[checkId] = judgement
    outcomeOverride[checkId] = verdict === 'Approved' ? 'SATISFIED' : 'FAILED'
    emit('recorded')
  } catch (error) {
    errorByCheck[checkId] = errorMessage(t, te, error)
  } finally {
    pendingCheckId.value = null
  }
}

function startChangeJudgement(checkId: string) {
  changingCheckId.value = checkId
  changeReason.value = ''
}

function cancelChangeJudgement() {
  changingCheckId.value = null
  changeReason.value = ''
}

async function changeJudgement(check: CheckResult) {
  const checkId = check.checkId
  const reason = changeReason.value.trim()
  if (!checkId || !reason) return
  errorByCheck[checkId] = ''
  pendingCheckId.value = checkId
  try {
    await requests.expireJudgement(props.requestId, checkId, reason)
    delete sessionJudgements[checkId]
    outcomeOverride[checkId] = 'AWAITING_JUDGEMENT'
    rationaleByCheck[checkId] = ''
    cancelChangeJudgement()
    emit('recorded')
  } catch (error) {
    errorByCheck[checkId] = errorMessage(t, te, error)
  } finally {
    pendingCheckId.value = null
  }
}
</script>

<template>
  <!-- The parent always v-if-mounts this modal when open and unmounts it on close (there is no
       standing `open` prop to toggle), so `visible` is unconditionally true here — PrimeVue's
       Dialog still owns the modal-dialog contract (focus trap, Escape, mask-click), the same
       pattern DocumentPreviewModal.vue uses for the same v-if-mounted shape. -->
  <Dialog
    :visible="true"
    modal
    dismissable-mask
    append-to="body"
    :draggable="false"
    :show-header="false"
    data-testid="evidence-modal"
    :pt="{ mask: { 'data-testid': 'evidence-modal-mask' } }"
    class="flex max-h-(--check-evidence-modal-max-h) w-full max-w-modal flex-col rounded-modal p-7.5 shadow-2xl"
    @update:visible="(value: boolean) => { if (!value) $emit('close') }"
  >
      <div class="mb-2 flex items-start justify-between gap-3">
        <h2 class="text-[19px] font-bold tracking-[-0.01em]">
          {{ t('details.evidenceModal.title', { label }) }}
        </h2>
        <button
          type="button"
          data-testid="evidence-modal-close"
          :aria-label="t('details.modal.close')"
          class="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-canvas hover:text-ink"
          @click="$emit('close')"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <p class="mb-5 text-[13px] text-ink-secondary">
        {{ t(REVIEW_STATE_KEY[reviewState]) }}
      </p>

      <div class="flex flex-col gap-3 overflow-y-auto pr-1">
        <div
          v-for="row in verdictRows"
          :key="row.check.checkId"
          data-testid="modal-check-row"
          class="flex flex-col gap-[8px] rounded-row border border-line p-3"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="flex items-center gap-[8px] text-[13px] font-medium text-ink">
              <CheckOutcomeIcon :outcome="outcomeOf(row.check)" />
              {{ checkLabel(row.check) }}
              <span
                v-for="(identifier, index) in row.check.checkId ? (identifiersByCheckId[row.check.checkId] ?? []) : []"
                :key="identifier.id ?? `${index}-${identifierValue(identifier)}`"
                :data-testid="checkIdentifierTestId(row.check.checkId!, index)"
                class="font-mono text-[12px] font-normal text-ink-secondary"
              >
                — {{ identifierValue(identifier) }}
              </span>
            </span>
            <span class="flex shrink-0 items-center gap-[6px]">
              <span
                v-if="row.effectiveStatus"
                :data-testid="`modal-check-status-${row.check.checkId}`"
                class="rounded-full px-[8px] py-[2px] font-mono text-[10px] font-medium uppercase"
                :class="EVIDENCE_STATUS_CHIP[row.effectiveStatus]"
              >
                {{ t(`evidence.status.${row.effectiveStatus}`) }}
              </span>
              <span
                v-if="row.check.restatableByAdmin"
                data-testid="modal-check-restatable"
                class="shrink-0 rounded-full border border-status-review/30 bg-status-review-soft px-[8px] py-[2px] font-mono text-[10px] font-medium uppercase text-status-review"
              >
                {{ t('details.evidenceModal.restatable') }}
              </span>
            </span>
          </div>

          <!-- A check that reads no evidence at all (evidence: null) is computed by ASR from its own records on every
               read; an empty list means it looked and found none yet, which is not the same. -->
          <p
            v-if="row.check.evidence == null"
            data-testid="modal-check-computed-source"
            class="text-note text-ink-muted"
          >
            {{ t('details.evidenceModal.computedSource') }}
          </p>
          <dl
            v-if="row.evidenceRows.length > 0"
            data-testid="modal-check-evidence"
            class="flex flex-col gap-[4px] rounded-icon bg-canvas p-[10px] text-[12px]"
          >
            <template v-for="evidenceRow in row.evidenceRows" :key="evidenceRow.evidence.id">
              <div
                v-if="evidenceRow.evidence.id && evidenceMetaById[evidenceRow.evidence.id]"
                data-testid="modal-check-evidence-meta"
                class="text-note text-ink-muted"
              >
                {{ evidenceMetaById[evidenceRow.evidence.id] }}
              </div>
              <div
                v-if="evidenceReasonRow(t, te, evidenceRow.evidence)"
                data-testid="modal-check-evidence-reason"
                class="flex justify-between gap-3"
              >
                <dt class="font-medium text-ink-secondary">{{ fieldLabel('reason') }}</dt>
                <dd class="text-right text-ink">{{ evidenceReasonRow(t, te, evidenceRow.evidence) }}</dd>
              </div>
              <div v-for="pair in evidenceRow.fields" :key="pair.field" data-testid="modal-check-evidence-field" class="flex justify-between gap-3">
                <dt class="font-medium text-ink-secondary">{{ fieldLabel(pair.field) }}</dt>
                <dd class="text-right font-mono text-ink">{{ pair.actor ? actorLabel(t, pair.actor) : pair.value }}</dd>
              </div>
              <div
                v-if="evidenceRow.evidence.type === MANDATE_EVIDENCE_TYPE && representativeLine"
                data-testid="modal-check-named-representative"
                class="flex justify-between gap-3"
              >
                <dt class="font-medium text-ink-secondary">{{ t('details.evidenceModal.namedRepresentative') }}</dt>
                <dd class="text-right font-mono text-ink">{{ representativeLine }}</dd>
              </div>
            </template>
          </dl>

          <div
            v-if="row.legalVerdicts.length > 0 && reasoningCheckId !== row.check.checkId"
            class="flex items-center gap-[8px]"
          >
            <button
              v-if="row.legalVerdicts.includes('approve')"
              type="button"
              :data-testid="`modal-verdict-approve-${row.check.checkId}`"
              class="flex h-[34px] cursor-pointer items-center gap-[6px] rounded-icon border border-status-approved/30 bg-status-approved-soft px-[10px] text-[12px] font-medium text-status-approved"
              @click="startVerdict(row.check.checkId!, 'approve')"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
                <path d="M20 6 9 17l-5-5" />
              </svg>
              {{ t('details.evidenceVerdict.acceptEvidence') }}
            </button>
            <button
              v-if="row.legalVerdicts.includes('reject')"
              type="button"
              :data-testid="`modal-verdict-reject-${row.check.checkId}`"
              class="flex h-[34px] cursor-pointer items-center gap-[6px] rounded-icon border border-status-rejected/30 bg-white px-[10px] text-[12px] font-medium text-status-rejected"
              @click="startVerdict(row.check.checkId!, 'reject')"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
              {{ t('details.evidenceVerdict.rejectEvidence') }}
            </button>
          </div>

          <div v-if="reasoningCheckId === row.check.checkId" class="flex flex-col gap-[6px]">
            <textarea
              v-model="verdictReason"
              :data-testid="`modal-verdict-${reasoningVerdict}-reason-${row.check.checkId}`"
              rows="2"
              class="rounded-icon border border-line-strong p-2 text-[12.5px]"
              :placeholder="t('details.modal.reasonPlaceholder')"
            ></textarea>
            <div class="flex justify-start gap-[8px]">
              <button
                type="button"
                :data-testid="`modal-verdict-${reasoningVerdict}-cancel-${row.check.checkId}`"
                class="h-7 cursor-pointer rounded-icon border border-line-strong bg-white px-[10px] text-[12px] font-medium"
                @click="cancelVerdict"
              >
                {{ t('details.modal.cancel') }}
              </button>
              <button
                type="button"
                :data-testid="`modal-verdict-${reasoningVerdict}-confirm-${row.check.checkId}`"
                :disabled="verdictReason.trim() === ''"
                class="h-7 cursor-pointer rounded-icon border bg-white px-[10px] text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-[0.45]"
                :class="reasoningVerdict === 'approve' ? 'border-status-approved/30 text-status-approved' : 'border-status-rejected/30 text-status-rejected'"
                @click="confirmVerdict(row.check.checkId!, row.primaryEvidence!)"
              >
                {{ reasoningVerdict === 'approve' ? t('details.evidenceVerdict.acceptEvidence') : t('details.evidenceVerdict.rejectEvidence') }}
              </button>
            </div>
          </div>

          <p
            v-if="verdictErrors[row.check.checkId ?? '']"
            :data-testid="`modal-verdict-error-${row.check.checkId}`"
            class="text-[12px] font-medium text-status-rejected"
          >
            {{ verdictErrors[row.check.checkId ?? ''] }}
          </p>

          <!-- The judgement action, for a check the register cannot decide itself only —
               never for one it computed. Same row as the check's own evidence above, not a
               separate entry, so an artefact and the judgement about it read together. -->
          <div v-if="isAdminDecidable(row.check)" :data-testid="`modal-judgement-${row.check.checkId}`" class="rounded-icon border border-line-strong p-[10px] text-[12px]">
            <template v-if="outcomeOf(row.check) === 'AWAITING_JUDGEMENT'">
              <label class="mb-[6px] flex flex-col gap-[4px] font-medium text-ink-secondary">
                {{ t('details.evidenceModal.judgement.rationaleLabel') }}
                <textarea
                  v-model="rationaleByCheck[row.check.checkId!]"
                  :data-testid="`modal-judgement-rationale-${row.check.checkId}`"
                  rows="2"
                  class="rounded-icon border border-line-strong p-2 text-[12.5px] font-normal"
                ></textarea>
              </label>
              <p v-if="errorByCheck[row.check.checkId!]" :data-testid="`modal-judgement-error-${row.check.checkId}`" class="mb-[6px] font-medium text-status-rejected">
                {{ errorByCheck[row.check.checkId!] }}
              </p>
              <div class="flex gap-[8px]">
                <button
                  type="button"
                  :data-testid="`modal-judgement-approve-${row.check.checkId}`"
                  :disabled="!rationaleByCheck[row.check.checkId!]?.trim() || pendingCheckId === row.check.checkId"
                  class="h-8 cursor-pointer rounded-icon border border-status-approved bg-status-approved-soft px-3 text-[12px] font-medium text-status-approved disabled:cursor-not-allowed disabled:opacity-[0.45]"
                  @click="submitJudgement(row.check, 'Approved')"
                >
                  {{ t('evidence.status.Approved') }}
                </button>
                <button
                  type="button"
                  :data-testid="`modal-judgement-reject-${row.check.checkId}`"
                  :disabled="!rationaleByCheck[row.check.checkId!]?.trim() || pendingCheckId === row.check.checkId"
                  class="h-8 cursor-pointer rounded-icon border border-status-rejected bg-status-rejected-soft px-3 text-[12px] font-medium text-status-rejected disabled:cursor-not-allowed disabled:opacity-[0.45]"
                  @click="submitJudgement(row.check, 'Rejected')"
                >
                  {{ t('evidence.status.Rejected') }}
                </button>
              </div>
            </template>
            <template v-else>
              <p v-if="recordedJudgements[row.check.checkId!]" :data-testid="`modal-judgement-recorded-${row.check.checkId}`" class="text-ink-secondary">
                {{ t('details.evidenceModal.judgement.recorded', recordedJudgements[row.check.checkId!]!) }}
              </p>
              <p v-else data-testid="modal-judgement-already-decided" class="text-ink-secondary">
                {{ t('details.evidenceModal.judgement.alreadyDecided') }}
              </p>
              <p v-if="errorByCheck[row.check.checkId!]" :data-testid="`modal-judgement-error-${row.check.checkId}`" class="mt-[6px] font-medium text-status-rejected">
                {{ errorByCheck[row.check.checkId!] }}
              </p>
              <button
                v-if="changingCheckId !== row.check.checkId"
                type="button"
                :data-testid="`modal-judgement-change-${row.check.checkId}`"
                :disabled="pendingCheckId === row.check.checkId"
                class="mt-[6px] h-7 cursor-pointer rounded-icon border border-line-strong bg-white px-[10px] text-[11.5px] font-medium text-ink disabled:cursor-not-allowed disabled:opacity-[0.45]"
                @click="startChangeJudgement(row.check.checkId!)"
              >
                {{ t('details.evidenceModal.judgement.change') }}
              </button>
              <div v-else class="mt-[6px] flex flex-col gap-[6px]">
                <textarea
                  v-model="changeReason"
                  :data-testid="`modal-judgement-change-reason-${row.check.checkId}`"
                  rows="2"
                  class="rounded-icon border border-line-strong p-2 text-[12.5px] font-normal"
                  :placeholder="t('details.modal.reasonPlaceholder')"
                ></textarea>
                <div class="flex justify-start gap-[8px]">
                  <button
                    type="button"
                    :data-testid="`modal-judgement-change-cancel-${row.check.checkId}`"
                    class="h-7 cursor-pointer rounded-icon border border-line-strong bg-white px-[10px] text-[11.5px] font-medium"
                    @click="cancelChangeJudgement"
                  >
                    {{ t('details.modal.cancel') }}
                  </button>
                  <button
                    type="button"
                    :data-testid="`modal-judgement-change-confirm-${row.check.checkId}`"
                    :disabled="!changeReason.trim() || pendingCheckId === row.check.checkId"
                    class="h-7 cursor-pointer rounded-icon border border-line-strong bg-white px-[10px] text-[11.5px] font-medium text-ink disabled:cursor-not-allowed disabled:opacity-[0.45]"
                    @click="changeJudgement(row.check)"
                  >
                    {{ t('details.evidenceModal.judgement.change') }}
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>

        <p v-if="hasNoEvidence" data-testid="modal-no-evidence" class="text-[13px] text-ink-secondary">
          {{ t('details.evidenceModal.noEvidence') }}
        </p>

        <div
          v-if="unmatchedIdentifiers.length > 0"
          data-testid="modal-unmatched-identifiers"
          class="flex flex-col gap-[4px] rounded-icon bg-canvas p-[10px] text-[12px]"
        >
          <p class="font-medium text-ink-secondary">{{ t('details.evidenceModal.otherIdentifiers') }}</p>
          <div
            v-for="identifier in unmatchedIdentifiers"
            :key="identifier.id"
            data-testid="modal-unmatched-identifier"
            class="flex justify-between gap-3 font-mono text-ink"
          >
            {{ identifierValue(identifier) }}
          </div>
        </div>
      </div>

      <div class="mt-5 flex items-center justify-between gap-3">
        <p data-testid="evidence-modal-logged" class="text-[12px] text-ink-faint">
          {{ t('details.evidenceModal.logged') }}
        </p>
        <button
          type="button"
          data-testid="evidence-modal-done"
          class="h-[42px] shrink-0 cursor-pointer rounded-control border border-line-strong bg-white px-[18px] text-[14px] font-medium"
          @click="$emit('close')"
        >
          {{ t('details.modal.close') }}
        </button>
      </div>
  </Dialog>
</template>
