import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import { useParticipantsStore } from '@/stores/participants'
import { onboardingDataSource } from '@/data'
import type { ParticipantSummary } from '@/data'
import { resetMockOnboardingData, setMockParticipantSummaries } from '@/data/mock'
import { PARTICIPANT_ID, PARTICIPANT_SUMMARIES_MULTI, SECOND_PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import * as wire from '@/data/mock/wire'

describe('participants store — isSuspended', () => {
  afterEach(() => resetMockOnboardingData())

  it('is true only for the participant whose own summary is Suspended', async () => {
    setMockParticipantSummaries(PARTICIPANT_SUMMARIES_MULTI)
    setActivePinia(createPinia())
    const store = useParticipantsStore()
    await store.ensureLoaded()

    expect(store.isSuspended(SECOND_PARTICIPANT_ID)).toBe(true)
    expect(store.isSuspended(PARTICIPANT_ID)).toBe(false)
  })

  it('is false for a missing or unknown id, never falling back to the sole participant', async () => {
    setMockParticipantSummaries([{ ...PARTICIPANT_SUMMARIES_MULTI[1]! }])
    setActivePinia(createPinia())
    const store = useParticipantsStore()
    await store.ensureLoaded()

    expect(store.soleParticipantId).toBe(SECOND_PARTICIPANT_ID)
    expect(store.isSuspended(undefined)).toBe(false)
    expect(store.isSuspended('00000000-0000-4000-8000-0000000000ff')).toBe(false)
  })
})

describe('participants store — the single-participant bypass (D3)', () => {
  afterEach(() => resetMockOnboardingData())

  it('loads the caller\'s participants once', async () => {
    setActivePinia(createPinia())
    const store = useParticipantsStore()

    await store.ensureLoaded()

    expect(store.status).toBe('ready')
    expect(store.summaries).toHaveLength(1)
  })

  it('names the sole participant for a single-holding caller', async () => {
    setActivePinia(createPinia())
    const store = useParticipantsStore()

    await store.ensureLoaded()

    expect(store.soleParticipantId).toBe(PARTICIPANT_ID)
  })

  // The login flow resolves the organization, so there is no client-side
  // multi-org affordance — the store exposes no `isMultiParticipant` for one
  // to be built on, and a longer list still names no sole holding.
  it('names no sole participant, and no multi-participant flag, for a caller holding more than one', async () => {
    setMockParticipantSummaries(PARTICIPANT_SUMMARIES_MULTI)
    setActivePinia(createPinia())
    const store = useParticipantsStore()

    await store.ensureLoaded()

    expect(store.soleParticipantId).toBeUndefined()
    expect(store).not.toHaveProperty('isMultiParticipant')
  })

  it('loads only once — a second ensureLoaded is a no-op', async () => {
    setActivePinia(createPinia())
    const store = useParticipantsStore()

    await store.ensureLoaded()
    setMockParticipantSummaries(PARTICIPANT_SUMMARIES_MULTI)
    await store.ensureLoaded()

    expect(store.summaries).toHaveLength(1)
  })

  // ParticipantShell's onMounted and guardParticipant both call ensureLoaded on
  // the same navigation. If the second caller returned early on a status check
  // instead of awaiting the load in flight, the guard would read an empty
  // summaries list and route a real holder as a zero-holder.
  it('makes a concurrent caller await the load in flight, not return early', async () => {
    setMockParticipantSummaries(PARTICIPANT_SUMMARIES_MULTI)
    setActivePinia(createPinia())
    const store = useParticipantsStore()

    await Promise.all([store.ensureLoaded(), store.ensureLoaded()])

    expect(store.status).toBe('ready')
    expect(store.summaries).toHaveLength(PARTICIPANT_SUMMARIES_MULTI.length)
  })

  it('retries after a failed load rather than staying broken for the SPA\'s lifetime', async () => {
    setActivePinia(createPinia())
    const store = useParticipantsStore()
    const listMyParticipants = vi
      .spyOn(onboardingDataSource, 'listMyParticipants')
      .mockRejectedValueOnce(new Error('network down'))

    await store.ensureLoaded()
    expect(store.status).toBe('error')

    await store.ensureLoaded()

    expect(store.status).toBe('ready')
    expect(store.summaries).toHaveLength(1)
    listMyParticipants.mockRestore()
  })

  // The caller's single participation, as the row itself: the chip and the
  // Overview read this instead of each re-deriving "exactly one summary".
  describe('soleSummary', () => {
    const summary = (participantId: string): ParticipantSummary => (wire.participantSummary({ createdAt: '2026-01-04T09:00:00Z', participantId, legalName: `Org ${participantId}`, status: 'Active' as const }))

    it.each<[string, ParticipantSummary[], ParticipantSummary | undefined]>([
      ['no summaries', [], undefined],
      ['one summary', [summary('p-1')], summary('p-1')],
      ['two summaries', [summary('p-1'), summary('p-2')], undefined],
    ])('is the row for %s', (_name, summaries, expected) => {
      setActivePinia(createPinia())
      const store = useParticipantsStore()
      store.summaries = summaries

      expect(store.soleSummary).toEqual(expected)
    })

    it('names the same participant as soleParticipantId', () => {
      setActivePinia(createPinia())
      const store = useParticipantsStore()
      store.summaries = [summary('p-1')]

      expect(store.soleSummary?.participantId).toBe(store.soleParticipantId)
      store.summaries = [summary('p-1'), summary('p-2')]
      expect(store.soleSummary).toBeUndefined()
      expect(store.soleParticipantId).toBeUndefined()
    })
  })
})
