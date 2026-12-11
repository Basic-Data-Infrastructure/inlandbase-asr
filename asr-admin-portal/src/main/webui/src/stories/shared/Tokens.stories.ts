import type { Meta, StoryObj } from '@storybook/vue3-vite'

import TokenGallery from './TokenGallery.vue'

const meta = {
  title: 'Shared/Tokens',
  component: TokenGallery,
  parameters: { docs: { description: { component: 'Every value comes from @basic-data-infrastructure/core-ui/theme/tokens.css.' } } },
} satisfies Meta<typeof TokenGallery>

export default meta
type Story = StoryObj<typeof meta>

export const Colours: Story = { args: { prefixes: ['--color-'] } }
export const Typography: Story = { args: { prefixes: ['--font-', '--text-', '--leading-', '--tracking-'] } }
export const Shape: Story = { args: { prefixes: ['--radius-', '--shadow-'] } }
export const Layout: Story = { args: { prefixes: ['--breakpoint-', '--control-', '--card-', '--panel-', '--row-', '--screen-', '--sidebar-', '--aside-'] } }
