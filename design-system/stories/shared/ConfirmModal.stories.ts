import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { computed, ref, watch } from 'vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import FormField from '@/components/FormField.vue'

type ConfirmationArgs = InstanceType<typeof ConfirmModal>['$props'] & {
  noteMode?: 'Required' | 'Optional'
  previewState?: 'Default' | 'Saving' | 'Retry after failure' | 'Reason missing'
}

const meta = {
  title: 'Shared/Modals/Confirmation',
  component: ConfirmModal,
  args: {
    visible: true, action: 'approve', title: 'Approve request?',
    description: 'The request for Bauer Transport GmbH will be approved.',
    confirmLabel: 'Approve', cancelLabel: 'Cancel',
    noteLabel: 'Note', notePlaceholder: 'Explain your decision', noteRequired: true,
  },
  render: (args) => ({
    components: { ConfirmModal },
    setup: () => {
      const note = ref(args.modelValue ?? '')
      watch(() => args.previewState, (state) => {
        if (state && state !== 'Default' && !note.value.trim()) note.value = 'Checked the signed mandate.'
      }, { immediate: true })
      const modalArgs = computed(() => {
        const { noteMode, previewState, ...baseProps } = args
        const props = noteMode === 'Optional' ? {
          ...baseProps,
          action: 'sendBack' as const,
          title: 'Send request back?',
          description: 'The applicant can update their request.',
          confirmLabel: 'Send back',
          noteRequired: false,
        } : baseProps
        if (previewState === 'Saving') return { ...props, confirmLabel: 'Saving…', disabled: true }
        if (previewState === 'Retry after failure') {
          return { ...props, confirmLabel: 'Try again', error: 'Could not save your decision. Try again.' }
        }
        return props
      })
      return { modalArgs, open: ref(true), note, confirmed: ref(false) }
    },
    template: `<button class="rounded-control border border-line-strong px-4 py-2" @click="open = true; confirmed = false">Open confirmation</button>
      <p v-if="confirmed" role="status">Confirmed in this preview</p>
      <ConfirmModal v-bind="modalArgs" v-model="note" :visible="open && modalArgs.visible"
        :disabled="modalArgs.disabled || (modalArgs.noteRequired && !note.trim())"
        @cancel="open = false" @confirm="open = false; confirmed = true" />`,
  }),
} satisfies Meta<ConfirmationArgs>
export default meta
type Story = StoryObj<ConfirmationArgs>

export const Delete: Story = {
  name: 'No fields · Delete',
  args: {
    action: 'delete', title: 'Delete request?',
    description: 'This permanently deletes the request. This cannot be undone.',
    confirmLabel: 'Delete', noteLabel: undefined, noteRequired: false,
  },
}

export const Approve: Story = {
  name: 'One field',
  args: { noteMode: 'Required', previewState: 'Default' },
  argTypes: {
    noteMode: { name: 'Note', options: ['Required', 'Optional'], control: 'select' },
    previewState: {
      name: 'State',
      options: ['Default', 'Saving', 'Retry after failure'],
      control: 'select',
    },
  },
}

export const Terminate: Story = {
  name: 'Extra fields · Terminate',
  args: {
    action: 'terminate', title: 'Terminate Bauer Transport GmbH?',
    description:
      'Termination is final. Its users lose access immediately and its systems are switched off. ' +
      'Its users, contacts and people with an open invitation get an email with the reason and the date.',
    confirmLabel: 'Terminate participation', noteLabel: 'Reason', notePlaceholder: 'Why is this participant being terminated?',
  },
  render: (args) => ({
    components: { ConfirmModal, FormField },
    setup: () => ({ args, open: ref(true), reason: ref(''), typed: ref('') }),
    template: `<button @click="open = true">Open termination</button>
      <ConfirmModal v-bind="args" v-model="reason" :visible="open" :disabled="!reason.trim() || typed.trim() !== 'Bauer Transport GmbH'" @cancel="open = false" @confirm="open = false">
        <template #after-note>
          <FormField label="Type Bauer Transport GmbH to confirm" class="mb-6">
            <input v-model="typed" type="text" class="h-(--control-h) rounded-control border border-line-strong px-3 text-body" />
          </FormField>
        </template>
      </ConfirmModal>`,
  }),
}

/** The cancel of a scheduled termination names the status the participant keeps: Active here, or Suspended. */
export const CancelTermination: Story = {
  name: 'Cancel termination',
  args: {
    action: 'sendBack',
    title: 'Cancel the termination of Bauer Transport GmbH?',
    description: 'Bauer Transport GmbH stays active.',
    confirmLabel: 'Cancel termination',
    cancelLabel: 'Keep termination',
    noteLabel: undefined,
    noteRequired: false,
  },
}

export const Reminder: Story = {
  args: {
    action: 'remind',
    title: 'Send reminder?',
    description: 'Bauer Transport GmbH will receive an email reminder about this request.',
    confirmLabel: 'Send reminder',
    noteLabel: undefined,
    noteRequired: false,
    focusCancel: true,
  },
}

/**
 * A required reason with a length limit, as the participant portal's Deactivate asks it: the count runs under the
 * field, and Deactivate stays pressable; pressed without a reason, it says so under the field.
 */
export const LimitedReason: Story = {
  name: 'One field, limited · Deactivate user',
  args: {
    action: 'suspend',
    title: 'Deactivate',
    description:
      'Joost de Wit loses access to North Sea Logistics B.V. straight away and gets an email about it. ' +
      'Only participant admins see the reason; the email does not include it.',
    confirmLabel: 'Deactivate',
    noteLabel: 'Reason',
    notePlaceholder: 'For example: left the company',
    noteMaxLength: 200,
    previewState: 'Default',
  },
  argTypes: {
    previewState: { name: 'State', options: ['Default', 'Reason missing'], control: 'select' },
  },
  render: (args) => ({
    components: { ConfirmModal },
    setup: () => {
      const reason = ref('')
      const pressed = ref(args.previewState === 'Reason missing')
      watch(() => args.previewState, (state) => (pressed.value = state === 'Reason missing'))
      const error = computed(() => (pressed.value && !reason.value.trim() ? 'Enter a reason' : null))
      // The preview's own controls are no props of the modal.
      const modalArgs = computed(() => ({ ...args, noteMode: undefined, previewState: undefined }))
      const open = ref(true)
      function confirm() {
        if (reason.value.trim()) open.value = false
        else pressed.value = true
      }
      return { modalArgs, open, reason, error, confirm }
    },
    template: `<button @click="open = true">Open deactivation</button>
      <ConfirmModal v-bind="modalArgs" v-model="reason" :visible="open" :note-error="error" @cancel="open = false" @confirm="confirm" />`,
  }),
}
