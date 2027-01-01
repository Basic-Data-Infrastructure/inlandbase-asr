import type { ParticipantStatus } from '../data'

/** How one participant status is presented. */
export interface ParticipantStatusTone {
  /** Background and text classes of the status chip. */
  chip: string
  /** Background class of the status dot. */
  dot: string
  /** The i18n key of the Overview lead sentence for this status. */
  leadKey: string
}

/**
 * The one place a participant status becomes a presentation. Typed over every
 * {@link ParticipantStatus} with no default branch: a new status fails vue-tsc
 * here until it is given a tone, instead of silently reading as green or amber
 * at whichever call site happened to pick a fallback.
 */
export const PARTICIPANT_STATUS_TONE: Record<ParticipantStatus, ParticipantStatusTone> = {
  Active: {
    chip: 'bg-status-approved-soft text-status-approved',
    dot: 'bg-status-approved',
    leadKey: 'participant.overview.leadActive',
  },
  Suspended: {
    chip: 'bg-status-review-soft text-status-review',
    dot: 'bg-status-review',
    leadKey: 'participant.overview.leadSuspended',
  },
}
