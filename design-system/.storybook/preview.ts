import '../src/assets/main.css'

import { setup, type Preview } from '@storybook/vue3-vite'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { createMemoryHistory, createRouter } from 'vue-router'

import { i18n, SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n'
import { AsrPreset } from '@/theme/asrPreset'

setup((app) => {
  app.use(createPinia())
  app.use(i18n)
  // A router that goes nowhere, so a story's RouterLink renders as a link (a table row's name, a back link).
  // A link to a route by name needs that name here.
  const nowhere = { render: () => null }
  app.use(createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/admin/participants/:participantId/assessments/:assessmentId', name: 'admin-participant-assessment', component: nowhere },
      { path: '/admin/requests/:requestId', name: 'admin-request-details', component: nowhere },
      { path: '/:any(.*)*', component: nowhere },
    ],
  }))
  // shortcut: copies the PrimeVue options from src/main.ts; extract them to one export once they change again.
  app.use(PrimeVue, {
    theme: {
      preset: AsrPreset,
      options: {
        darkModeSelector: false,
        cssLayer: { name: 'primevue', order: 'tailwind-base, primevue, tailwind-utilities' },
      },
    },
  })
})

const preview: Preview = {
  globalTypes: {
    locale: {
      description: 'Language',
      toolbar: { title: 'Language', icon: 'globe', items: [...SUPPORTED_LOCALES], dynamicTitle: true },
    },
  },
  initialGlobals: { locale: 'en-GB' },
  decorators: [
    (story, { globals }) => {
      i18n.global.locale.value = globals.locale as SupportedLocale
      return story()
    },
  ],
  parameters: {
    // Shared first: it is the look both portals have in common.
    options: { storySort: { order: ['Shared', ['Brand', 'Tokens'], 'Admin portal'] } },
    layout: 'padded',
    backgrounds: { options: { canvas: { name: 'Canvas', value: '#f7f8fa' }, white: { name: 'White', value: '#ffffff' } } },
  },
}

export default preview
