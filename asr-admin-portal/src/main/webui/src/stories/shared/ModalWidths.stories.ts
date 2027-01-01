import type { Meta, StoryObj } from '@storybook/vue3-vite'

// Every modal in both portals takes one of these two widths, set in tokens.css. A modal that needs another width
// is a sign it should be a page or a side panel, not a third token.
const widths = [
  { name: 'modal', css: '--container-modal', className: 'max-w-modal', use: 'Every modal: confirmations, forms, support actions, details.' },
  { name: 'modal-document', css: '--container-modal-document', className: 'max-w-modal-document', use: 'A modal that shows a document, wide enough to read a page.' },
]

const meta = { title: 'Shared/Modals/Widths' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const Widths: Story = {
  parameters: { controls: { disable: true } },
  render: () => ({
    // Read from the stylesheet, so the label can never drift from the token.
    setup: () => ({ widths, valueOf: (css: string) => { const rem = getComputedStyle(document.documentElement).getPropertyValue(css).trim(); return `${parseFloat(rem) * 16}px (${rem})` } }),
    template: `<div class="flex flex-col gap-10 p-4">
      <section v-for="width in widths" :key="width.name" :class="['w-full rounded-modal border border-line bg-white p-8 shadow-modal', width.className]">
        <h2 class="mb-2 text-modal-title font-bold tracking-tight">{{ width.name }} · {{ valueOf(width.css) }}</h2>
        <p class="mb-4 text-body text-ink-secondary">{{ width.use }}</p>
        <code class="text-meta text-ink-muted">class="{{ width.className }}"</code>
      </section>
    </div>`,
  }),
}
