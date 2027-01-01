export type ReviewTone = 'good' | 'toReview' | 'waiting' | 'locked' | 'rejected'

/**
 * The i18n key a tone reads in. Waiting for the applicant is a state the request status list already names, so it
 * reads in that word, and the queue, the status guide and the steps never use two words for one state.
 */
export function toneLabelKey(tone: ReviewTone): string {
  return tone === 'waiting' ? 'status.WAITING' : `details.review.tone.${tone}`
}
