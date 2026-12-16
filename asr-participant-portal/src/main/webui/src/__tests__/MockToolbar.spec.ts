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

/** Framed: at a device width, the portal in an iframe. Docked: on desktop, the portal in the same window. */
function mountToolbar({ framed = true } = {}) {
  // As a plain Component: test-utils cannot infer a generic component's type parameter from its props.
  wrapper = mount(MockToolbar as Component, {
    props: { scenarios: participantScenarios, portal: 'participant', otherPortalUrl: ADMIN_URL, framed },
    attachTo: document.body,
  })
  return wrapper
}

/** What the portal in the frame posts after each navigation and each click. */
async function portalReports(routeName: string, path: string, snapshot: ParticipantSnapshot) {
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: window.location.origin,
      data: { source: 'asr-mock-toolbar', type: 'location', path, routeName, snapshot },
    }),
  )
  await flushPromises()
}

const frameSrc = (toolbar: VueWrapper) =>
  new URL(toolbar.get<HTMLIFrameElement>('[data-testid="mock-portal-frame"]').element.src).pathname

let assign: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  sessionStorage.clear()
  // jsdom cannot navigate; the docked toolbar's picks and a switch between docked and framed are page loads.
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

  it('mirrors the portal path in its own address, so a reload opens the same screen', async () => {
    mountToolbar()

    await portalReports('participant-systems', '/participant/systems/f01', suspended)

    expect(window.location.pathname).toBe('/participant/systems/f01')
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

  it('opens a picked phase on its first page and stores the scenario for the frame to seed', async () => {
    const toolbar = mountToolbar()

    await toolbar.get('[data-testid="mock-phase-applicant"]').trigger('click')

    expect(readScenario()).toEqual({ phase: 'applicant', page: 'requests', state: 'default' })
    expect(frameSrc(toolbar)).toBe('/my-requests')
  })

  it('works below the hosted mock build\'s base path, for both the frame and its own address', async () => {
    vi.stubEnv('BASE_URL', '/mock/participant/')
    const toolbar = mountToolbar()

    await toolbar.get('[data-testid="mock-phase-applicant"]').trigger('click')
    expect(frameSrc(toolbar)).toBe('/mock/participant/my-requests')

    await portalReports('participant-systems', '/participant/systems/f01', suspended)
    expect(window.location.pathname).toBe('/mock/participant/participant/systems/f01')
  })

  it('keeps the phase and page when a state is picked', async () => {
    const toolbar = mountToolbar()
    await portalReports('my-requests', '/my-requests', { ...suspended, participantStatus: 'none', systemCount: 0 })

    await toolbar.get('[data-testid="mock-state"]').setValue('empty')

    expect(readScenario()).toEqual({ phase: 'applicant', page: 'requests', state: 'empty' })
  })

  it('frames the portal at the device width, and reloads docked for desktop', async () => {
    const toolbar = mountToolbar()

    await toolbar.get('[data-testid="mock-view-mobile"]').trigger('click')
    expect(toolbar.get<HTMLIFrameElement>('[data-testid="mock-portal-frame"]').element.style.width).toBe('390px')
    expect(assign).not.toHaveBeenCalled()

    await toolbar.get('[data-testid="mock-view-desktop"]').trigger('click')
    expect(assign).toHaveBeenCalledOnce()
  })

  it('links to the other portal with the current view', async () => {
    const toolbar = mountToolbar()

    await toolbar.get('[data-testid="mock-view-tablet"]').trigger('click')

    expect(toolbar.get('a').attributes('href')).toBe(`${ADMIN_URL}?mockView=tablet`)
  })

  // No frame on desktop, so a browser's annotate mode, which cannot reach into an iframe, can point at the portal.
  it('docks on desktop: no frame, and a picked phase loads the page', async () => {
    const toolbar = mountToolbar({ framed: false })

    await toolbar.get('[data-testid="mock-phase-applicant"]').trigger('click')

    expect(toolbar.find('[data-testid="mock-portal-frame"]').exists()).toBe(false)
    expect(readScenario()).toEqual({ phase: 'applicant', page: 'requests', state: 'default' })
    expect(assign).toHaveBeenCalledWith('/my-requests')
  })

  it('leaves the address to the portal\'s router when docked', async () => {
    mountToolbar({ framed: false })
    window.history.replaceState(null, '', '/')

    await portalReports('participant-systems', '/participant/systems/f01', suspended)

    expect(window.location.pathname).toBe('/')
  })

  it('hides and shows the docked toolbar on ctrl + .', async () => {
    const toolbar = mountToolbar({ framed: false })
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
    const toolbar = mountToolbar({ framed: false })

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
