import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { h } from 'vue'

import { routes } from '@/router'
import { i18n } from '@/i18n'

/** The error routes as this portal declares them: the shared card renders whatever the route hands it. */
async function mountErrorRoute(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  await router.isReady()
  return mount({ render: () => h(RouterView) }, { global: { plugins: [router, i18n] } })
}

// The card is shared by both portals; the admin portal keeps naming itself on it. The expected
// name is read from the admin title key, since that title's wording is the nav's to change.
describe('the error card names this portal', () => {
  it.each([
    ['a navigation that failed', '/error'],
    ['a path that matches no route', '/no-such-page'],
  ])('on %s', async (_, path) => {
    i18n.global.locale.value = 'en-GB'

    const card = (await mountErrorRoute(path)).find('[data-testid="app-error-card"]')

    expect(card.exists()).toBe(true)
    expect(card.text()).toContain(i18n.global.t('adminNav.title'))
  })
})
