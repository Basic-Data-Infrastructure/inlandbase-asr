import type { StorybookConfig } from '@storybook/vue3-vite'

// The participant portal's own components. The Shared group (tokens, core-ui components) lives in
// the admin portal's Storybook, which shows this one inside it (its `refs`), so a shared story is never built twice.
// The project's vite.config.ts is merged in, so stories get the portal-shared overlay and Tailwind.
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.ts'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  framework: '@storybook/vue3-vite',
  core: { disableTelemetry: true },
}

export default config
