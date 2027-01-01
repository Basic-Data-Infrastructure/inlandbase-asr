import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'

import { participantScenarios, type ParticipantSnapshot } from '@/mockScenarios'
import { navigation, readScenario } from '@/mockToolbar/bridge'
import MockToolbar from '@/mockToolbar/MockToolbar.vue'

const ADMIN_URL = 'http://localhost:5174/'

const suspended: ParticipantSnapshot = {
  requestCount: 1,
  participantStatus: 'Suspended',
  systemCount: 2,
  archivedSystemCount: 0,
  wizardStep: 1,
  submitsFail: false,
  viewer: 'admin',
  userCount: 0,
  inviteOpen: false,
  openUser: undefined,
}

let wrapper: VueWrapper | undefined

function mountToolbar() {
  // As a plain Component: test-utils cannot infer a generic component's type parameter from its props.
  wrapper = mount(MockToolbar as Component, {
    props: { scenarios: participantScenarios, portal: 'participant', otherPortalUrl: ADMIN_URL },
    attachTo: document.body,
  })
  return wrapper
}

/** What the portal posts after each navigation and each click. */
async function portalReports(routeName: string, path: string, snapshot: ParticipantSnapshot) {
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: window.location.origin,
      data: { source: 'asr-mock-toolbar', type: 'location', path, routeName, snapshot },
    }),
  )
  await flushPromises()
}

let assign: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  sessionStorage.clear()
  // jsdom cannot navigate; the toolbar's picks are page loads.
  assign = vi.spyOn(navigation, 'assign').mockImplementation(() => {})
})
afterEach(() => {
  wrapper?.unmount()
  vi.unstubAllEnvs()
  assign.mockRestore()
})

describe('MockToolbar', () => {
  it('shows the phase, page and state the portal reports, not the last ones picked', async () => {
    const toolbar = mountToolbar()

    await portalReports('participant-systems', '/participant/systems/f01', suspended)

    expect(toolbar.get('[data-testid="mock-phase-participant-suspended"]').attributes('aria-pressed')).toBe('true')
    expect(toolbar.get<HTMLSelectElement>('[data-testid="mock-page"]').element.value).toBe('my-systems')
    expect(toolbar.get<HTMLSelectElement>('[data-testid="mock-state"]').element.value).toBe('has-systems')
  })

  it('says so when the portal is on a screen it does not list', async () => {
    const toolbar = mountToolbar()

    // Every screen is listed; the post-login hop is the one route that is not, for a moment.
    await portalReports('home', '/home', suspended)

    expect(toolbar.get<HTMLSelectElement>('[data-testid="mock-page"]').element.selectedOptions[0]?.text).toBe(
      'Other screen',
    )
    expect(toolbar.get<HTMLSelectElement>('[data-testid="mock-state"]').element.disabled).toBe(true)
  })

  it('opens a picked phase on its first page and stores the scenario for the next load to seed', async () => {
    const toolbar = mountToolbar()

    await toolbar.get('[data-testid="mock-phase-applicant"]').trigger('click')

    expect(readScenario()).toEqual({ phase: 'applicant', page: 'requests', state: 'default' })
    expect(assign).toHaveBeenCalledWith('/my-requests')
  })

  it('works below the hosted mock build\'s base path', async () => {
    vi.stubEnv('BASE_URL', '/mock/participant/')
    const toolbar = mountToolbar()

    await toolbar.get('[data-testid="mock-phase-applicant"]').trigger('click')

    expect(assign).toHaveBeenCalledWith('/mock/participant/my-requests')
  })

  it('keeps the phase and page when a state is picked', async () => {
    const toolbar = mountToolbar()
    await portalReports('my-requests', '/my-requests', { ...suspended, participantStatus: 'none', systemCount: 0 })

    await toolbar.get('[data-testid="mock-state"]').setValue('empty')

    expect(readScenario()).toEqual({ phase: 'applicant', page: 'requests', state: 'empty' })
  })

  it('links to the other portal', () => {
    const toolbar = mountToolbar()

    expect(toolbar.get('a').attributes('href')).toBe(ADMIN_URL)
  })

  it('leaves the address to the portal\'s router', async () => {
    mountToolbar()
    window.history.replaceState(null, '', '/')

    await portalReports('participant-systems', '/participant/systems/f01', suspended)

    expect(window.location.pathname).toBe('/')
  })

  it('hides and shows the docked toolbar on ctrl + .', async () => {
    const toolbar = mountToolbar()
    const docked = () => document.documentElement.classList.contains('mock-toolbar-docked')
    expect(docked()).toBe(true)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', ctrlKey: true }))
    await flushPromises()
    expect(toolbar.get('[data-testid="mock-toolbar"]').isVisible()).toBe(false)
    expect(docked()).toBe(false)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '.', metaKey: true }))
    await flushPromises()
    expect(toolbar.get('[data-testid="mock-toolbar"]').isVisible()).toBe(true)
    expect(docked()).toBe(true)
  })

  it('ignores messages from another origin', async () => {
    const toolbar = mountToolbar()

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://elsewhere.example',
        data: { source: 'asr-mock-toolbar', type: 'toggle-toolbar' },
      }),
    )
    await flushPromises()

    expect(toolbar.get('[data-testid="mock-toolbar"]').isVisible()).toBe(true)
  })
})
