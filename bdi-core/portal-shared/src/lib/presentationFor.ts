import type { OnboardingRequest, OnboardingStatus } from '../data'

/**
 * COMP-777: the one status-to-visual/copy vocabulary. Before this module, five places each kept their own copy —
 * `StatusTone`/`STATUS_META.tone` in `requestQueue.ts`, `ACTIVITY_PHRASE`/`APPLICANT_STATUS_PRESENTATION`/
 * `MedallionTone` in `statusPresentation.ts` (now retired), and an inline `BANNER` literal plus a boolean-gated
 * "archived" banner block in `RequestDetailsView.vue` — two of them (`StatusTone` and `MedallionTone`) even named
 * overlapping colour families under different words. `PresentationTone` below is that single reconciled type: every
 * `MedallionTone` member had a `StatusTone` sibling that already rendered with the same CSS classes (`review`≈
 * `warning`, `sentback`≈`info`, `approved`≈`positive`, `rejected`≈`danger`, `accent`≈`active`) — this keeps
 * `StatusTone`'s six names, since it already covers what `MedallionTone`'s five expressed.
 *
 * The admin queue/details tone and the applicant-facing tone stay two SEPARATE fields per status below
 * (`queueTone`/`applicantTone`), not one shared value: they were never the same colour for every status even before
 * this collapse (e.g. `Cancelled` reads `neutral` in the admin queue chip but `info` on the applicant's own
 * status page), and forcing a single value per status would be a real, unintended colour change dressed up as a
 * refactor. "One tone vocabulary, not two" means one shared TYPE both audiences draw from, not one shared VALUE.
 */
export type PresentationTone = 'neutral' | 'active' | 'warning' | 'info' | 'positive' | 'danger'

export type PresentationAudience = 'adminQueue' | 'adminDetails' | 'applicant'

/** The details tab's status-decision banner: a title and body over a tinted panel, no border. */
export interface BannerContent {
  readonly text: string
  readonly soft: string
  readonly titleKey: string
  readonly textKey: string
}

interface StatusPresentation {
  readonly queueTone: PresentationTone
  readonly applicantTone: PresentationTone
  /** Unconsumed today (superseded by `activityPresentation.ts`'s event-kind-keyed `ACTIVITY_KIND`), carried over
   *  from the old `ACTIVITY_PHRASE` map verbatim rather than dropped silently. */
  readonly activityPhraseKey: string
  /** `undefined` only for `NeedsReview`: the admin-portal design drop has no banner entry for it, and the review
   *  panel itself says what is pending. Every other status carries one — the open statuses `Created` and
   *  `InProgress` explain why review cannot start yet, and every closed status, including `Archived` and
   *  `Cancelled`, says what was decided. */
  readonly banner: BannerContent | undefined
  readonly applicant: { readonly headlineKey: string; readonly bodyKey: string }
  /** Copy for the `Cancelled` request the account holder refused ("not recognised"), chosen over `banner` and
   *  `applicant` by the request's `cancellationReason`. Present only on the `Cancelled` row. */
  readonly holderDeclined?: {
    readonly banner: BannerContent
    readonly applicant: { readonly headlineKey: string; readonly bodyKey: string }
  }
}

/** Why a cancelled request was cancelled, as the request carries it; absent for the applicant's own withdrawal. */
export type CancellationReason = OnboardingRequest['cancellationReason']

/**
 * The single exhaustive table, one row per `OnboardingStatus`. `Record<OnboardingStatus, ...>` makes it exhaustive by
 * construction (COMP-579's trick, already used by `STATUS_META`/`STATUS_OPENNESS`): a status added to or removed
 * from the backend's `Status` union fails this file's typecheck until this table is updated.
 *
 * Every status except `NeedsReview` carries a `banner`: the admin-portal design drop defines one for the open statuses
 * (Created, InProgress) and the closed ones alike. `Archived` and `Cancelled` are closed-with-explanation too, so an
 * admin who opens either row always sees what happened. The drop has no `Archived` entry; that banner keeps the
 * sentence it always carried, recorded in `design/DESIGN-FEEDBACK.md`.
 */
