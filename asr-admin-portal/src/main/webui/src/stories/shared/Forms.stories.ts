import type { Meta, StoryObj } from '@storybook/vue3-vite'

import RequiredMarker from '@/components/RequiredMarker.vue'
import ValidationSummary from '@/components/ValidationSummary.vue'
import { MISSING_FIELD_MESSAGE_KEY, type FieldProblem } from '@/lib/requiredFieldValidation'

const meta = { title: 'Shared/Forms' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const PROBLEMS: FieldProblem[] = [
  { name: 'legalName', kind: 'missing', labelKey: 'newRequest.fields.legalName', message: { key: MISSING_FIELD_MESSAGE_KEY } },
  { name: 'kvkNumber', kind: 'missing', labelKey: 'newRequest.fields.kvkNumber', message: { key: MISSING_FIELD_MESSAGE_KEY } },
]

export const RequiredField: Story = {
  render: () => ({
    components: { RequiredMarker },
    template: `<RequiredMarker field="legalName" />`,
  }),
}

export const Validation: Story = {
  name: 'Validation summary',
  render: () => ({
    components: { ValidationSummary },
    setup: () => ({ problems: PROBLEMS }),
    template: `<form class="max-w-xl"><ValidationSummary :problems="problems" /></form>`,
  }),
}
