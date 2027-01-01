import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import Checkbox from '@/components/Checkbox.vue'
import FieldSelect from '@/components/FieldSelect.vue'
import FormField from '@/components/FormField.vue'
import RadioCards from '@/components/RadioCards.vue'
import ValidationSummary from '@/components/ValidationSummary.vue'
import { FIELD_CONTROL, FIELD_READONLY } from '@/lib/formField'
import { DE_REGISTER_TYPES } from '@/lib/registrationCountries'
import { MOCK_REGISTER_COURTS } from '@/data/mock/registerIdentifier'
import { MISSING_FIELD_MESSAGE_KEY, type FieldProblem } from '@/lib/requiredFieldValidation'

const meta = { title: 'Shared/Forms' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const PROBLEMS: FieldProblem[] = [
  { name: 'legalName', kind: 'missing', labelKey: 'newRequest.fields.legalName', message: { key: MISSING_FIELD_MESSAGE_KEY } },
  { name: 'kvkNumber', kind: 'missing', labelKey: 'newRequest.fields.kvkNumber', message: { key: MISSING_FIELD_MESSAGE_KEY } },
]

/**
 * A text field in every state. Required fields carry no mark; only optional ones
 * say "(optional)". An error turns the field red and puts its message under it.
 */
export const TextFields: Story = {
  name: 'Text fields',
  render: () => ({
    components: { FormField },
    setup: () => ({ control: FIELD_CONTROL, readonly: FIELD_READONLY }),
    template: `
      <div class="grid max-w-3xl grid-cols-2 gap-4">
        <FormField label="Registered name">
          <input :class="control" />
        </FormField>
        <FormField label="Registered name">
          <input :class="control" value="Rotterdam Trade B.V." />
        </FormField>
        <FormField label="Website" optional>
          <input :class="control" placeholder="www.example.nl" />
        </FormField>
        <FormField label="Contact email" tag="div">
          <div :class="readonly">j.vandenberg@rotterdamtrade.nl</div>
        </FormField>
        <FormField label="Full name" error="Full name is required.">
          <input :class="control" aria-invalid="true" />
        </FormField>
        <FormField label="Postcode" error="Postcode must be 4 digits followed by 2 letters.">
          <input :class="control" aria-invalid="true" value="3072" />
        </FormField>
        <FormField label="Contact email" hint="We send the login link to this address.">
          <input :class="control" type="email" />
        </FormField>
        <FormField label="Contact email" error="Enter a valid email address." hint="We send the login link to this address.">
          <input :class="control" type="email" aria-invalid="true" value="j.vandenberg@" />
        </FormField>
        <FormField label="KvK number" tag="div" hint="Checked with the KvK" hint-tone="positive">
          <div :class="readonly" data-tone="positive">11223344</div>
        </FormField>
        <FormField label="KvK number" tag="div" error="The KvK does not know this number. Cancel the application and apply again with the right number.">
          <div :class="readonly" aria-invalid="true">11223344</div>
        </FormField>
        <FormField label="Registered legal name" hint="Not checked yet" hint-tone="warning">
          <input :class="control" data-tone="warning" />
        </FormField>
        <FormField label="Street">
          <input :class="control" readonly value="Wilhelminakade" />
        </FormField>
      </div>`,
  }),
}

/**
 * The one dropdown for a form field, in every state. A long list (the 116 German register courts) gets a search
 * box; a short one (the six register types) does not.
 */
export const Dropdowns: Story = {
  name: 'Dropdowns',
  render: () => ({
    components: { FieldSelect, FormField },
    setup: () => ({
      courts: MOCK_REGISTER_COURTS,
      types: DE_REGISTER_TYPES,
      court: ref<string>(),
      courtFilled: ref('Köln'),
      type: ref<string>(),
      typeFilled: ref('HRB'),
      typeInvalid: ref<string>(),
    }),
    template: `
      <div class="grid max-w-3xl grid-cols-2 gap-4">
        <FormField label="Register court" tag="div">
          <FieldSelect v-model="court" :options="courts" placeholder="Choose a court" />
        </FormField>
        <FormField label="Register court" tag="div">
          <FieldSelect v-model="courtFilled" :options="courts" />
        </FormField>
        <FormField label="Register type" tag="div">
          <FieldSelect v-model="type" :options="types" placeholder="Choose a type" />
        </FormField>
        <FormField label="Register type" tag="div">
          <FieldSelect v-model="typeFilled" :options="types" />
        </FormField>
        <FormField label="Register type" tag="div" error="Choose a register type.">
          <FieldSelect v-model="typeInvalid" :options="types" invalid />
        </FormField>
        <FormField label="Register type" tag="div">
          <FieldSelect v-model="typeFilled" :options="types" disabled />
        </FormField>
      </div>`,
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

export const Checkboxes: Story = {
  render: () => ({
    components: { Checkbox },
    setup: () => ({ on: ref(true), off: ref(false) }),
    template: `
      <div class="flex flex-col gap-3 text-body">
        <label class="flex items-center gap-3"><Checkbox v-model="off" /> Not checked</label>
        <label class="flex items-center gap-3"><Checkbox v-model="on" /> Checked</label>
        <label class="flex items-center gap-3"><Checkbox :model-value="false" indeterminate /> Some selected</label>
        <label class="flex items-center gap-3"><Checkbox :model-value="false" disabled /> Disabled</label>
      </div>`,
  }),
}

const ROLE_OPTIONS = [
  { value: 'PARTICIPANT_ADMIN', label: 'Participant admin', hint: 'Manages the participant’s details, users and roles' },
  { value: 'IT_RESPONSIBLE', label: 'IT responsible', hint: 'Registers and manages the participant’s systems' },
  { value: 'SIGNATORY', label: 'Signatory', hint: 'Signs for the participant' },
]

/** A choice of about three options: radio cards with a line each. Nothing picked, one picked, and the error. */
export const RadioCardChoice: Story = {
  name: 'Radio cards',
  render: () => ({
    components: { RadioCards },
    setup: () => ({ options: ROLE_OPTIONS, none: ref(null), picked: ref('IT_RESPONSIBLE'), missing: ref(null) }),
    template: `
      <div class="grid max-w-5xl grid-cols-3 gap-8">
        <RadioCards v-model="none" legend="Role" :options="options" />
        <RadioCards v-model="picked" legend="Role" :options="options" />
        <RadioCards v-model="missing" legend="Role" :options="options" error="Choose a role" />
      </div>`,
  }),
}

/** Under a heading that already asks the question, the legend is for screen readers only (`hide-legend`). */
export const CardChoicesUnderHeading: Story = {
  name: 'Radio cards under a heading',
  render: () => ({
    components: { RadioCards },
    setup: () => ({ options: ROLE_OPTIONS, picked: ref(null) }),
    template: `
      <div class="max-w-md">
        <h2 class="mb-3 text-panel-title font-semibold text-ink">Which role does this person get?</h2>
        <RadioCards v-model="picked" legend="Which role does this person get?" :options="options" hide-legend />
      </div>`,
  }),
}

export const MultipleCardChoices: Story = {
  name: 'Radio cards with multiple choices',
  render: () => ({
    components: { RadioCards },
    setup: () => ({
      options: ROLE_OPTIONS,
      lockedOptions: ROLE_OPTIONS.map((option) => option.value === 'PARTICIPANT_ADMIN'
        ? { ...option, disabledReason: 'Last active participant admin' }
        : option),
      none: ref<string[]>([]),
      picked: ref(['IT_RESPONSIBLE', 'SIGNATORY']),
      locked: ref(['PARTICIPANT_ADMIN', 'SIGNATORY']),
      missing: ref<string[]>([]),
    }),
    template: `
      <div class="grid max-w-5xl grid-cols-2 gap-8">
        <RadioCards v-model="none" legend="Roles" :options="options" multiple />
        <RadioCards v-model="picked" legend="Roles" :options="options" multiple />
        <RadioCards v-model="locked" legend="Roles" :options="lockedOptions" multiple />
        <RadioCards v-model="missing" legend="Roles" :options="options" :error="missing.length ? null : 'Choose at least one role'" multiple />
      </div>`,
  }),
}
