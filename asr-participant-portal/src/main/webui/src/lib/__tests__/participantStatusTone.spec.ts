import { describe, expect, it } from 'vitest'

import { PARTICIPANT_STATUS_TONE } from '@/lib/participantStatusTone'

describe('PARTICIPANT_STATUS_TONE', () => {
  it('presents Active in green with the active lead', () => {
    expect(PARTICIPANT_STATUS_TONE.Active).toEqual({
      chip: 'bg-status-approved-soft text-status-approved',
      dot: 'bg-status-approved',
      leadKey: 'participant.overview.leadActive',
    })
  })

  it('presents Suspended in amber with the suspended lead', () => {
    expect(PARTICIPANT_STATUS_TONE.Suspended).toEqual({
      chip: 'bg-status-review-soft text-status-review',
      dot: 'bg-status-review',
      leadKey: 'participant.overview.leadSuspended',
    })
  })
})
