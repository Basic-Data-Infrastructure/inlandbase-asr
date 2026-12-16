import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

import {
  ApiError,
  NamedProblemError,
  SessionExpiredError,
  onboardingDataSource,
  type EvidenceUploadKind,
  type OnboardingRequest,
  type SubmitBlocker,
} from '@/data'
import { submitBlockerPresentation, type BlockerField } from '@/lib/submitBlockers'
import { useAuthStore } from '@/stores/auth'

/** One owner's answer to a request awaiting their confirmation. */
export interface HolderAnswer {
  requestId: string
  /** True confirms the request, false declines it. */
  accept: boolean
}

/** The request the applicant just withdrew, for the shell's notice. */
export interface CancelledNotice {
  readonly name?: string
}

/** How long the withdrawal notice stays before it closes by itself. */
export const CANCELLED_NOTICE_MS = 5000

/**
 * What the owner's answers did: the organisations added to their applications,
 * those removed from their account, and whether the rest turned out to be
 * answered elsewhere.
 */
export interface HolderToast {
  added: string[]
  removed: string[]
  /** True when a refusal showed the rest of the batch was already answered elsewhere. */
  alreadyAnswered?: boolean
}

/**
 * How a batch of the owner's answers ended: every answer `saved`; `unsaved`,
 * with requests still awaiting an answer; or `answeredElsewhere`, a refusal
 * after which nothing awaits any more.
 */
export type HolderOutcome = 'saved' | 'unsaved' | 'answeredElsewhere'

/**
 * Writes the applicant's edits to the given request through the association's own edit endpoint; rejects with the
 * seam's errors. The store passes the request id it then submits and reloads, so the two cannot name different
 * requests.
 */
export type SaveEdits = (requestId: string) => Promise<unknown>

/**
 * The applicant's own onboarding requests (D2, COMP-258). A sibling of the
 * admin onboardingRequests store, deliberately separate: it reads the
 * owner-scoped seam (`/mine` and the owner-scoped by-id) so a member only ever
 * loads their own applications, and it carries no admin lifecycle verbs. Data
 * flows exclusively through the seam (TDR-CORE-0010); the store adds caching and a
 * single loaded-request slot for the status page, no domain logic.
 */
