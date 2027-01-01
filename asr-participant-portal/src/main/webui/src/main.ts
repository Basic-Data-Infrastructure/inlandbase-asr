import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'

import App from './App.vue'
import { followLocaleInDocument, i18n } from '@/i18n'
import { router } from './router'
import { AsrPreset } from '@/theme/asrPreset'
import { dataSourceKind } from '@/data'
import { installWizardDraftHygiene } from '@/auth/wizardDraftHygiene'

const app = createApp(App)

// A render or lifecycle error otherwise unmounts the tree and leaves a blank
// document with no trace of why. Vue swallows it by default; at minimum it has
// to reach the console a support request can quote.
app.config.errorHandler = (error, _instance, info) => {
  console.error('Unhandled application error', info, error)
}

app.use(createPinia())
installWizardDraftHygiene()
app.use(i18n)
followLocaleInDocument('documentTitle.participant')
app.use(router)
// Single fixed scheme exactly as designed (light content + dark sidebar zone),
// no mode toggle — darkModeSelector:false pins the preset's light tokens.
//
// cssLayer places PrimeVue's styled-mode CSS in its own `primevue` layer,
// ordered between Tailwind's base and its utilities (see assets/main.css).
// Without this, PrimeVue emits unlayered rules that beat every Tailwind
// utility class regardless of specificity — e.g. `.p-dialog`'s
// `max-height: 90%` capped Dialog's full-height slide-over panel
// (COMP-511 review finding).
app.use(PrimeVue, {
  theme: {
    preset: AsrPreset,
    options: {
      darkModeSelector: false,
      cssLayer: {
        name: 'primevue',
        order: 'tailwind-base, primevue, tailwind-utilities',
      },
    },
  },
})

// The mock toolbar exists on the dev server in mock mode, and in the hosted mock build (`vite build --mode mock`,
// tools/design-preview) only. Its imports sit in a branch the production build drops whole, so neither the toolbar
// nor its scenarios reach the product bundle.
if ((import.meta.env.DEV || import.meta.env.MODE === 'mock') && dataSourceKind(import.meta.env) === 'mock') {
  void Promise.all([import('@/mockToolbar'), import('./mockScenarios'), import('@/data/mock')]).then(
    ([{ startMockToolbar }, { participantScenarios }, { setMockAuditCaller }]) => {
      // The participant reads the system audit trail as a requestor: the API names no actor there.
      setMockAuditCaller('requestor')
      startMockToolbar({
        app,
        router,
        scenarios: participantScenarios,
        portal: 'participant',
        otherPortalUrl: import.meta.env.VITE_MOCK_ADMIN_URL ?? 'http://localhost:5174/',
      })
    },
  )
} else {
  app.mount('#app')
}
