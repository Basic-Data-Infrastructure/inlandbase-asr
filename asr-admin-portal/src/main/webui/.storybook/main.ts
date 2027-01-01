import type { StorybookConfig } from '@storybook/vue3-vite'

// One Storybook for the design system: this one holds the Shared group (tokens, portal-shared components) and the
// admin portal's own components, and shows the participant portal's and the Keycloak theme's Storybooks inside it
// (composition). Each portal must build its own components, since `@/` resolves to that portal's src first;
// Keycloak is React. On design.preview the three sit side by side under /storybook/ (tools/design-preview/build.sh).
const REFS = {
  dev: { participant: 'http://localhost:6007', keycloak: 'http://localhost:6008' },
  site: { participant: '/storybook/participant', keycloak: '/storybook/keycloak' },
}

// The project's vite.config.ts is merged in, so stories get the portal-shared overlay and Tailwind.
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.ts', '../../../../../bdi-core/portal-shared/stories/**/*.stories.ts'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  framework: '@storybook/vue3-vite',
  core: { disableTelemetry: true },
  // Storybook has no backend: components that read data (notes, a document's preview) read the portal's mock data.
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    define: { ...viteConfig.define, 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify('mock') },
  }),
  refs: (_config, { configType }) => {
    const urls = configType === 'DEVELOPMENT' ? REFS.dev : REFS.site
    return {
      participant: { title: 'Participant portal', url: urls.participant },
      keycloak: { title: 'Keycloak', url: urls.keycloak },
    }
  },
}

export default config
