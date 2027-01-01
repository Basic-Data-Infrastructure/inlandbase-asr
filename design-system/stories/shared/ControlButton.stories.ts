import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { computed } from 'vue'

import ControlButton from '@/components/ControlButton.vue'

/**
 * The one button of the portals: colour says what the action does, size says where it sits. A button or a link looks
 * and behaves the same, hover and disabled included.
 */
const meta = { title: 'Shared/Controls/Control button' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const VARIANTS = ['primary', 'secondary', 'accept', 'reject', 'approve', 'danger', 'destructive']
const SIZES = [
  { id: 'sm', label: 'Small · 32 px' },
  { id: 'md', label: 'Medium · 40 px' },
  { id: 'lg', label: 'Large · 42 px' },
]

export const Variants: StoryObj<{ mode: 'Button' | 'Link' }> = {
  name: 'Sizes and variants',
  args: { mode: 'Button' },
  argTypes: {
    mode: { name: 'Render as', options: ['Button', 'Link'], control: 'inline-radio' },
  },
  render: (args) => ({
    components: { ControlButton },
    setup: () => ({ VARIANTS, SIZES, isLink: computed(() => args.mode === 'Link') }),
    template: `<div class="flex flex-col gap-8">
      <section v-for="size in SIZES" :key="size.id" class="flex flex-col gap-3">
        <h3 class="text-label font-semibold text-ink-secondary">{{ size.label }}</h3>
        <div v-for="disabled in [false, true]" :key="String(disabled)" class="flex flex-wrap items-center gap-3">
          <span class="w-20 text-label text-ink-secondary">{{ disabled ? 'Disabled' : 'Enabled' }}</span>
          <ControlButton v-for="variant in VARIANTS" :key="variant"
            :as="isLink ? 'a' : 'button'" :href="isLink ? '#' : undefined"
            :variant="variant" :size="size.id" :disabled="disabled">{{ variant }}</ControlButton>
        </div>
      </section>
      <div v-if="isLink" class="flex flex-wrap items-center gap-3">
        <ControlButton as="a" href="#new" variant="primary" size="md" icon="plus">New request</ControlButton>
        <ControlButton as="a" href="#document" download="example.pdf" icon="download">Download</ControlButton>
      </div>
    </div>`,
  }),
}

/** With icons, and the chosen answer of an accept/reject pair. */
export const WithIcons: Story = {
  name: 'With icons, and selected',
  render: () => ({
    components: { ControlButton },
    template: `<div class="flex flex-col items-start gap-6">
      <div class="flex flex-wrap items-center gap-3">
        <ControlButton variant="accept" icon="check" :aria-pressed="false">Accept</ControlButton>
        <ControlButton variant="reject" icon="cross" :aria-pressed="false">Reject</ControlButton>
        <ControlButton icon="enlarge">Enlarge</ControlButton>
        <ControlButton icon="upload">Upload document</ControlButton>
        <ControlButton icon="undo">Undo</ControlButton>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <span class="w-20 text-label text-ink-secondary">Selected</span>
        <ControlButton variant="accept" icon="check" selected disabled :aria-pressed="true">Accepted</ControlButton>
        <ControlButton variant="reject" icon="cross" selected disabled :aria-pressed="true">Rejected</ControlButton>
      </div>
    </div>`,
  }),
}

/** Something it started is still running: a spinner in the icon's place. Busy alone still takes the click. */
export const Busy: Story = {
  render: () => ({
    components: { ControlButton },
    template: `<div class="flex flex-wrap items-center gap-3">
      <ControlButton size="md" busy>Opnieuw beoordelen</ControlButton>
      <ControlButton size="md" icon="undo" busy>Hervatten</ControlButton>
      <ControlButton variant="primary" size="md" busy disabled>Bezig…</ControlButton>
    </div>`,
  }),
}