export const useMyRequestsStore = defineStore('myRequests', () => {
  const requests = ref<OnboardingRequest[]>([])
  const loaded = ref(false)
  /** Why the list could not be fetched, as the caught error; the view shows it instead of a blank page. */
  const loadError = ref<unknown>(null)
  /**
   * True when `requests` is the list the service last returned. False when it
   * was blanked because the caller lacks the requestor role, or when the last
   * forced reload failed: an empty list then says nothing about the requests.
   */
  let listFromService = false

  async function load(options?: { force?: boolean }) {
    if (loaded.value && !options?.force) return
    loadError.value = null
    listFromService = false
    // A caller who never submitted an onboarding request (e.g. a participant
    // representative invited onto an existing participant) never earned the `requestor`
    // role the seam requires — skip the call rather than round-trip a 403 the
    // auth store already knows is coming.
    const auth = useAuthStore()
    if (auth.status === 'authenticated' && !auth.isRequestor) {
      requests.value = []
      loaded.value = true
      return
    }
    try {
      requests.value = await onboardingDataSource.listMyOnboardingRequests()
      listFromService = true
      loaded.value = true
    } catch (error) {
      // A lost session already triggered the full-page re-login; stay quiet.
      if (error instanceof SessionExpiredError) return
      // Belt-and-braces: the role can change server-side between page loads.
      if (error instanceof ApiError && error.status === 403) {
        requests.value = []
        loaded.value = true
        return
      }
      loadError.value = error
    }
  }

  /** The request the status page is showing; undefined once loaded means not found. */
  const current = ref<OnboardingRequest | undefined>()
  const currentLoaded = ref(false)
  /**
   * Why the last load or write of the current request failed, as the caught error itself: a view translates it
   * through `errorMessage`, so its words follow the problem code and a language switch.
   */
  const currentError = ref<unknown>(null)

  /** The id of the newest {@link loadOne} call, so a slower, older response cannot overwrite a newer one. */
  let latestRequestedId: string | undefined

  /**
   * Loads one request into the current slot. A request of a different id is
   * dropped from the slot first, so a view never shows (or redirects on) the
   * previously viewed request while this one is in flight; a reload of the same
   * id keeps it, so a save or submit does not blank the page or reseed the form.
   */
  async function loadOne(requestId: string) {
    latestRequestedId = requestId
    if (current.value?.id !== requestId) current.value = undefined
    currentLoaded.value = false
    currentError.value = null
    try {
      const loaded = await onboardingDataSource.getMyOnboardingRequest(requestId)
      if (latestRequestedId !== requestId) return
      current.value = loaded
      currentLoaded.value = true
    } catch (error) {
      if (error instanceof SessionExpiredError || latestRequestedId !== requestId) return
      currentError.value = error
    }
  }

  /** True while a save/resubmit round-trip is in flight; the view disables its actions. */
  const saving = ref(false)

  /**
   * The named things wrong with the most recent write (COMP-346/347): the
   * submit guard's blocking checks on a 409, or the register's field violations
   * on a validation 400 — both arrive in the same shape and read the same to the
   * applicant. Cleared at the start of every write like currentError. A refusal
   * carrying no named entries leaves this empty, so the wizard falls through to
   * the plain currentError message.
   */
  const currentBlockers = ref<SubmitBlocker[]>([])

  /**
   * Persists the applicant's edits through `save` (the association's own edit
   * endpoint, whose body is its own), then reloads the current request so
   * the page reflects what the backend now holds. Returns whether it succeeded
   * so the caller can chain a resubmit only on a clean save. A lost session has
   * already triggered the full-page re-login, so it resolves to false quietly.
   */
  async function saveForLater(requestId: string, save: SaveEdits): Promise<boolean> {
    return runWrite(async () => {
      await save(requestId)
    }, requestId)
  }

  /**
   * Saves the edits (PUT) and, only if that succeeds, submits the request (POST)
   * so it moves Draft->Submitted with the applicant's final details already
   * applied — never a submit that queues the stale, pre-edit draft. Mirrors
   * {@link resubmit}; used by the wizard's final Submit on a Draft (COMP-252).
   */
  async function submit(requestId: string, save: SaveEdits): Promise<boolean> {
    return runWrite(async () => {
      await save(requestId)
      await onboardingDataSource.submitMyOnboardingRequest(requestId)
    }, requestId)
  }

  /**
   * Saves the edits (PUT) and, only if that succeeds, resubmits the request
   * (POST) so it moves ChangesRequested->UnderReview with the corrections
   * already applied — never a resubmit that strands the old, flagged details.
   */
  async function resubmit(requestId: string, save: SaveEdits): Promise<boolean> {
    return runWrite(async () => {
      await save(requestId)
      await onboardingDataSource.resubmitMyOnboardingRequest(requestId)
    }, requestId)
  }

  /**
   * Uploads a verification document as evidence on one of the request's
   * identifiers (the wizard Step-2 volmacht branch), then reloads so the page
   * reflects the document now on file. A lost session has already triggered the
   * full-page re-login, so it resolves to false quietly.
   */
  async function uploadEvidence(
    requestId: string,
    identifierId: string,
    file: File,
    kind?: EvidenceUploadKind,
  ): Promise<boolean> {
    return runWrite(
      () =>
        onboardingDataSource
          .uploadEvidenceDocument(requestId, identifierId, file, kind)
          .then(() => {}),
      requestId,
    )
  }

  /** The withdrawal the shell's notice reads back; `name` is absent for a request saved without one. */
  const cancelledNotice = ref<CancelledNotice | null>(null)
  let cancelledNoticeTimer: ReturnType<typeof setTimeout> | undefined

  function dismissCancelledNotice(): void {
    clearTimeout(cancelledNoticeTimer)
    cancelledNotice.value = null
  }

  /**
   * Withdraws the applicant's own open request, resolving true on a
   * withdrawal and false on a refusal. A withdrawal reloads the list and opens `cancelledNotice`.
   *
   * @implNote Runs through the same error guard every other applicant write
   * uses: a 409 (the admin decided first), a 403, or an offline fetch lands in
   * `currentError` instead of an unhandled rejection. The full list is reloaded
   * rather than {@link loadOne}'s single slot, so the list shows the new status.
   * The notice closes after {@link CANCELLED_NOTICE_MS} or on dismiss.
   */
  async function cancel(requestId: string): Promise<boolean> {
    const shown = current.value?.id === requestId ? current.value : undefined
    const name = (byId.value(requestId)?.legalName ?? shown?.legalName)?.trim() || undefined
    const ok = await withWriteGuard(() => onboardingDataSource.cancelMyOnboardingRequest(requestId))
    if (ok) {
      clearTimeout(cancelledNoticeTimer)
      cancelledNotice.value = { name }
      cancelledNoticeTimer = setTimeout(dismissCancelledNotice, CANCELLED_NOTICE_MS)
      await load({ force: true })
    }
    return ok
  }

  async function runWrite(write: () => Promise<void>, requestId: string): Promise<boolean> {
    const ok = await withWriteGuard(write)
    if (ok) {
      await loadOne(requestId)
      refreshListEntry()
    }
    return ok
  }

  /**
   * Folds the row {@link loadOne} just fetched back into the cached list
   * (COMP-675). Without this a submit left the list holding the pre-write
   * status: {@link load} short-circuits once loaded, so the applicant landing
   * back on the list saw the old status until something forced a refetch. The
   * fresh row is already in hand, so patching it in beats a second list call —
   * and keeps that short-circuit worth having. A request absent from the list
   * (never loaded, or another owner's) is left alone rather than appended.
   */
  function refreshListEntry(): void {
    const fresh = current.value
    if (!fresh) return
    const index = requests.value.findIndex((request) => request.id === fresh.id)
    if (index >= 0) requests.value[index] = fresh
  }

  /**
   * Shared try/catch/finally for every applicant write: clears the previous
   * error, runs `write`, and on failure records `currentError`/`currentBlockers`
   * instead of letting the rejection propagate — a lost session has already
   * triggered the full-page re-login, so that case resolves to false quietly.
   * {@link runWrite} and {@link cancel} differ only in what they reload on
   * success.
   */
  async function withWriteGuard(write: () => Promise<void>): Promise<boolean> {
    saving.value = true
    currentError.value = null
    currentBlockers.value = []
    try {
      await write()
      return true
    } catch (error) {
      if (error instanceof SessionExpiredError) return false
      currentError.value = error
      if (error instanceof NamedProblemError) currentBlockers.value = error.blockers
      return false
    } finally {
      saving.value = false
    }
  }

  /**
   * Drops the submit blockers that name `field`: the applicant changed the answer they
   * were about. The next refusal brings back whichever still holds. Dropping the last one
   * clears the refusal too: the applicant answered all of it, and the view would otherwise
   * fall back to the generic error banner in the list's place.
   */
  function dropBlockersNaming(field: BlockerField): void {
    const kept = currentBlockers.value.filter((blocker) => submitBlockerPresentation(blocker).field !== field)
    if (kept.length === currentBlockers.value.length) return
    currentBlockers.value = kept
    if (kept.length === 0) currentError.value = null
  }

  /**
   * The requests filed against the caller's own claimed account that wait for
   * their answer. The service marks them explicitly, and they stay `Created`
   * until answered, so the marker is what tells them from any other request.
   */
  const awaitingHolder = computed(() =>
    requests.value.filter((request) => request.awaitingHolderConfirmation === true),
  )

  /** Why the last answer could not be saved, as the caught error; the modal shows that it failed and stays open. */
  const holderError = ref<unknown>(null)

  /** True while the notice is a refused batch's, so the owner's retry adds to it. */
  let retryContinuesNotice = false

  // With nothing awaiting there is no modal to carry an error and no retry to
  // continue a notice, so a request that later returns to awaiting reopens the
  // modal without a stale error, and its batch's notice names only its own.
  watch(
    awaitingHolder,
    (awaiting) => {
      if (awaiting.length) return
      holderError.value = null
      retryContinuesNotice = false
    },
    { flush: 'sync' },
  )

  /** The outcome of the last answered batch, for the shell's confirmation notice. */
  const holderToast = ref<HolderToast | null>(null)

  /**
   * Sends the owner's answers, one confirm or decline per request, and reports
   * what they did in `holderToast`. Resolves to how the batch ended; an
   * `unsaved` batch leaves the reason in `holderError`.
   *
   * @implNote The first refusal stops the batch and reloads the list, so only
   * requests the service still reports as awaiting remain. Only a reload the
   * service itself answered with nothing awaiting counts as answered
   * elsewhere. The notice of a refused batch stays open: the next batch adds
   * to it, until it is dismissed, a batch saves every answer, or nothing is
   * left awaiting.
   */
  async function answerHolder(answers: readonly HolderAnswer[]): Promise<HolderOutcome> {
    holderError.value = null
    const previous = retryContinuesNotice ? holderToast.value : null
    const notice: HolderToast = { added: [...(previous?.added ?? [])], removed: [...(previous?.removed ?? [])] }
    retryContinuesNotice = false
    saving.value = true
    try {
      for (const answer of answers) {
        const name = byId.value(answer.requestId)?.legalName ?? ''
        try {
          if (answer.accept) {
            await onboardingDataSource.confirmHolderOnboardingRequest(answer.requestId)
            notice.added.push(name)
          } else {
            await onboardingDataSource.declineHolderOnboardingRequest(answer.requestId)
            notice.removed.push(name)
          }
        } catch (error) {
          if (error instanceof SessionExpiredError) return 'unsaved'
          await load({ force: true })
          if (listFromService && awaitingHolder.value.length === 0) {
            holderToast.value = { ...notice, alreadyAnswered: true }
            return 'answeredElsewhere'
          }
          holderError.value = error
          retryContinuesNotice = awaitingHolder.value.length > 0
          holderToast.value = notice.added.length || notice.removed.length ? notice : null
          return 'unsaved'
        }
      }
    } finally {
      saving.value = false
    }
    holderToast.value = notice
    await load({ force: true })
    return 'saved'
  }

  function dismissHolderToast(): void {
    retryContinuesNotice = false
    holderToast.value = null
  }

  const byId = computed(
    () => (requestId: string) =>
      requests.value.find((request) => request.id === requestId),
  )

  return {
    requests,
    loaded,
    loadError,
    load,
    current,
    currentLoaded,
    currentError,
    loadOne,
    saving,
    currentBlockers,
    dropBlockersNaming,
    saveForLater,
    submit,
    resubmit,
    uploadEvidence,
    cancel,
    cancelledNotice,
    dismissCancelledNotice,
    awaitingHolder,
    holderError,
    holderToast,
    answerHolder,
    dismissHolderToast,
    byId,
  }
})
