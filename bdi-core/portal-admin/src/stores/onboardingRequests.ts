import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'

import {
  SessionExpiredError,
  onboardingDataSource,
  type AdminOnboardingRequest,
  type AdmissionSummary,
  type CheckOverride,
  type Evaluation,
  type Evidence,
  type JudgementVerdict,
} from '@/data'
import { factsOf, requestWork } from '@/lib/requestFilters'
import type { EvidenceVerdict } from '@/lib/evidenceVocabulary'
import {
  isArchived,
  isOpen,
  isRecentlyClosed,
  isTerminal,
  needsAction,
  needsReview,
  type TabKey,
} from '@/lib/requestQueue'
import { useSettingsStore } from './settings'

/**
 * Shared view of the onboarding queue. All screens and the nav badge read the
 * same list so a lifecycle action taken on one screen updates every count
 * reactively. Data flows exclusively through the seam (TDR-CORE-0010); this store
 * adds only caching and derived counts, no domain logic.
 */
export const useOnboardingRequestsStore = defineStore('onboardingRequests', () => {
  const requests = ref<AdminOnboardingRequest[]>([])
  const loaded = ref(false)
  const loading = ref(false)
  /**
   * Why the queue could not be fetched, as the caught error itself: screens show it, translated through
   * `errorMessage`, instead of a blank list. Kept untranslated so the words follow a language switch.
   */
  const loadError = ref<unknown>(null)
  /**
   * True until the first full list read has completed, unless a read failed. Rows a single-row read
   * (`refreshOne`) put in the store before then are not the queue, so screens show a loading state instead.
   */
  const firstLoadPending = computed(() => !loaded.value && loadError.value === null)
  const settings = useSettingsStore()
  /**
   * COMP-1016: which of the four DELTA-2026086 §5 tabs the queue screen last
   * showed, kept here rather than as view-local state so it survives a
   * RequestsListView unmount/remount — the back-link from an OBR detail page
   * round-trips through exactly that, and previously always reset to
   * `needsAction`. `load()` deliberately never touches this: reloading the
   * queue must never move the admin off the tab they were reading.
   */
  const activeTab = ref<TabKey>('needsAction')

  /**
   * Orders reads against row writes. `writeClock` ticks on every `refreshOne` landing and every list
   * start; `rowWrittenAt` records the tick at which `refreshOne` last wrote each row. A list response
   * only replaces rows that no `refreshOne` wrote after that list began, so a slow list can never
   * overwrite a fresher single-row read.
   */
  let writeClock = 0
  const rowWrittenAt = new Map<string, number>()
  /**
   * What the last `refreshOne` of each request read: its byId view and its evaluation. A screen showing that
   * request takes both from here after a write instead of reading them a second time.
   */
  const lastRead = shallowRef<Record<string, RowRead>>({})
  const readBack = (requestId: string): RowRead | undefined => lastRead.value[requestId]
  /** Drops what an earlier `refreshOne` read for a request, so a screen never shows it as a later write's read. */
  function forgetRead(requestId: string) {
    if (!(requestId in lastRead.value)) return
    const rest = { ...lastRead.value }
    delete rest[requestId]
    lastRead.value = rest
  }
  const writtenSince = (id: string | undefined, tick: number) =>
    id !== undefined && (rowWrittenAt.get(id) ?? 0) > tick

  async function load(options?: { force?: boolean }) {
    if (loaded.value && !options?.force) return
    loadError.value = null
    loading.value = true
    const startedAt = ++writeClock
    try {
      // COMP-580: every consumer of the counts below reads the fetched
      // threshold, not the store's fallback — loading it here, alongside the
      // requests, means no call site (AdminNav's badge included) has to
      // remember to load settings itself before this store's counts mean
      // anything.
      const [requestList] = await Promise.all([
        onboardingDataSource.listOnboardingRequests(),
        settings.load(),
      ])
      const cachedById = new Map(requests.value.map((request) => [request.id, request]))
      const merged = requestList.map((listed) => {
        const cached = cachedById.get(listed.id)
        return cached && writtenSince(listed.id, startedAt) ? cached : listed
      })
      // A row written after this list began and absent from it is newer than the list, so it stays.
      const listedIds = new Set(requestList.map((listed) => listed.id))
      for (const cached of requests.value) {
        if (!listedIds.has(cached.id) && writtenSince(cached.id, startedAt)) {
          merged.push(cached)
        }
      }
      requests.value = merged
      loaded.value = true
    } catch (error) {
      // A lost session already triggered the full-page re-login; anything else
      // is worth words on screen.
      if (error instanceof SessionExpiredError) return
      loadError.value = error
    } finally {
      loading.value = false
    }
  }

  // DELTA-2026086 §5's four tabs, so the nav badge and the dashboard count
  // exactly what the queue screen's own tabs count — one `now` per computation
  // so a request can't land on one side of the tab boundary in the badge and
  // the other in the list.
  const needsActionCount = computed(() => {
    const now = new Date()
    const threshold = settings.overdueThresholdDaysFor
    return requests.value.filter((request) => needsAction(request, now, threshold)).length
  })
  // The mock dashboard and its nav badge read one set of facts, including the per-status overdue thresholds.
  const dashboardWorkFacts = computed(() => {
    if (!loaded.value) return []
    const now = new Date()
    return requests.value.map((request) => factsOf(request, now, settings.overdueThresholdDaysFor))
  })
  const dashboardOpenTasks = computed(() => dashboardWorkFacts.value.filter((facts) => requestWork(facts) === 'admin'))
  const openCount = computed(() => {
    const now = new Date()
    const threshold = settings.overdueThresholdDaysFor
    return requests.value.filter((request) => isOpen(request, now, threshold)).length
  })
  const recentlyClosedCount = computed(() => {
    const now = new Date()
    return requests.value.filter((request) => isRecentlyClosed(request, now)).length
  })
  const archivedCount = computed(() => {
    const now = new Date()
    return requests.value.filter((request) => isArchived(request, now)).length
  })
  const needsReviewCount = computed(() => requests.value.filter(needsReview).length)

  const byId = computed(
    () => (requestId: string) =>
      requests.value.find((request) => request.id === requestId),
  )

  /** Runs a lifecycle transition and refreshes the queue so every screen updates. */
  async function transition<T>(action: () => Promise<T>): Promise<T> {
    const result = await action()
    await load({ force: true })
    return result
  }

  /**
   * Replaces one cached row with its fresh server state, rather than reloading the whole queue.
   * The list endpoint recomputes every open row's `OnboardingEvaluator` rollup on every call
   * (`OnboardingRequestServiceImpl.list`, no caching) — fine for an occasional full refresh, but
   * COMP-1136 found admins felt a multi-second stall on every single Approve/Decline/Send back
   * click, because `transition()`'s full reload paid that N-row cost for a write that only ever
   * changes the one row it targets. `getOnboardingRequest` is the row's own fields, but always
   * carries a `null` rollup (the byId screen gets its checklist from the separate `/evaluation`
   * read instead, per its own contract) — so the live rollup here comes from `getEvaluation`
   * instead, the same read the request-detail screen makes when it loads.
   * A terminal request gets no rollup, as in the list (`OnboardingRequestServiceImpl.rollupFor`): the
   * evaluation would still answer one, but nothing is left to act on.
   * Both reads are kept for {@link readBack}, stored before the row is written so a screen reacting to the
   * row change already finds them.
   * Rejects when either read fails, leaving the cached row as it was; `transitionOne` is the caller
   * that absorbs that rejection.
   */
  async function refreshOne(requestId: string): Promise<void> {
    const [updated, evaluation] = await Promise.all([
      onboardingDataSource.getOnboardingRequest(requestId),
      onboardingDataSource.getEvaluation(requestId),
    ])
    if (!updated) {
      forgetRead(requestId)
      return
    }
    const merged: AdminOnboardingRequest = {
      ...updated,
      rollup: isTerminal(updated) ? null : (evaluation?.rollup ?? null),
    }
    lastRead.value = { ...lastRead.value, [requestId]: { request: updated, evaluation } }
    rowWrittenAt.set(requestId, ++writeClock)
    const index = requests.value.findIndex((request) => request.id === requestId)
    if (index === -1) requests.value.push(merged)
    else requests.value[index] = merged
  }

  /**
   * Like `transition`, but for a write that only ever changes the ONE request it targets — see
   * {@link refreshOne}. Once the write has resolved it is done: a failing re-read does not turn it
   * into a rejection (the caller would report a failure for a change the server already holds).
   * The re-read error lands in `loadError`, as in `load()` (a lost session stays quiet), and the
   * write's result is returned. A rejecting write still rejects, before any re-read.
   */
  async function transitionOne<T>(requestId: string, action: () => Promise<T>): Promise<T> {
    const result = await action()
    try {
      await refreshOne(requestId)
    } catch (error) {
      // Whatever an earlier write left behind no longer matches the server.
      forgetRead(requestId)
      if (!(error instanceof SessionExpiredError)) loadError.value = error
    }
    return result
  }

  /**
   * Approving admits the applicant, so it hands the admission summary back to the caller.
   * `overrides` are the admin's per-check waivers (COMP-913); approval is refused while a
   * standing block goes un-overridden.
   */
  const approve = (
    requestId: string,
    reason: string,
    overrides: CheckOverride[] = [],
  ): Promise<AdmissionSummary> =>
    transitionOne(requestId, () => onboardingDataSource.approve(requestId, reason, overrides))
  const reject = (requestId: string, note: string) =>
    transitionOne(requestId, () => onboardingDataSource.reject(requestId, note))
  const sendBack = (requestId: string, note?: string) =>
    transitionOne(requestId, () => onboardingDataSource.sendBack(requestId, note))
  const archive = (requestId: string) => transitionOne(requestId, () => onboardingDataSource.archive(requestId))
  const deleteRequest = (requestId: string) =>
    transition(() => onboardingDataSource.deleteRequest(requestId))
  /** Flags or unflags one request, then re-reads that request so its marker and Needs-action promotion show on every screen. */
  const flag = (requestId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.flag(requestId, reason))
  const unflag = (requestId: string) => transitionOne(requestId, () => onboardingDataSource.unflag(requestId))
  /** Sends one reminder, then re-reads the reminded request so its last-reminder fields are fresh. */
  const sendReminder = (requestId: string) =>
    transitionOne(requestId, () => onboardingDataSource.sendReminder(requestId))
  /**
   * Writes an evidence verdict, then re-reads the request that carries the evidence. The next screen that reads
   * this row from `requests` shows the verdict.
   */
  const approveEvidence = (requestId: string, evidenceId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.approveEvidence(requestId, evidenceId, reason))
  const rejectEvidence = (requestId: string, evidenceId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.rejectEvidence(requestId, evidenceId, reason))
  const expireEvidence = (requestId: string, evidenceId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.expireEvidence(requestId, evidenceId, reason))
  /**
   * One verdict on one evidence row, moving that row's own evidence lifecycle — the T&C signature included. Both the
   * Documents list and the evidence modal call this, so the two can never route the same verdict differently.
   */
  const recordEvidenceVerdict = (requestId: string, evidence: Evidence, verdict: EvidenceVerdict, reason: string) => {
    if (!evidence.id) return Promise.resolve()
    if (verdict === 'approve') return approveEvidence(requestId, evidence.id, reason)
    if (verdict === 'reject') return rejectEvidence(requestId, evidence.id, reason)
    return expireEvidence(requestId, evidence.id, reason)
  }

  /**
   * Writes the Decision panel's identifier verify/reject verdict, then re-reads that request so its cached row
   * carries the verdict. `DecisionPanel.vue` reaches the data seam only through these.
   */
  const verifyIdentifier = (requestId: string, identifierId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.verifyIdentifier(requestId, identifierId, reason))
  const rejectIdentifier = (requestId: string, identifierId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.rejectIdentifier(requestId, identifierId, reason))
  /** Writes the Decision panel's per-decision Yes/No verdict, then re-reads that request, like the identifier writes above. */
  const verifyDecision = (requestId: string, decisionId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.verifyDecision(requestId, decisionId, reason))
  const rejectDecision = (requestId: string, decisionId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.rejectDecision(requestId, decisionId, reason))
  /** Takes a step's acceptance back (Accept clicked again on a done step), then re-reads the request. */
  const reopenDecision = (requestId: string, decisionId: string) =>
    transitionOne(requestId, () => onboardingDataSource.reopenDecision(requestId, decisionId))
  /** A straight passthrough to the evaluation read. No screen reads it through the store: RequestDetailsView calls the data source. */
  const getEvaluation = (requestId: string): Promise<Evaluation | undefined> =>
    onboardingDataSource.getEvaluation(requestId)

  /**
   * The evidence modal's judgement action on an admin-decided check. A judgement changes a check's
   * outcome, not the request's own status, but it moves the cached row's rollup, so only that request is
   * re-read — which also hands the detail screen the fresh evaluation through {@link readBack}.
   */
  const recordJudgement = (
    requestId: string,
    checkId: string,
    verdict: JudgementVerdict,
    rationale: string,
    examinedEvidenceId?: string,
  ) =>
    transitionOne(requestId, () =>
      onboardingDataSource.recordJudgement(requestId, checkId, verdict, rationale, examinedEvidenceId),
    )
  const expireJudgement = (requestId: string, checkId: string, reason: string) =>
    transitionOne(requestId, () => onboardingDataSource.expireJudgement(requestId, checkId, reason))

  /** An administrator's own upload to the request's file, then a re-read so the Documents column shows it. */
  const uploadAdminDocument = (requestId: string, file: File) =>
    transitionOne(requestId, () => onboardingDataSource.uploadAdminDocument(requestId, file))
  /** The documents linked as evidence to each review answer, by the answer's subject. */
  const listReviewDocumentLinks = (requestId: string) => onboardingDataSource.listReviewDocumentLinks(requestId)
  const linkReviewDocuments = (requestId: string, subject: string, evidenceIds: readonly string[]) =>
    onboardingDataSource.linkReviewDocuments(requestId, subject, evidenceIds)

  /** Adds an admin note, then re-reads the annotated request. */
  const addNote = (requestId: string, text: string) =>
    transitionOne(requestId, () => onboardingDataSource.addNote(requestId, text))

  /**
   * COMP-415/417: runs `action` over every id sequentially, so one row's 409
   * (no longer legal) never stops the rest from being tried — each id gets its
   * own outcome back, and the queue is refreshed once at the end, mirroring
   * the single-row `transition` helper above.
   */
  async function runBulk(
    requestIds: string[],
    action: (requestId: string) => Promise<unknown>,
  ): Promise<BulkResult[]> {
    const results: BulkResult[] = []
    for (const requestId of requestIds) {
      try {
        await action(requestId)
        results.push({ requestId, ok: true })
      } catch (error) {
        results.push({ requestId, ok: false, error })
      }
    }
    await load({ force: true })
    return results
  }

  const sendReminderBulk = (requestIds: string[]) =>
    runBulk(requestIds, (requestId) => onboardingDataSource.sendReminder(requestId))
  /** COMP-417: bulk Archive over the current selection, one outcome per id. */
  const archiveBulk = (requestIds: string[]) =>
    runBulk(requestIds, (requestId) => onboardingDataSource.archive(requestId))
  /** COMP-417: bulk Delete over the current selection, one outcome per id. */
  const deleteBulk = (requestIds: string[]) =>
    runBulk(requestIds, (requestId) => onboardingDataSource.deleteRequest(requestId))

  return {
    requests,
    loaded,
    loading,
    loadError,
    firstLoadPending,
    load,
    activeTab,
    needsActionCount,
    dashboardWorkFacts,
    dashboardOpenTasks,
    openCount,
    recentlyClosedCount,
    archivedCount,
    needsReviewCount,
    byId,
    refreshOne,
    readBack,
    forgetRead,
    approve,
    reject,
    sendBack,
    archive,
    deleteRequest,
    flag,
    unflag,
    sendReminder,
    approveEvidence,
    recordEvidenceVerdict,
    rejectEvidence,
    expireEvidence,
    verifyIdentifier,
    rejectIdentifier,
    verifyDecision,
    rejectDecision,
    reopenDecision,
    getEvaluation,
    recordJudgement,
    expireJudgement,
    uploadAdminDocument,
    listReviewDocumentLinks,
    linkReviewDocuments,
    addNote,
    sendReminderBulk,
    archiveBulk,
    deleteBulk,
  }
})

/** What one `refreshOne` read for a request: its byId view and its evaluation (undefined when none exists). */
export interface RowRead {
  request: AdminOnboardingRequest
  evaluation: Evaluation | undefined
}

/**
 * One row's outcome from any of {@link useOnboardingRequestsStore}'s bulk
 * actions (COMP-415's `sendReminderBulk`, COMP-417's `archiveBulk`/
 * `deleteBulk`) — generalised from the reminder-only shape it started as,
 * since all three bulk actions report the same per-row {id, ok, error?}.
 */
export interface BulkResult {
  requestId: string
  ok: boolean
  /** The caught error itself, for the view to translate through `errorMessage`. */
  error?: unknown
}