const PRESENTATION: Record<OnboardingStatus, StatusPresentation> = {
  Created: {
    queueTone: 'active',
    applicantTone: 'active',
    activityPhraseKey: 'activity.created',
    banner: {
      text: 'text-ink',
      soft: 'bg-status-sentback-soft',
      titleKey: 'details.banner.created.title',
      textKey: 'details.banner.created.text',
    },
    applicant: {
      headlineKey: 'applicant.appStatus.Created.headline',
      bodyKey: 'applicant.appStatus.Created.body',
    },
  },
  InProgress: {
    queueTone: 'active',
    applicantTone: 'active',
    activityPhraseKey: 'activity.inProgress',
    banner: {
      text: 'text-accent',
      soft: 'bg-accent-soft',
      titleKey: 'details.banner.inProgress.title',
      textKey: 'details.banner.inProgress.text',
    },
    applicant: {
      headlineKey: 'applicant.appStatus.InProgress.headline',
      bodyKey: 'applicant.appStatus.InProgress.body',
    },
  },
  SentBack: {
    queueTone: 'info',
    applicantTone: 'info',
    activityPhraseKey: 'activity.sentBack',
    banner: {
      text: 'text-ink',
      soft: 'bg-status-sentback-soft',
      titleKey: 'details.banner.sentBack.title',
      textKey: 'details.banner.sentBack.text',
    },
    applicant: {
      headlineKey: 'applicant.appStatus.SentBack.headline',
      bodyKey: 'applicant.appStatus.SentBack.body',
    },
  },
  NeedsReview: {
    queueTone: 'warning',
    applicantTone: 'warning',
    activityPhraseKey: 'activity.needsReview',
    banner: undefined,
    applicant: {
      headlineKey: 'applicant.appStatus.NeedsReview.headline',
      bodyKey: 'applicant.appStatus.NeedsReview.body',
    },
  },
  Approved: {
    queueTone: 'positive',
    applicantTone: 'positive',
    activityPhraseKey: 'activity.approved',
    banner: {
      text: 'text-status-approved',
      soft: 'bg-status-approved-soft',
      titleKey: 'details.banner.approved.title',
      textKey: 'details.banner.approved.text',
    },
    applicant: {
      headlineKey: 'applicant.appStatus.Approved.headline',
      bodyKey: 'applicant.appStatus.Approved.body',
    },
  },
  Declined: {
    queueTone: 'danger',
    applicantTone: 'danger',
    activityPhraseKey: 'activity.declined',
    banner: {
      text: 'text-status-rejected',
      soft: 'bg-status-rejected-soft',
      titleKey: 'details.banner.declined.title',
      textKey: 'details.banner.declined.text',
    },
    applicant: {
      headlineKey: 'applicant.appStatus.Declined.headline',
      bodyKey: 'applicant.appStatus.Declined.body',
    },
  },
  Cancelled: {
    queueTone: 'neutral',
    // COMP-572: not the `danger` tone Declined carries — the applicant withdrew their own request, which is
    // deliberately worded the same welcoming-back way Archived is, not as a rejection of them.
    applicantTone: 'info',
    activityPhraseKey: 'activity.cancelled',
    banner: {
      text: 'text-ink',
      soft: 'bg-status-sentback-soft',
      titleKey: 'details.banner.cancelled.title',
      textKey: 'details.banner.cancelled.text',
    },
    applicant: {
      headlineKey: 'applicant.appStatus.Cancelled.headline',
      bodyKey: 'applicant.appStatus.Cancelled.body',
    },
    holderDeclined: {
      banner: {
        text: 'text-ink',
        soft: 'bg-status-sentback-soft',
        titleKey: 'details.banner.holderDeclined.title',
        textKey: 'details.banner.holderDeclined.text',
      },
      applicant: {
        headlineKey: 'applicant.appStatus.HolderDeclined.headline',
        bodyKey: 'applicant.appStatus.HolderDeclined.body',
      },
    },
  },
  Archived: {
    queueTone: 'neutral',
    // COMP-572: the admin's soft reject, worded for the applicant as "not this time, and you are welcome back" —
    // deliberately not the `rejected`/`danger` tone Declined carries, which is the copy for an applicant who is
    // not acceptable.
    applicantTone: 'info',
    activityPhraseKey: 'activity.archived',
    banner: {
      text: 'text-ink',
      soft: 'bg-status-sentback-soft',
      titleKey: 'details.banner.archived.title',
      textKey: 'details.archivedBanner',
    },
    applicant: {
      headlineKey: 'applicant.appStatus.Archived.headline',
      bodyKey: 'applicant.appStatus.Archived.body',
    },
  },
}

/** `adminQueue`: the chip/dot tone alone, for `StatusChip` and every other admin-queue-row colouring component. */
export function presentationFor(status: OnboardingStatus, audience: 'adminQueue'): { tone: PresentationTone }

/**
 * `adminDetails`: tone, the (currently unconsumed) activity phrase key, and the details-tab decision banner.
 * `banner` is `undefined` only for `NeedsReview` — see `StatusPresentation.banner`.
 */
export function presentationFor(
  status: OnboardingStatus,
  audience: 'adminDetails',
  cancellationReason?: CancellationReason,
): { tone: PresentationTone; activityPhraseKey: string; banner: BannerContent | undefined }

/**
 * `applicant`: tone plus the reassuring headline/body the member-portal status page reads about their own request.
 * `cancellationReason` only matters for `Cancelled`, where `HolderDeclined` swaps the withdrawal wording for the
 * "not recognised by the account holder" wording.
 */
export function presentationFor(
  status: OnboardingStatus,
  audience: 'applicant',
  cancellationReason?: CancellationReason,
): { tone: PresentationTone; headlineKey: string; bodyKey: string }

export function presentationFor(
  status: OnboardingStatus,
  audience: PresentationAudience,
  cancellationReason?: CancellationReason,
) {
  const row = PRESENTATION[status]
  const variant = status === 'Cancelled' && cancellationReason === 'HolderDeclined' ? row.holderDeclined : undefined
  switch (audience) {
    case 'adminQueue':
      return { tone: row.queueTone }
    case 'adminDetails':
      return { tone: row.queueTone, activityPhraseKey: row.activityPhraseKey, banner: variant?.banner ?? row.banner }
    case 'applicant': {
      const applicant = variant?.applicant ?? row.applicant
      return { tone: row.applicantTone, headlineKey: applicant.headlineKey, bodyKey: applicant.bodyKey }
    }
  }
}
