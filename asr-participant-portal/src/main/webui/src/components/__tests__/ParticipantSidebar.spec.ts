import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import ParticipantSidebar from '@basic-data-infrastructure/participant-portal/components/ParticipantSidebar.vue'
import { expectLayoutTiers } from '@/__tests__/responsiveContract'
import { buildNavEntries } from '@basic-data-infrastructure/participant-portal/composables/useNavEntries.ts'
import { i18n } from '@/i18n'
import { expectEntryIcon } from './navIconContract'

/**
 * The participant space's three-item map — Overview / Organisation / Systems —
 * and its active-state rules, in particular "Systems" staying active on both
 * the systems list and System detail.
 */
async function mountSidebarAt(path: string): Promise<{ router: Router; wrapper: ReturnType<typeof mount> }> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/participant', name: 'participant-overview', component: { template: '<div/>' } },
      { path: '/participant/profile/:participantId?', name: 'participant-profile', component: { template: '<div/>' } },
      { path: '/participant/systems/:participantId?', name: 'participant-systems', component: { template: '<div/>' } },
      { path: '/participant/systems/detail/:systemId', name: 'system-detail', component: { template: '<div/>' } },
    ],
  })
  await router.push(path)
  const entries = buildNavEntries({ participantCount: 1, awaitingAnswerCount: 0 }).sidebarEntries
  const wrapper = mount(ParticipantSidebar, { props: { entries }, global: { plugins: [i18n, router] } })
  return { router, wrapper }
}

describe('ParticipantSidebar', () => {
  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('renders exactly the entries it is handed — Overview, Organisation, Systems', async () => {
    const { wrapper } = await mountSidebarAt('/participant')

    expect(wrapper.find('[data-testid="participant-nav-overview"]').text()).toBe('Overview')
    expect(wrapper.find('[data-testid="participant-nav-profile"]').text()).toBe('Organisation')
    expect(wrapper.find('[data-testid="participant-nav-systems"]').text()).toBe('Systems')
    expect(wrapper.findAll('a')).toHaveLength(3)
  })

  it.each([
    ['overview', '/participant'],
    ['profile', '/participant/profile'],
    ['systems', '/participant/systems'],
  ] as const)('renders the decorative %s glyph before its label', async (key, path) => {
    const { wrapper } = await mountSidebarAt(path)

    expectEntryIcon(wrapper.get(`[data-testid="participant-nav-${key}"]`), key, true)
  })

  it('draws the glyph, but no accent, on the two entries that are not current', async () => {
    const { wrapper } = await mountSidebarAt('/participant')

    for (const key of ['profile', 'systems'] as const) {
      expectEntryIcon(wrapper.get(`[data-testid="participant-nav-${key}"]`), key, false)
    }
  })

  it.each([
    ['nl-NL', ['Overzicht', 'Organisatie', 'Systemen']],
    ['de-DE', ['Übersicht', 'Organisation', 'Systeme']],
  ] as const)('carries its own labels in %s', async (locale, labels) => {
    i18n.global.locale.value = locale
    const { wrapper } = await mountSidebarAt('/participant')

    expect(wrapper.findAll('a').map((a) => a.text())).toEqual(labels)
  })

  it('marks Overview active on the overview route only', async () => {
    const { wrapper } = await mountSidebarAt('/participant')

    expect(wrapper.find('[data-testid="participant-nav-overview"]').attributes('aria-current')).toBe('page')
    expect(wrapper.find('[data-testid="participant-nav-profile"]').attributes('aria-current')).toBeUndefined()
    expect(wrapper.find('[data-testid="participant-nav-systems"]').attributes('aria-current')).toBeUndefined()
  })

  it('marks Organisation active on the profile route', async () => {
    const { wrapper } = await mountSidebarAt('/participant/profile/p1')

    expect(wrapper.find('[data-testid="participant-nav-profile"]').attributes('aria-current')).toBe('page')
  })

  it('marks Systems active on the systems list route', async () => {
    const { wrapper } = await mountSidebarAt('/participant/systems/p1')

    expect(wrapper.find('[data-testid="participant-nav-systems"]').attributes('aria-current')).toBe('page')
  })

  // System detail is still "in" the systems section, not the profile or the overview.
  it('marks Systems active on the System detail route too', async () => {
    const { wrapper } = await mountSidebarAt('/participant/systems/detail/sys-1')

    expect(wrapper.find('[data-testid="participant-nav-systems"]').attributes('aria-current')).toBe('page')
    expect(wrapper.find('[data-testid="participant-nav-profile"]').attributes('aria-current')).toBeUndefined()
  })

  it('appears from the wide breakpoint up and is hidden below it', async () => {
    const { wrapper } = await mountSidebarAt('/participant')

    expectLayoutTiers(wrapper.get('[data-testid="participant-sidebar"]').classes(), {
      mobile: ['hidden'],
      wide: ['flex'],
    })
    expect(wrapper.get('[data-testid="participant-sidebar"]').classes()).not.toContain('flex')
  })

  it('renders as a vertical column beside the content, not as a tab strip', async () => {
    const { wrapper } = await mountSidebarAt('/participant')

    const nav = wrapper.get('[data-testid="participant-sidebar"]')
    expect(nav.classes()).toEqual(expect.arrayContaining(['flex-col', 'w-[216px]', 'border-r']))
    expect(wrapper.find('[role="tab"]').exists()).toBe(false)
  })

  it('matches the drop: 18px/12px rail padding and medium weight on the active row', async () => {
    const { wrapper } = await mountSidebarAt('/participant')

    const nav = wrapper.get('[data-testid="participant-sidebar"]')
    expect(nav.classes()).toEqual(expect.arrayContaining(['py-[18px]', 'px-[12px]']))
    const active = wrapper.get('[data-testid="participant-nav-overview"]')
    expect(active.classes()).toContain('font-medium')
    expect(active.classes()).not.toContain('font-semibold')
  })
})
