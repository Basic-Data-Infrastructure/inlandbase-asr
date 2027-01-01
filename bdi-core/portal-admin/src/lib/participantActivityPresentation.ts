/**
 * The i18n key naming a participant-feed event kind (`GET /v1/participants/{id}/activities`).
 * An unrecognised kind falls back to the neutral "Activity recorded" text rather than a raw constant.
 */
const KIND_KEY: Record<string, string> = {
  suspended: 'suspended',
  reactivated: 'reactivated',
  'system-suspended': 'systemSuspended',
  'system-unsuspended': 'systemUnsuspended',
  // Kinds the participant detail is designed with that the feed does not record yet (a backend ask).
  admitted: 'admitted',
  'terms-signed': 'termsSigned',
  invited: 'invited',
  'request-created': 'requestCreated',
  'system-created': 'systemCreated',
  'system-archived': 'systemArchived',
  'termination-scheduled': 'terminationScheduled',
  terminated: 'terminated',
  'termination-cancelled': 'terminationCancelled',
  'profile-changed': 'profileChanged',
}

export function activityLabelKey(kind: string | undefined): string {
  const key = kind && Object.prototype.hasOwnProperty.call(KIND_KEY, kind) ? KIND_KEY[kind] : undefined
  return `participantDetail.activity.kind.${key ?? 'unknown'}`
}
