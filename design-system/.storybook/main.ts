import type { StorybookConfig } from '@storybook/vue3-vite'

// Every design component of both portals in one Storybook. Nothing in the portals reads this folder (README.md).
const config: StorybookConfig = {
  stories: ['../stories/**/*.stories.ts'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  framework: '@storybook/vue3-vite',
  core: { disableTelemetry: true },
  // Storybook has no backend: components that read data (notes, a document's preview) read the mock data.
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    define: { ...viteConfig.define, 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify('mock') },
  }),
}

export default config
