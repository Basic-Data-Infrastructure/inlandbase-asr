import type { OnboardingStatus } from '../data'

import edgesJson from '../data/generated/onboardingLifecycleEdges.json'

/**
 * The onboarding lifecycle verbs, mirroring the backend's
 * `OnboardingLifecycleAction` enum. Not every verb has a frontend caller
 * today; the union carries all of them so the edge table stays a faithful,
 * single copy of the backend topology rather than a filtered one.
 */
export type OnboardingLifecycleAction =
  | 'activate'
  | 'submit'
  | 'sendBack'
  | 'resubmit'
  | 'approve'
  | 'reject'
  | 'archive'
  | 'expire'
  | 'supersede'
  | 'cancel'

interface LifecycleEdge {
  from: OnboardingStatus
  action: OnboardingLifecycleAction
  to: OnboardingStatus
}

/**
 * COMP-775: the single copy of the onboarding lifecycle's legal
 * `(from, action) -> to` edges in asr-participant-portal, derived from
 * `data/generated/onboardingLifecycleEdges.json` rather than hand-written at
 * each call site. That file is a committed snapshot of the backend's own
 * `OnboardingLifecycle` — `OnboardingLifecycleFrontendSnapshotTest` on
 * asr-service fails the build the moment the two disagree, so a backend edge
 * added, removed or retargeted there fails a build here instead of shipping
 * silently. Four call sites used to hand-transcribe their own copy of
 * "which statuses allow X": `RequestDetailsView.vue`'s `canArchive`,
 * `requestMarkers.ts`'s `isArchivable`, `requestQueue.ts`, and the mock
 * adapter's `archive()` transition guard — this table is now the one they
 * all read.
 */
const EDGES = edgesJson as readonly LifecycleEdge[]

/** The set of statuses `action` has a legal outgoing edge from, in the committed snapshot's order. */
export function statesAllowing(action: OnboardingLifecycleAction): readonly OnboardingStatus[] {
  return EDGES.filter((edge) => edge.action === action).map((edge) => edge.from)
}

/** Whether some legal edge moves `status` on `action`. */
function allows(action: OnboardingLifecycleAction, status: OnboardingStatus | undefined): boolean {
  return status !== undefined && EDGES.some((edge) => edge.action === action && edge.from === status)
}

/**
 * Whether `status` may be archived — derived from the backend's own edge table (COMP-684 widened this from
 * `NeedsReview` alone to every open state), so this can never again drift the way the four hand-written copies did.
 */
export function canArchive(status: OnboardingStatus | undefined): boolean {
  return allows('archive', status)
}
