import type { Meta, StoryObj } from '@storybook/vue3-vite'

import RequestMarkers from '@/components/RequestMarkers.vue'

const meta = { title: 'Shared/List markers' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Quieter than the status: tinted icons with a tooltip on hover and focus. A request can carry several. */
export const Markers: Story = {
  render: () => ({
    components: { RequestMarkers },
    template: `
      <div class="flex flex-col gap-3 pt-10 text-meta text-ink-secondary">
        <div class="flex items-center gap-4"><span class="w-40">Overdue</span><RequestMarkers overdue :overdue-threshold-days="7" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Flagged</span><RequestMarkers :overdue="false" flagged-reason="Signatory differs from the register extract" /></div>
        <div class="flex items-center gap-4"><span class="w-40">New</span><RequestMarkers :overdue="false" is-new /></div>
        <div class="flex items-center gap-4"><span class="w-40">Overdue + flagged</span><RequestMarkers overdue flagged-reason="Applicant does not answer the phone" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Overdue + new</span><RequestMarkers overdue is-new /></div>
        <div class="flex items-center gap-4"><span class="w-40">Status good (chip)</span><RequestMarkers :overdue="false" chip :tone="{ tone: 'good', label: 'Goed' }" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Status to review (chip)</span><RequestMarkers :overdue="false" chip :tone="{ tone: 'toReview', label: 'In beoordeling' }" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Status rejected (chip)</span><RequestMarkers :overdue="false" chip :tone="{ tone: 'rejected', label: 'Afgewezen' }" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Document expired (chip)</span><RequestMarkers :overdue="false" chip expired="Verlopen" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Open reassessment</span><RequestMarkers :overdue="false" open-assessment="Open herbeoordeling" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Termination planned</span><RequestMarkers :overdue="false" termination-planned="Beëindiging gepland op 15 jan 2027" /></div>
        <div class="flex items-center gap-4"><span class="w-40">Terminated</span><RequestMarkers :overdue="false" terminated-on="Beëindigd op 14 dec 2026" /></div>
      </div>`,
  }),
}
