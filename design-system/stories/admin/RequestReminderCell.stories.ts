import type { Meta, StoryObj } from '@storybook/vue3-vite'
import RequestReminderCell from '@/components/RequestReminderCell.vue'

const meta = { title: 'Admin portal/Request reminder cell', component: RequestReminderCell } satisfies Meta
export default meta

export const ReminderStates: StoryObj = {
  render: () => ({
    components: { RequestReminderCell },
    setup: () => ({
      request: { legalName: 'Rijnhaven Logistics', status: 'InProgress', applicantEmail: 'info@rijnhaven.example' },
      lastReminderAt: new Date().toISOString(),
    }),
    template: `
      <div class="flex flex-col items-start gap-3">
        <RequestReminderCell :request="request" :reminder-days="null" />
        <RequestReminderCell :request="{ ...request, lastReminderAt }" :reminder-days="0" />
        <RequestReminderCell :request="{ ...request, lastReminderAt }" :reminder-days="11" />
        <RequestReminderCell :request="{ ...request, status: 'NeedsReview' }" :reminder-days="null" />
      </div>`,
  }),
}
