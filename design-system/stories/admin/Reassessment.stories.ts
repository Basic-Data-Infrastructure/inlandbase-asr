import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ParticipantAssessmentsTable from '@/components/participants/ParticipantAssessmentsTable.vue'
import type { ParticipantAssessment } from '@/data'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ControlButton from '@/components/ControlButton.vue'
import MessageBox from '@/components/MessageBox.vue'
import ReassessmentDecisionBar from '@/views/admin/ReassessmentDecisionBar.vue'
import ReviewNoticeCard from '@/views/admin/ReviewNoticeCard.vue'

/**
 * A participant's reassessment: its history on the participant's page, and its one decision under the last step
 * of the reassessment page. The page itself reads the data seam: see it in the mock, Assessment details.
 */
const meta = { title: 'Admin portal/Reassessment' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const PARTICIPANT_ID = '00000000-0000-4000-8000-000000000f01'
const ADMIN = 'Anneke Boekeloo-van der Smit'

const assessment = (given: Partial<ParticipantAssessment> & Pick<ParticipantAssessment, 'id' | 'kind' | 'state' | 'startedAt'>): ParticipantAssessment => ({
  participantId: PARTICIPANT_ID,
  startedBy: ADMIN,
  reviewId: `review-${given.id}`,
  changes: [],
  progress: { done: 13, total: 13 },
  ...given,
})

const CHANGE = { checkId: 'register.active', field: 'address', before: 'Havenweg 12 B', source: 'KvK', fetchedAt: '2026-09-15T09:10:00Z' }

const IMPROVED = { checkId: 'identifier.lei.verified', field: 'lei', beforeOutcome: 'FAILED' as const, source: 'GLEIF', fetchedAt: '2026-09-15T09:10:00Z' }

const HISTORY: ParticipantAssessment[] = [
  assessment({ id: 'a6', kind: 'Reassessment', state: 'Finished', outcome: 'Terminated', startedAt: '2026-12-22T09:00:00Z', decidedAt: '2026-12-22T10:00:00Z', decidedBy: ADMIN, changes: [CHANGE] }),
  assessment({ id: 'a5', kind: 'Reassessment', state: 'InfoRequested', startedAt: '2026-12-20T09:00:00Z', changes: [CHANGE], infoRequest: { message: 'Is the new address correct?', sentAt: '2026-12-20T10:00:00Z', sentBy: ADMIN, answer: { text: 'Yes.', at: '2026-12-21T10:00:00Z', by: 'Arda Yilmaz' } } }),
  assessment({ id: 'a4', kind: 'Reassessment', state: 'InfoRequested', startedAt: '2026-12-19T09:00:00Z', changes: [CHANGE], infoRequest: { message: 'Is the new address correct?', sentAt: '2026-12-19T10:00:00Z', sentBy: ADMIN, answer: null } }),
  assessment({ id: 'a3', kind: 'Reassessment', state: 'Interrupted', startedAt: '2026-12-18T09:00:00Z', changes: [CHANGE, CHANGE], progress: { done: 5, total: 13 } }),
  assessment({ id: 'a2b', kind: 'Reassessment', state: 'Finished', outcome: 'NoAction', startedAt: '2026-12-02T09:00:00Z', decidedAt: '2026-12-02T10:00:00Z', decidedBy: ADMIN, changes: [CHANGE, IMPROVED], incompleteSources: ['GLEIF'] }),
  assessment({ id: 'a2', kind: 'Reassessment', state: 'Finished', outcome: 'Suspended', startedAt: '2026-11-14T09:00:00Z', decidedAt: '2026-11-14T10:00:00Z', decidedBy: ADMIN, changes: [CHANGE] }),
  assessment({ id: 'a1', kind: 'Reassessment', state: 'Finished', outcome: 'NoAction', startedAt: '2026-09-15T09:10:00Z', decidedAt: '2026-09-15T10:30:00Z', decidedBy: ADMIN }),
  assessment({ id: 'a0', kind: 'Admission', state: 'Finished', outcome: 'Admitted', startedAt: '2026-03-12T14:00:00Z', decidedAt: '2026-03-12T14:00:00Z', decidedBy: ADMIN }),
]

/** The Assessments card's table: newest first, the admission last; one not decided says where it stands (a question asked, or answered), one decided on incomplete checks says so. */
export const History: Story = {
  name: 'Assessments table',
  render: () => ({
    components: { ParticipantAssessmentsTable },
    setup: () => ({ HISTORY }),
    template: `<div class="max-w-4xl"><ParticipantAssessmentsTable :assessments="HISTORY" /></div>`,
  }),
}

const OPEN = assessment({ id: 'a3', kind: 'Reassessment', state: 'Open', startedAt: '2026-12-18T09:00:00Z' })

const AWAITING = assessment({
  id: 'a3',
  kind: 'Reassessment',
  state: 'InfoRequested',
  startedAt: '2026-12-18T09:00:00Z',
  infoRequest: { message: 'Is the new address correct?', sentAt: '2026-12-19T09:00:00Z', sentBy: ADMIN, answer: null },
})

/**
 * The reassessment's one decision: an Active participant (Suspend, No action needed), a Suspended one (No action needed, Reactivate),
 * and one whose answer is awaited (asking again is off).
 */
export const Decision: Story = {
  name: 'Decision bar',
  render: () => ({
    components: { ReassessmentDecisionBar },
    setup: () => ({ OPEN, AWAITING }),
    template: `
      <div class="flex max-w-xl flex-col gap-4">
        <ReassessmentDecisionBar :assessment="OPEN" participant-name="North Sea Logistics B.V." participant-status="Active" />
        <ReassessmentDecisionBar :assessment="OPEN" participant-name="North Sea Logistics B.V." participant-status="Suspended" />
        <ReassessmentDecisionBar :assessment="AWAITING" participant-name="North Sea Logistics B.V." participant-status="Active" />
      </div>`,
  }),
}

/** The card above the steps: the participant check of a request, and where a reassessment stands. */
export const Notice: Story = {
  name: 'Notice card above the steps',
  render: () => ({
    components: { ReviewNoticeCard, ControlButton },
    template: `
      <div class="flex max-w-3xl flex-col gap-4 bg-white p-5">
        <ReviewNoticeCard tone="busy" title="Running checks">KvK, GLEIF and VIES are queried again.</ReviewNoticeCard>
        <ReviewNoticeCard tone="good" title="No changes" />
        <ReviewNoticeCard tone="good" title="1 change">See LEI.</ReviewNoticeCard>
        <ReviewNoticeCard tone="toReview" title="1 change">See address.</ReviewNoticeCard>
        <ReviewNoticeCard tone="toReview" title="1 change">Expired: register extract.</ReviewNoticeCard>
        <ReviewNoticeCard tone="toReview" title="No action needed">Decided with incomplete checks: no answer from GLEIF.</ReviewNoticeCard>
        <ReviewNoticeCard tone="toReview" title="Checks interrupted">Not every source was queried.<template #action><ControlButton size="md" icon="undo">Resume</ControlButton></template></ReviewNoticeCard>
        <ReviewNoticeCard tone="rejected" title="1 change">Fails: registration status.</ReviewNoticeCard>
        <ReviewNoticeCard tone="rejected" title="Does not pass">See EUID.</ReviewNoticeCard>
        <ReviewNoticeCard tone="toReview" title="Not every source answered">GLEIF did not answer.</ReviewNoticeCard>
        <ReviewNoticeCard tone="good" title="Participant check" pill="Not a participant">Checked in the register.</ReviewNoticeCard>
      </div>`,
  }),
}

/** What the admin sent, white on the admin's coloured card and blue where the participant reads it; the participant's answer is white. */
export const Messages: Story = {
  name: 'Messages with the participant',
  render: () => ({
    components: { MessageBox },
    template: `
      <div class="flex max-w-lg flex-col gap-2.5">
        <MessageBox tone="sent" white label="Anneke Boekeloo-van der Smit, 20 Dec 2026">
          <p class="px-4 pt-2 pb-3 text-body-sm">Is the new address correct?</p>
        </MessageBox>
        <MessageBox tone="sent" label="Message from the register administrator" meta="20 Dec 2026">
          <p class="px-4 pt-2 pb-3 text-body-sm">Is the new address correct?</p>
        </MessageBox>
        <MessageBox tone="received" label="Arda Yilmaz, 22 Dec 2026">
          <p class="px-4 pt-2 pb-3 text-body-sm">Yes, we moved on 1 December.</p>
        </MessageBox>
      </div>`,
  }),
}

/** A modal whose text goes to a participant: its field is the white message box, headed in blue by who gets it. */
export const MessageModal: Story = {
  name: 'Modal that writes to a participant',
  render: () => ({
    components: { ConfirmModal },
    template: `
      <ConfirmModal visible action="remind" title="Request information from participant"
        description="North Sea Logistics B.V. sees this text on their home page and gets an email."
        note-label="What do you need?" note-required note-recipient="To: North Sea Logistics B.V."
        cancel-label="Cancel" confirm-label="Send" />`,
  }),
}
