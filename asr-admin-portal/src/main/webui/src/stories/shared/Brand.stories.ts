import type { Meta, StoryObj } from '@storybook/vue3-vite'

import BrandScale from './BrandScale.vue'

const meta = {
  title: 'Shared/Brand',
  component: BrandScale,
  parameters: {
    docs: { description: { component: 'The brand block of bdi-core/portal-shared/src/theme/tokens.css: the one place a client’s colour is set.' } },
  },
} satisfies Meta<typeof BrandScale>

export default meta
type Story = StoryObj<typeof meta>

export const Scale: Story = {}
