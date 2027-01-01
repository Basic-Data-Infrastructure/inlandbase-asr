import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createWebHistory, type Router } from 'vue-router'

import SystemDetailView from '@basic-data-infrastructure/participant-portal/views/participant/SystemDetailView.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import StatusChip from '@/components/StatusChip.vue'

import { expectLayoutTiers, expectWideSet, STOCK_PREFIX } from '@/__tests__/responsiveContract'
import { declaredThemeValue, hoverUtilityCss } from '@/__tests__/tailwindCss'
import { i18n } from '@/i18n'
import { ApiError, onboardingDataSource, type SystemDetails } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { systemAuditPayload } from '@/lib/systemAuditPresentation'
import { useAuthStore } from '@/stores/auth'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import { useParticipantsStore } from '@/stores/participants'
import * as wire from '@/data/mock/wire'

const SYSTEM_ID = '00000000-0000-4000-8000-000000000c11'

/**
 * Lets one `hoverUtilityCss` call reject, so the cleanup path of `hoverPaint`
 * can be observed. A leak there is invisible in this file — it only shows up
 * as a later spec computing a style against a stray injected rule.
 */
const hoverCss = vi.hoisted(() => ({ failing: false }))

vi.mock('@/__tests__/tailwindCss', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/__tests__/tailwindCss')>()
  return {
    ...actual,
    hoverUtilityCss: (candidates: string[]) =>
      hoverCss.failing
        ? Promise.reject(new Error('the stylesheet failed to compile'))
        : actual.hoverUtilityCss(candidates),
  }
})

/** The system the drop-era tests open: `over` replaces any field, e.g. `{ suspended: true }`. */
const detail = (over: Partial<SystemDetails> = {}) =>
  wire.systemDetails({
    id: SYSTEM_ID,
    participantId: 'any',
    name: 'Drop System',
    keycloakClientId: 'drop-id',
    clientId: 'drop-id',
    clientSecret: 'drop-secret',
    createdAt: '2025-01-01T12:00:00Z',
    ...over,
  })

/** Serves {@link detail} as the system under test. */
const stub = (over: Partial<SystemDetails> = {}) =>
  vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(detail(over))

async function mountView(systemId: string, router: Router) {
  const wrapper = mount(SystemDetailView, {
    props: { systemId },
    global: {
      plugins: [i18n, router],
    },
  })
  await flushPromises()
  return wrapper
}

describe('SystemDetailView', () => {
  let router: Router

  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    i18n.global.locale.value = 'en-GB'
    router = createRouter({
      history: createWebHistory(),
      routes: [
        { path: '/my-requests', name: 'my-requests', component: { template: '<div>My Requests</div>' } },
        {
          path: '/participant/systems',
          name: 'participant-systems',
          component: { template: '<div>My Systems</div>' },
        },
        { path: '/participant/systems/:systemId', name: 'system-detail', component: SystemDetailView },
      ],
    })
  })

  afterEach(() => vi.restoreAllMocks())

  it('renders system details and credentials', async () => {
    const wrapper = await mountView(SYSTEM_ID, router)

    expect(wrapper.text()).toContain('TMS link')
    expect(wrapper.text()).toContain('system-00000000-0000-4000-8000-000000000c11')
    // The client secret is masked by default (COMP-982) — see the dedicated
    // "client secret masking" describe block below for that assertion.
    // Present in the DOM but collapsed by default (COMP-981) — see the
    // dedicated "collapsible cURL example" describe block below for the
    // visibility assertion itself.
    expect(wrapper.text()).toContain('curl -X POST')
  })

  describe('copy feedback', () => {
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    it.each([
      ['client-id-copy', 'Copied client ID successfully'],
      ['client-secret-copy', 'Copied secret successfully'],
    ])('confirms %s only after the clipboard write succeeds', async (testId, message) => {
      let finish!: () => void
      const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
      vi.stubGlobal('navigator', { clipboard: { writeText } })
      const wrapper = await mountView(SYSTEM_ID, router)
      const notice = wrapper.get('[data-testid="copy-notification"]')
      await wrapper.get(`[data-testid="${testId}"]`).trigger('click')
      expect(notice.text()).toBe('')
      finish()
      await flushPromises()
      expect(notice.text()).toContain(message)
      expect(notice.text()).not.toContain('mock-secret-1234567890')
      await notice.get('button').trigger('click')
      expect(notice.text()).toBe('')
      wrapper.unmount()
    })

    it('reports a refused clipboard write without claiming success', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.get('[data-testid="client-secret-copy"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="copy-notification"]').text()).toContain('Could not copy. Please try again.')
      wrapper.unmount()
    })

    it('dismisses the confirmation after 4.5 seconds', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
      const wrapper = await mountView(SYSTEM_ID, router)
      vi.useFakeTimers()
      await wrapper.get('[data-testid="client-secret-copy"]').trigger('click')
      await vi.advanceTimersByTimeAsync(4500)
      expect(wrapper.get('[data-testid="copy-notification"]').text()).toBe('')
      wrapper.unmount()
    })
  })

  /**
   * COMP-982: the client secret used to render in plaintext unconditionally.
   * Masked-by-default with a reveal/hide toggle matches every other secret
   * display in this codebase
   * and stops it leaking over a shoulder or a screen share by default.
   */
  describe('client secret masking (COMP-982)', () => {
    it('masks the client secret by default, and a reveal toggle shows it', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.text()).not.toContain('mock-secret-1234567890')
      expect(wrapper.find('[data-testid="client-secret-value"]').text()).not.toBe('mock-secret-1234567890')

      await wrapper.find('[data-testid="client-secret-toggle"]').trigger('click')

      expect(wrapper.find('[data-testid="client-secret-value"]').text()).toBe('mock-secret-1234567890')
    })

    it('hides the secret again on a second toggle press', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      const toggle = wrapper.find('[data-testid="client-secret-toggle"]')
      await toggle.trigger('click')
      expect(wrapper.find('[data-testid="client-secret-value"]').text()).toBe('mock-secret-1234567890')

      await toggle.trigger('click')
      expect(wrapper.find('[data-testid="client-secret-value"]').text()).not.toBe('mock-secret-1234567890')
    })

    it('copies the real secret regardless of masked/revealed display state', async () => {
      const writeText = vi.fn()
      vi.stubGlobal('navigator', { clipboard: { writeText } })

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.find('[data-testid="client-secret-copy"]').trigger('click')

      expect(writeText).toHaveBeenCalledWith('mock-secret-1234567890')
    })
  })

  /**
   * The placeholder host/realm in the cURL example is replaced with the real
   * token endpoint /api/me carries, and a copyable Token endpoint row sits
   * beside client id/secret so the endpoint is visible without expanding the
   * cURL example at all.
   */
  describe('token endpoint', () => {
    const TOKEN_ENDPOINT = 'https://id.example.test/realms/asr-participant/protocol/openid-connect/token'

    it('renders the real token endpoint in the cURL example when the identity carries one', async () => {
      useAuthStore().user = { name: 'Anneke', roles: [], tokenEndpoint: TOKEN_ENDPOINT }

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.find('[data-testid="curl-example-toggle"]').trigger('click')

      const content = wrapper.get('[data-testid="curl-example-content"]')
      expect(content.text()).toContain(TOKEN_ENDPOINT)
      expect(content.text()).not.toContain('<AUTH_SERVER_URL>')
      expect(content.text()).not.toContain('<REALM>')
    })

    it('shows a copyable Token endpoint row beside client id/secret, visible without expanding the cURL example', async () => {
      useAuthStore().user = { name: 'Anneke', roles: [], tokenEndpoint: TOKEN_ENDPOINT }

      const wrapper = await mountView(SYSTEM_ID, router)

      const value = wrapper.find('[data-testid="token-endpoint-value"]')
      expect(value.exists()).toBe(true)
      expect(value.text()).toBe(TOKEN_ENDPOINT)
      expect(wrapper.find('[data-testid="curl-example-content"]').isVisible()).toBe(false)
    })

    it('copies the token endpoint', async () => {
      const writeText = vi.fn()
      vi.stubGlobal('navigator', { clipboard: { writeText } })
      useAuthStore().user = { name: 'Anneke', roles: [], tokenEndpoint: TOKEN_ENDPOINT }

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.find('[data-testid="token-endpoint-copy"]').trigger('click')

      expect(writeText).toHaveBeenCalledWith(TOKEN_ENDPOINT)
    })

    it('falls back to placeholder text, never a half-built URL, when no token endpoint is known', async () => {
      // guardParticipant awaits ensureLoaded() before this view mounts, so a null user
      // never reaches it. The reachable fallback is a loaded user carrying no endpoint,
      // which is what /api/me returns when quarkus.oidc.auth-server-url is unset.
      useAuthStore().user = { name: 'Anneke', roles: [], tokenEndpoint: null }

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.find('[data-testid="curl-example-toggle"]').trigger('click')

      const value = wrapper.find('[data-testid="token-endpoint-value"]')
      expect(value.text()).toContain('<AUTH_SERVER_URL>')
      expect(wrapper.get('[data-testid="curl-example-content"]').text()).toContain('<AUTH_SERVER_URL>')
      // Guards against a blank auth-server-url producing a broken concatenation
      // such as https:///protocol/openid-connect/token — three slashes, no host.
      expect(wrapper.text()).not.toMatch(/https:\/\/\//)
    })

    it('never renders the secret in the Token endpoint row, and the cURL example still masks per secretShown', async () => {
      useAuthStore().user = { name: 'Anneke', roles: [], tokenEndpoint: TOKEN_ENDPOINT }

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.find('[data-testid="curl-example-toggle"]').trigger('click')

      expect(wrapper.find('[data-testid="token-endpoint-value"]').text()).not.toContain(
        'mock-secret-1234567890',
      )
      expect(wrapper.get('[data-testid="curl-example-content"]').text()).not.toContain(
        'mock-secret-1234567890',
      )

      await wrapper.find('[data-testid="client-secret-toggle"]').trigger('click')

      const revealed = wrapper.get('[data-testid="curl-example-content"]').text()
      expect(revealed).toContain('mock-secret-1234567890')
      expect(revealed).toContain(TOKEN_ENDPOINT)
      expect(wrapper.find('[data-testid="token-endpoint-value"]').text()).not.toContain(
        'mock-secret-1234567890',
      )
    })
  })

  it('allows updating the system name', async () => {
    const updateSpy = vi.spyOn(onboardingDataSource, 'updateMySystem').mockResolvedValue(wire.system({
      status: 'ACTIVE',
      relationshipType: 'OWN',
      validFrom: '2026-07-30T09:00:00Z',
      id: SYSTEM_ID,
      participantId: 'any',
      name: 'New Name',
      keycloakClientId: 'any',
    }))

    const wrapper = await mountView(SYSTEM_ID, router)
    await wrapper.findAll('button').find(b => b.text() === 'Edit')?.trigger('click')

    const input = wrapper.find('input[type="text"]')
    await input.setValue('New Name')
    await wrapper.findAll('button').find(b => b.text() === 'Save')?.trigger('click')
    await flushPromises()

    expect(updateSpy).toHaveBeenCalledWith(SYSTEM_ID, 'New Name', undefined)
    expect(wrapper.text()).toContain('New Name')
  })

  // Every exit from the editor except a successful save leaves the typed text behind; reopening must not show it.
  describe('reopening the editor', () => {
    const nameInput = (wrapper: Awaited<ReturnType<typeof mountView>>) =>
      wrapper.find<HTMLInputElement>('#system-edit-name')
    const press = (wrapper: Awaited<ReturnType<typeof mountView>>, label: string) =>
      wrapper.findAll('button').find((b) => b.text() === label)!.trigger('click')

    it('shows the persisted name again after a Cancel', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)
      await press(wrapper, 'Edit')
      const persisted = nameInput(wrapper).element.value
      await nameInput(wrapper).setValue('asdf')
      await press(wrapper, 'Cancel')

      await press(wrapper, 'Edit')

      expect(nameInput(wrapper).element.value).toBe(persisted)
    })

    it('shows the persisted name again after saving a blank name, which is a no-op', async () => {
      const updateSpy = vi.spyOn(onboardingDataSource, 'updateMySystem')
      const wrapper = await mountView(SYSTEM_ID, router)
      await press(wrapper, 'Edit')
      const persisted = nameInput(wrapper).element.value
      await nameInput(wrapper).setValue('')
      await press(wrapper, 'Save')
      await flushPromises()

      await press(wrapper, 'Edit')

      expect(updateSpy).not.toHaveBeenCalled()
      expect(nameInput(wrapper).element.value).toBe(persisted)
    })

    // The note shares the editor and its Save, so a stale note would be persisted by an immediate Save.
    it('shows the persisted note again after a Cancel, so an immediate Save changes nothing', async () => {
      const updateSpy = vi.spyOn(onboardingDataSource, 'updateMySystem')
      const noteInput = (wrapper: Awaited<ReturnType<typeof mountView>>) =>
        wrapper.find<HTMLTextAreaElement>('[data-testid="system-note-input"]')
      const wrapper = await mountView(SYSTEM_ID, router)
      await press(wrapper, 'Edit')
      const persisted = noteInput(wrapper).element.value
      await noteInput(wrapper).setValue('junk')
      await press(wrapper, 'Cancel')

      await press(wrapper, 'Edit')
      expect(noteInput(wrapper).element.value).toBe(persisted)
      await press(wrapper, 'Save')
      await flushPromises()

      expect(updateSpy).not.toHaveBeenCalled()
    })
  })

  // COMP-986: the Edit action also carries the optional note field through to updateMySystem.
  it('allows updating the system note alongside the name', async () => {
    const updateSpy = vi.spyOn(onboardingDataSource, 'updateMySystem').mockResolvedValue(wire.system({
      status: 'ACTIVE',
      relationshipType: 'OWN',
      validFrom: '2026-07-30T09:00:00Z',
      id: SYSTEM_ID,
      participantId: 'any',
      name: 'TMS link',
      keycloakClientId: 'any',
      note: 'Updated reference',
    }))

    const wrapper = await mountView(SYSTEM_ID, router)
    await wrapper.findAll('button').find((b) => b.text() === 'Edit')?.trigger('click')

    await wrapper.find('[data-testid="system-note-input"]').setValue('Updated reference')
    await wrapper.findAll('button').find((b) => b.text() === 'Save')?.trigger('click')
    await flushPromises()

    expect(updateSpy).toHaveBeenCalledWith(SYSTEM_ID, 'TMS link', 'Updated reference')
    expect(wrapper.find('[data-testid="system-note-value"]').text()).toBe('Updated reference')
  })

  it('allows archiving the system through the reason+checkbox modal', async () => {
    const archiveSpy = vi.spyOn(onboardingDataSource, 'archiveMySystem').mockResolvedValue()
    const pushSpy = vi.spyOn(router, 'push')

    const wrapper = await mountView(SYSTEM_ID, router)
    await wrapper.findAll('button').find((b) => b.text() === 'Archive system')?.trigger('click')

    await wrapper.find('[data-testid="archive-system-reason-input"]').setValue('No longer needed')
    await wrapper.find('[data-testid="archive-system-confirm-checkbox"]').setValue(true)
    await wrapper.find('[data-testid="archive-system-confirm"]').trigger('click')
    await flushPromises()

    expect(archiveSpy).toHaveBeenCalledWith(SYSTEM_ID, 'No longer needed')
    // COMP-983: 'my-requests' is the applicant space; a participant who just
    // archived their own system belongs back on their own systems list.
    expect(pushSpy).toHaveBeenCalledWith({ name: 'participant-systems' })
  })

  /**
   * COMP-981 (2026-08-31 design drop): the Suspend/Archive confirmations and
   * their failure paths move off native `confirm()`/`alert()` onto proper
   * modal components and an inline Alert banner.
   */
  describe('Suspend/Archive modals and Action-failed banner (COMP-981)', () => {
    it('Suspend opens a modal whose confirm button is enabled', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')

      const modal = wrapper.find('[data-testid="suspend-system-modal"]')
      expect(modal.exists()).toBe(true)
      const confirmButton = wrapper.find('[data-testid="suspend-system-confirm"]')
      expect((confirmButton.element as HTMLButtonElement).disabled).toBe(false)
    })

    it('a successful suspend with a reason calls suspendMySystem with the reason and closes the modal', async () => {
      const suspendSpy = vi.spyOn(onboardingDataSource, 'suspendMySystem').mockResolvedValue()

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')
      await wrapper.find('[data-testid="suspend-system-reason-input"]').setValue('Under investigation')
      await wrapper.find('[data-testid="suspend-system-confirm"]').trigger('click')
      await flushPromises()

      expect(suspendSpy).toHaveBeenCalledWith(SYSTEM_ID, 'Under investigation')
      expect(wrapper.find('[data-testid="suspend-system-modal"]').exists()).toBe(false)
    })

    it('confirming Suspend and Archive passes each the trimmed reason', async () => {
      const suspendSpy = vi.spyOn(onboardingDataSource, 'suspendMySystem').mockResolvedValue()
      const archiveSpy = vi.spyOn(onboardingDataSource, 'archiveMySystem').mockResolvedValue()

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')
      await wrapper.find('[data-testid="suspend-system-reason-input"]').setValue('  Under investigation \n')
      await wrapper.find('[data-testid="suspend-system-confirm"]').trigger('click')
      await flushPromises()
      await wrapper.findAll('button').find((b) => b.text() === 'Archive system')?.trigger('click')
      await wrapper.find('[data-testid="archive-system-reason-input"]').setValue('\tNo longer needed  ')
      await wrapper.find('[data-testid="archive-system-confirm-checkbox"]').setValue(true)
      await wrapper.find('[data-testid="archive-system-confirm"]').trigger('click')
      await flushPromises()

      expect(suspendSpy).toHaveBeenCalledWith(SYSTEM_ID, 'Under investigation')
      expect(archiveSpy).toHaveBeenCalledWith(SYSTEM_ID, 'No longer needed')
    })

    it('shows the confirmed suspend reason in the activity list', async () => {
      // resetMockOnboardingData leaves the fixture system's suspended flag alone; restore it for later tests.
      onTestFinished(() => onboardingDataSource.unsuspendMySystem(SYSTEM_ID, 'Test cleanup'))
      const wrapper = await mountView(SYSTEM_ID, router)
      expect(wrapper.get('[data-testid="system-audit"]').text()).not.toContain('Under investigation')

      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')
      await wrapper.find('[data-testid="suspend-system-reason-input"]').setValue('  Under investigation ')
      await wrapper.find('[data-testid="suspend-system-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="system-audit"]').text()).toContain('Under investigation')
    })

    describe('a suspension the association imposed', () => {
      function stubSuspendedByAssociation() {
        vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(wire.systemDetails({
          createdAt: '2026-07-30T09:00:00Z',
          id: SYSTEM_ID,
          participantId: 'any',
          name: 'Association Suspended System',
          keycloakClientId: 'suspended-id',
          suspended: true,
          suspendedByAssociation: true,
        }))
      }

      it.each([
        ['en-GB', 'Only the association can lift this suspension.'],
        ['nl-NL', 'Alleen de associatie kan deze schorsing opheffen.'],
        ['de-DE', 'Nur die Assoziation kann diese Sperrung aufheben.'],
      ] as const)('disables Unsuspend with a tooltip naming who can lift it (%s)', async (locale, tooltip) => {
        stubSuspendedByAssociation()
        i18n.global.locale.value = locale
        const wrapper = await mountView(SYSTEM_ID, router)

        const button = wrapper.get('[data-testid="suspend-system-action-button"]')
        expect(button.attributes('disabled')).toBeDefined()
        expect(button.attributes('title')).toBe(tooltip)
      })

      it('leaves Unsuspend enabled, with no tooltip, for a suspension the member may lift', async () => {
        vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(wire.systemDetails({
          createdAt: '2026-07-30T09:00:00Z',
          id: SYSTEM_ID,
          participantId: 'any',
          name: 'Own Suspension',
          keycloakClientId: 'suspended-id',
          suspended: true,
          suspendedByAssociation: false,
        }))
        const wrapper = await mountView(SYSTEM_ID, router)

        const button = wrapper.get('[data-testid="suspend-system-action-button"]')
        expect(button.attributes('disabled')).toBeUndefined()
        expect(button.attributes('title')).toBeUndefined()
      })
    })

    describe('unsuspend asks for a reason too', () => {
      function stubSuspended() {
        vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(wire.systemDetails({
          createdAt: '2026-07-30T09:00:00Z',
          id: SYSTEM_ID,
          participantId: 'any',
          name: 'Suspended System',
          keycloakClientId: 'suspended-id',
          suspended: true,
        }))
      }

      it('Unsuspend opens the reason modal, and confirming passes the trimmed reason', async () => {
        stubSuspended()
        const unsuspendSpy = vi.spyOn(onboardingDataSource, 'unsuspendMySystem').mockResolvedValue()
        const wrapper = await mountView(SYSTEM_ID, router)

        await wrapper.findAll('button').find((b) => b.text() === 'Unsuspend system')?.trigger('click')
        expect(unsuspendSpy).not.toHaveBeenCalled()
        expect(wrapper.get('[data-testid="suspend-system-modal"]').text()).toContain('Unsuspend Suspended System?')
        expect(wrapper.get('label[for="suspend-system-reason"]').text()).toBe('Reason for unsuspension')
        await wrapper.find('[data-testid="suspend-system-reason-input"]').setValue('  Secret rotated \n')
        await wrapper.find('[data-testid="suspend-system-confirm"]').trigger('click')
        await flushPromises()

        expect(unsuspendSpy).toHaveBeenCalledWith(SYSTEM_ID, 'Secret rotated')
        expect(wrapper.find('[data-testid="suspend-system-modal"]').exists()).toBe(false)
      })

      it('labels the confirm button "Unsuspend system"', async () => {
        stubSuspended()
        const wrapper = await mountView(SYSTEM_ID, router)

        await wrapper.findAll('button').find((b) => b.text() === 'Unsuspend system')?.trigger('click')

        expect(wrapper.get('[data-testid="suspend-system-confirm"]').text()).toBe('Unsuspend system')
      })

      it('a blank unsuspend reason shows the inline error and unsuspends nothing', async () => {
        stubSuspended()
        const unsuspendSpy = vi.spyOn(onboardingDataSource, 'unsuspendMySystem').mockResolvedValue()
        const wrapper = await mountView(SYSTEM_ID, router)

        await wrapper.findAll('button').find((b) => b.text() === 'Unsuspend system')?.trigger('click')
        await wrapper.find('[data-testid="suspend-system-confirm"]').trigger('click')
        await flushPromises()

        expect(wrapper.get('[data-testid="suspend-system-reason-error"]').text()).toBe(
          'Enter a reason for lifting the suspension.',
        )
        expect(unsuspendSpy).not.toHaveBeenCalled()
      })
    })

    it('Archive opens a modal; the confirm button stays enabled and an unticked box shows an inline error instead of archiving', async () => {
      const archiveSpy = vi.spyOn(onboardingDataSource, 'archiveMySystem').mockResolvedValue()
      const wrapper = await mountView(SYSTEM_ID, router)

      await wrapper.findAll('button').find((b) => b.text() === 'Archive system')?.trigger('click')
      await wrapper.find('[data-testid="archive-system-reason-input"]').setValue('No longer needed')

      const confirmButton = wrapper.get('[data-testid="archive-system-confirm"]')
      expect((confirmButton.element as HTMLButtonElement).disabled).toBe(false)
      expect(confirmButton.text()).toBe('Archive system')

      await confirmButton.trigger('click')
      await flushPromises()

      const error = wrapper.get('[data-testid="archive-system-ack-error"]')
      const checkbox = wrapper.get('[data-testid="archive-system-confirm-checkbox"]')
      expect(checkbox.attributes('aria-invalid')).toBe('true')
      expect(checkbox.attributes('aria-describedby')).toContain(error.attributes('id'))
      expect(archiveSpy).not.toHaveBeenCalled()

      await checkbox.setValue(true)
      expect(wrapper.find('[data-testid="archive-system-ack-error"]').exists()).toBe(false)
    })

    it('a blank archive reason shows an inline error on the reason field and archives nothing', async () => {
      const archiveSpy = vi.spyOn(onboardingDataSource, 'archiveMySystem').mockResolvedValue()
      const wrapper = await mountView(SYSTEM_ID, router)

      await wrapper.findAll('button').find((b) => b.text() === 'Archive system')?.trigger('click')
      await wrapper.find('[data-testid="archive-system-confirm-checkbox"]').setValue(true)
      await wrapper.get('[data-testid="archive-system-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="archive-system-reason-error"]').exists()).toBe(true)
      expect(wrapper.get('[data-testid="archive-system-reason-input"]').attributes('aria-invalid')).toBe('true')
      expect(archiveSpy).not.toHaveBeenCalled()
    })

    it('a failed suspend renders the Action-failed Alert banner, preserves the failure text, and calls no window.alert', async () => {
      vi.spyOn(onboardingDataSource, 'suspendMySystem').mockRejectedValue(new Error('boom'))
      const alertSpy = vi.spyOn(window, 'alert')

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')
      await wrapper.find('[data-testid="suspend-system-reason-input"]').setValue('Under investigation')
      await wrapper.find('[data-testid="suspend-system-confirm"]').trigger('click')
      await flushPromises()

      const banner = wrapper.find('[data-testid="system-detail-action-failed"]')
      expect(banner.exists()).toBe(true)
      expect(banner.text()).toContain('Failed to suspend system')
      expect(alertSpy).not.toHaveBeenCalled()
    })

    it('a failed archive renders the Action-failed Alert banner and calls no window.alert', async () => {
      vi.spyOn(onboardingDataSource, 'archiveMySystem').mockRejectedValue(new Error('boom'))
      const alertSpy = vi.spyOn(window, 'alert')

      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.findAll('button').find((b) => b.text() === 'Archive system')?.trigger('click')
      await wrapper.find('[data-testid="archive-system-reason-input"]').setValue('No longer needed')
      await wrapper.find('[data-testid="archive-system-confirm-checkbox"]').setValue(true)
      await wrapper.find('[data-testid="archive-system-confirm"]').trigger('click')
      await flushPromises()

      const banner = wrapper.find('[data-testid="system-detail-action-failed"]')
      expect(banner.exists()).toBe(true)
      expect(banner.text()).toContain('Failed to archive system')
      expect(alertSpy).not.toHaveBeenCalled()
    })
  })

  describe('collapsible cURL example block (COMP-981)', () => {
    it('renders collapsed by default, with a toggle to expand', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      const content = wrapper.get('[data-testid="curl-example-content"]')
      expect((content.element as HTMLElement).style.display).toBe('none')

      await wrapper.find('[data-testid="curl-example-toggle"]').trigger('click')

      expect((content.element as HTMLElement).style.display).not.toBe('none')
    })
  })

  /**
   * A hover utility that does not compile generates no rule, so the button
   * simply keeps its resting fill and every class-name assertion still passes.
   * These read the paint back out of the app's real stylesheet instead: the
   * button's own `hover:` classes are compiled and injected, and only a
   * utility that produced a rule can paint anything at all.
   */
  describe('hover styling of the action buttons', () => {
    /**
     * The element's background before and after its own `hover:` utilities are
     * compiled in. jsdom paints a bare button `buttonface`, so the resting
     * value is the baseline the hover paint has to move away from — a hover
     * utility that generates no rule leaves the two identical.
     */
    async function hoverPaint(
      element: Element,
      style: HTMLStyleElement = document.createElement('style'),
    ): Promise<{ resting: string; hovered: string }> {
      // Both nodes go in before the await and come out in `finally`. Removing
      // them after it instead leaks them on a rejection, and an injected
      // stylesheet outlives this file: the next spec to compute a style reads
      // it too, and fails somewhere with no visible connection to here.
      //
      // `style` is a parameter only so the cleanup test can hold the very node
      // this injects and assert on it by identity.
      document.body.appendChild(element)
      document.head.appendChild(style)
      try {
        const resting = getComputedStyle(element).backgroundColor

        style.textContent = await hoverUtilityCss(
          [...element.classList].filter((name) => name.startsWith('hover:')),
        )
        const hovered = getComputedStyle(element).backgroundColor

        return { resting, hovered }
      } finally {
        element.remove()
        style.remove()
      }
    }

    /**
     * The literal an `@theme` colour token declares, in the `rgb()` form jsdom
     * reports it back as.
     *
     * Looked up by token NAME through the shared stylesheet lookup, never read
     * off the button's own `hover:` class: an expectation derived from the
     * element under test recomputes the answer the component gives and can
     * never disagree with it, whatever colour the button ends up painting.
     */
    function themeColour(token: string): string {
      const value = declaredThemeValue(`--color-${token}`)
      const hex = /^#([0-9a-f]{6})$/.exec(value)
      expect(hex, `--color-${token} resolves to ${value}, which is not a six-digit hex`).not.toBeNull()
      const channels = [0, 2, 4].map((at) => parseInt(hex![1].slice(at, at + 2), 16))
      return `rgb(${channels.join(', ')})`
    }

    /**
     * Asserts the button hovers to the colour the design assigns it, named
     * here as a theme token.
     *
     * The two failures are kept apart on purpose. An UNDEFINED token injects
     * no rule, so the paint never leaves its resting value — the first
     * assertion. A defined but WRONG token paints something real that is not
     * the design's colour — the last one. Only asserting that the paint moved
     * would pass either way.
     */
    function expectHoverPaint(
      { resting, hovered }: { resting: string; hovered: string },
      token: string,
    ) {
      expect(hovered).not.toBe(resting)
      expect(hovered).not.toBe('transparent')
      expect(hovered).not.toBe('rgba(0, 0, 0, 0)')
      expect(hovered).toContain(themeColour(token))
    }

    it('leaves no injected node behind when the hover CSS fails to compile', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)
      const button = wrapper.findAll('button').find((b) => b.text() === 'Archive system')
      const style = document.createElement('style')
      const stylesInHead = document.head.querySelectorAll('style').length

      hoverCss.failing = true
      try {
        await expect(hoverPaint(button!.element, style)).rejects.toThrow()
      } finally {
        hoverCss.failing = false
      }

      // The two injected nodes are named, not counted. A node count is a proxy
      // that any other node arriving or leaving in the same test can balance,
      // so a cleanup path that removes one of the two and leaks the other
      // still passes it — and the leaked stylesheet is exactly what goes on to
      // repaint an unrelated spec.
      expect(document.body.contains(button!.element)).toBe(false)
      expect(document.head.contains(style)).toBe(false)
      // A secondary guard only: nothing else this test injected stayed either.
      expect(document.head.querySelectorAll('style')).toHaveLength(stylesInHead)
    })

    it('paints the unsuspend button on hover', async () => {
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(wire.systemDetails({
        createdAt: '2026-07-30T09:00:00Z',
        id: SYSTEM_ID,
        participantId: 'any',
        name: 'Suspended System',
        keycloakClientId: 'suspended-id',
        suspended: true,
      }))

      const wrapper = await mountView(SYSTEM_ID, router)
      const button = wrapper.findAll('button').find((b) => b.text() === 'Unsuspend system')

      // Unsuspend is a secondary button, so it hovers to the canvas like Suspend does.
      expectHoverPaint(await hoverPaint(button!.element), 'canvas')
    })

    it('paints the archive button on hover', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)
      const button = wrapper.findAll('button').find((b) => b.text() === 'Archive system')

      // Archive is destructive, so it hovers to the soft rejected red.
      expectHoverPaint(await hoverPaint(button!.element), 'status-rejected-soft')
    })
  })

  // Archived in another tab or by an admin after this view loaded: the server answers 409, and retrying can never succeed.
  describe('an action refused because the system was archived meanwhile', () => {
    const archivedConflict = () => new ApiError(409, 'System archived', 'system-archived')
    // Stubs the reload rather than archiving through the mock, whose systems survive resetMockOnboardingData.
    const archivedElsewhere = async () => {
      const live = (await onboardingDataSource.getMySystemDetails(SYSTEM_ID))!
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue({ ...live, archived: true })
    }

    it('closes the editor and shows the archived state instead of the generic update error', async () => {
      vi.spyOn(onboardingDataSource, 'updateMySystem').mockRejectedValue(archivedConflict())
      const wrapper = await mountView(SYSTEM_ID, router)
      await archivedElsewhere()

      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click')
      await wrapper.find('#system-edit-name').setValue('New Name')
      await wrapper.findAll('button').find((b) => b.text() === 'Save')!.trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="system-archived-banner"]').exists()).toBe(true)
      expect(wrapper.find('#system-edit-name').exists()).toBe(false)
      expect(wrapper.findAll('button').some((b) => b.text() === 'Edit')).toBe(false)
      expect(wrapper.find('[data-testid="system-detail-action-failed"]').exists()).toBe(false)
    })

    it('closes the suspend modal and shows the archived state instead of the generic suspend error', async () => {
      vi.spyOn(onboardingDataSource, 'suspendMySystem').mockRejectedValue(archivedConflict())
      const wrapper = await mountView(SYSTEM_ID, router)
      await archivedElsewhere()

      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')!.trigger('click')
      await wrapper.find('[data-testid="suspend-system-reason-input"]').setValue('Under investigation')
      await wrapper.find('[data-testid="suspend-system-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="system-archived-banner"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="suspend-system-modal"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="system-detail-action-failed"]').exists()).toBe(false)
    })

    async function confirmArchive(wrapper: Awaited<ReturnType<typeof mountView>>) {
      await wrapper.findAll('button').find((b) => b.text() === 'Archive system')!.trigger('click')
      await wrapper.find('[data-testid="archive-system-reason-input"]').setValue('No longer needed')
      await wrapper.find('[data-testid="archive-system-confirm-checkbox"]').setValue(true)
      await wrapper.find('[data-testid="archive-system-confirm"]').trigger('click')
      await flushPromises()
    }

    it('closes the archive modal and shows the archived state, not a failure and not a silent redirect', async () => {
      vi.spyOn(onboardingDataSource, 'archiveMySystem').mockRejectedValue(archivedConflict())
      const pushSpy = vi.spyOn(router, 'push')
      const wrapper = await mountView(SYSTEM_ID, router)
      await archivedElsewhere()

      await confirmArchive(wrapper)

      expect(wrapper.find('[data-testid="system-archived-banner"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="archive-system-modal"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="system-detail-action-failed"]').exists()).toBe(false)
      expect(pushSpy).not.toHaveBeenCalledWith({ name: 'participant-systems' })
    })

    it('still reports any other conflict on archive as a failure, e.g. a participant busy past the lock wait', async () => {
      vi.spyOn(onboardingDataSource, 'archiveMySystem').mockRejectedValue(
        new ApiError(409, 'Participant busy', 'participant-busy'),
      )
      const pushSpy = vi.spyOn(router, 'push')
      const wrapper = await mountView(SYSTEM_ID, router)

      await confirmArchive(wrapper)

      expect(pushSpy).not.toHaveBeenCalledWith({ name: 'participant-systems' })
      expect(wrapper.get('[data-testid="system-detail-action-failed"]').text()).toContain('Failed to archive system')
    })
  })

  it('shows the Service unavailable component, not "System not found", when the load throws', async () => {
    vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockRejectedValue(new Error('boom'))

    const wrapper = await mountView(SYSTEM_ID, router)

    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(wrapper.text()).not.toContain('System not found')
  })

  it('Retry on Service unavailable loads the system again', async () => {
    const load = vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountView(SYSTEM_ID, router)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()

    expect(load).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
  })

  it('renders not found state if system does not exist', async () => {
    vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(undefined)

    const wrapper = await mountView('unknown', router)

    expect(wrapper.text()).toContain('System not found')
  })

  it('the not-found state link targets the participant systems list, not the applicant my-requests route (COMP-983)', async () => {
    vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(undefined)

    const wrapper = await mountView('unknown', router)

    expect(wrapper.get('a').attributes('href')).toBe('/participant/systems')
  })

  it.each([
    { archived: false, suspended: false, label: 'Active' },
    { archived: false, suspended: true, label: 'Suspended' },
    { archived: true, suspended: false, label: 'Archived' }
  ])(
    'carries the status chip testid and reads $label (e2e contract)',
    async ({ archived, suspended, label }) => {
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(wire.systemDetails({
        id: SYSTEM_ID,
        participantId: 'any',
        name: 'Chip System',
        keycloakClientId: 'chip-id',
        createdAt: '2025-01-01T12:00:00Z',
        clientId: 'chip-id',
        clientSecret: 'secret',
        archived,
        suspended
      }))
      const wrapper = await mountView(SYSTEM_ID, router)
      expect(wrapper.get('[data-testid="system-detail-status"]').text()).toContain(label)
      wrapper.unmount()
    }
  )

  it('renders archived state correctly', async () => {
    const archivedSystem = wire.systemDetails({
      id: SYSTEM_ID,
      participantId: 'any',
      name: 'Archived System',
      keycloakClientId: 'archived-id',
      archived: true,
      createdAt: '2025-01-01T12:00:00Z',
      clientId: 'archived-id',
      clientSecret: 'should-not-be-shown',
    })
    vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(archivedSystem)

    const wrapper = await mountView(SYSTEM_ID, router)

    expect(wrapper.text()).toContain('Archived')
    expect(wrapper.text()).not.toContain('mock-secret-1234567890')
    expect(wrapper.text()).not.toContain('should-not-be-shown')
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toContain('This system is archived')
  })

  describe('2026-09-21 drop: head, general information and modals', () => {

    it('names the system in the Suspend modal title and labels the field "Reason for suspension" with a hint', async () => {
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(detail())
      const wrapper = await mountView(SYSTEM_ID, router)

      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')

      const modal = wrapper.get('[data-testid="suspend-system-modal"]')
      expect(modal.get('h2').text()).toContain('Drop System')
      expect(modal.get('label[for="suspend-system-reason"]').text()).toBe('Reason for suspension')
      expect(modal.get('[data-testid="suspend-system-reason-hint"]').text()).not.toBe('')
    })

    it('renders General information as label/value rows with Edit in the card header and no inputs', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      const card = wrapper.get('[data-testid="system-general"]')
      expect(card.find('input').exists()).toBe(false)
      expect(card.findAll('dt').length).toBeGreaterThanOrEqual(3)
      expect(card.findAll('dd').length).toBe(card.findAll('dt').length)
      const header = card.get('[data-testid="system-general-header"]')
      expect(header.get('[data-testid="edit-system-name-button"]').text()).toBe('Edit')
    })
  })

  describe('2026-09-21 drop: head, cards and modals', () => {
    const audit = (action: string) =>
      [{ id: '11111111-1111-4111-8111-111111111111', action, createdAt: '2025-02-01T12:00:00Z' }] as never

    it('replaces the back arrow with a Systems breadcrumb, then the system name', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)

      const crumbs = wrapper.get('nav[data-testid="system-breadcrumb"]')
      const link = crumbs.get('a')
      expect(link.text()).toBe('Systems')
      expect(link.attributes('href')).toBe(router.resolve({ name: 'participant-systems' }).href)
      expect(crumbs.text()).toMatch(/Systems\s*[/›]?\s*Drop System$/)
      expect(wrapper.findAll('a').some((a) => a.text().trim() === '←')).toBe(false)
    })

    it('labels the breadcrumb nav with the shared Breadcrumb key', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.get('nav[data-testid="system-breadcrumb"]').attributes('aria-label')).toBe('Breadcrumb')
    })

    it('puts the name, subline and chip in one white bordered card with the chip last in a justify-between row', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)

      const head = wrapper.get('[data-testid="system-head"]')
      for (const cls of ['bg-white', 'border', 'border-line']) expect(head.classes()).toContain(cls)
      const row = head.get('[data-testid="system-head-row"]')
      expect(row.classes()).toContain('justify-between')
      const nameBlock = row.element.firstElementChild!
      expect(nameBlock.querySelector('h1')?.textContent?.trim()).toBe('Drop System')
      expect(nameBlock.querySelector('[data-testid="system-subline"]')).not.toBeNull()
      expect(row.element.lastElementChild).toBe(wrapper.findComponent(StatusChip).element)
    })

    it.each([
      [{}, [], 'Registered on 1 Jan 2025 · connected to the network'],
      [{ suspended: true }, audit('Suspended'), 'Suspended on 1 Feb 2025 · access paused'],
      [{ archived: true }, audit('Deleted'), 'Archived on 1 Feb 2025 · read-only'],
    ])('words the subline for %j exactly', async (over, trail, expected) => {
      stub(over)
      vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue(trail as never)
      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.get('[data-testid="system-subline"]').text()).toBe(expected)
    })

    it.each([
      [{ suspended: true }, 'Suspended · access paused'],
      [{ archived: true }, 'Archived · read-only'],
      [{ createdAt: undefined }, 'Registered · connected to the network'],
    ])('drops the date part, never a dash, when the date is unknown (%j)', async (over, expected) => {
      stub(over)
      vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([])
      const wrapper = await mountView(SYSTEM_ID, router)

      const subline = wrapper.get('[data-testid="system-subline"]').text()
      expect(subline).toBe(expected)
      expect(subline).not.toContain('—')
    })

    it('stacks the General information rows on mobile and puts them on a 190px label column from desktop up, with a bordered Edit button', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)

      const rows = wrapper.get('[data-testid="system-general"]').findAll('dl > div')
      expect(rows.length).toBeGreaterThanOrEqual(3)
      for (const row of rows) {
        expect(row.classes()).toContain('grid-cols-1')
        expect(row.classes()).toContain('desktop:grid-cols-[190px_minmax(0,1fr)]')
      }
      const edit = wrapper.get('[data-testid="system-general-header"] [data-testid="edit-system-name-button"]')
      for (const cls of ['border', 'border-line', 'rounded-[9px]']) expect(edit.classes()).toContain(cls)
    })

    it.each([[{}], [{ suspended: true }]])('draws the suspension card white with a line border (%j)', async (over) => {
      stub(over)
      const wrapper = await mountView(SYSTEM_ID, router)

      const card = wrapper.get('[data-testid="system-suspension-card"]')
      expect(card.classes()).toEqual(expect.arrayContaining(['bg-white', 'border-line']))
      expect(card.classes()).not.toContain('bg-status-review-soft')
      const button = card.get('[data-testid="suspend-system-action-button"]')
      expect(button.classes()).toEqual(expect.arrayContaining(['border', 'bg-white']))
      expect(button.classes()).not.toContain('bg-status-review')
    })

    it('draws Unsuspend system as a bordered white secondary button', async () => {
      stub({ suspended: true })
      const wrapper = await mountView(SYSTEM_ID, router)

      const button = wrapper.get('[data-testid="suspend-system-action-button"]')
      expect(button.text()).toBe('Unsuspend system')
      expect(button.classes()).toEqual(expect.arrayContaining(['border', 'border-line', 'bg-white']))
      expect(button.classes()).not.toContain('bg-status-review')
    })

    it('draws the archive card white with a line border, and Archive system as a red-outlined white button', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)

      const card = wrapper.get('[data-testid="system-archive-card"]')
      expect(card.classes()).toEqual(expect.arrayContaining(['bg-white', 'border-line']))
      expect(card.classes()).not.toContain('bg-status-rejected-soft')
      const button = card.get('[data-testid="archive-system-action-button"]')
      expect(button.classes()).toEqual(
        expect.arrayContaining(['bg-white', 'border', 'border-status-rejected', 'text-status-rejected']),
      )
      expect(button.classes()).not.toContain('bg-status-rejected')
    })

    it.each([
      ['suspend-system-modal', 'Suspend system'],
      ['archive-system-modal', 'Archive system'],
    ])('puts the buttons of the %s in a canvas footer band beside the padded body, Cancel bordered', async (modalId, opener) => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.findAll('button').find((b) => b.text() === opener)?.trigger('click')

      const modal = wrapper.get(`[data-testid="${modalId}"]`)
      const footer = modal.get('[data-testid="system-modal-footer"]')
      expect(footer.classes()).toEqual(expect.arrayContaining(['bg-canvas', 'border-t']))
      const body = modal.get('[data-testid="system-modal-body"]')
      expect(body.element.parentElement).toBe(footer.element.parentElement)
      expect(body.element.contains(footer.element)).toBe(false)
      const cancel = footer.get('[data-testid="system-modal-cancel"]')
      expect(cancel.classes()).toEqual(expect.arrayContaining(['border', 'border-line']))
    })

    it('puts the archive checkbox and its label in a bordered box', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.findAll('button').find((b) => b.text() === 'Archive system')?.trigger('click')

      const box = wrapper.get('[data-testid="archive-system-confirm-checkbox"]').element.closest('label')!
      expect(box.classList.contains('border')).toBe(true)
      expect(box.classList.contains('border-line')).toBe(true)
      expect(box.classList.contains('rounded-[9px]')).toBe(true)
    })

    it('words the modal copy exactly as the drop does', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)

      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')
      expect(wrapper.get('[data-testid="suspend-system-reason-hint"]').text()).toBe(
        "The reason is shown in this system's Recent activity.",
      )
      await wrapper.get('[data-testid="suspend-system-modal"] [data-testid="system-modal-cancel"]').trigger('click')

      await wrapper.findAll('button').find((b) => b.text() === 'Archive system')?.trigger('click')
      const modal = wrapper.get('[data-testid="archive-system-modal"]')
      expect(modal.get('label:has([data-testid="archive-system-confirm-checkbox"])').text()).toBe(
        'I understand that archiving Drop System permanently revokes its credentials and cannot be undone.',
      )
      await wrapper.get('[data-testid="archive-system-confirm"]').trigger('click')
      expect(wrapper.get('[data-testid="archive-system-reason-error"]').text()).toBe(
        'Enter a reason for archiving this system.',
      )
      expect(wrapper.get('[data-testid="archive-system-ack-error"]').text()).toBe(
        'Tick this box to confirm you want to archive the system.',
      )
    })

    it('shows an inline error for a blank suspend reason, with aria wiring, and suspends nothing', async () => {
      stub()
      const suspendSpy = vi.spyOn(onboardingDataSource, 'suspendMySystem').mockResolvedValue()
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')

      const confirm = wrapper.get('[data-testid="suspend-system-confirm"]')
      expect((confirm.element as HTMLButtonElement).disabled).toBe(false)
      await confirm.trigger('click')
      await flushPromises()

      const error = wrapper.get('[data-testid="suspend-system-reason-error"]')
      expect(error.text()).toBe('Enter a reason for suspending this system.')
      const input = wrapper.get('[data-testid="suspend-system-reason-input"]')
      expect(input.attributes('aria-invalid')).toBe('true')
      expect(input.attributes('aria-describedby')).toContain(error.attributes('id'))
      expect(suspendSpy).not.toHaveBeenCalled()

      await input.setValue('Under investigation')
      expect(wrapper.find('[data-testid="suspend-system-reason-error"]').exists()).toBe(false)
    })

    it('gives the three Copy buttons distinct accessible names while the text stays Copy', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)

      const copies = [
        ['client-id-copy', 'Copy client ID'],
        ['client-secret-copy', 'Copy client secret'],
        ['token-endpoint-copy', 'Copy token endpoint'],
      ] as const
      for (const [testId, label] of copies) {
        const button = wrapper.get(`[data-testid="${testId}"]`)
        expect(button.attributes('aria-label')).toBe(label)
        expect(button.text()).toBe('Copy')
      }
    })

    it.each(['nl-NL', 'de-DE'] as const)('speaks %s without leaving an English drop string behind', async (locale) => {
      stub()
      i18n.global.locale.value = locale
      try {
        const wrapper = await mountView(SYSTEM_ID, router)
        expect(wrapper.get('[data-testid="system-subline"]').text()).not.toMatch(/connected to the network|Registered/)
        expect(wrapper.get('[data-testid="client-secret-copy"]').attributes('aria-label')).not.toBe('Copy client secret')
      } finally {
        i18n.global.locale.value = 'en-GB'
      }
    })
  })

  describe('2026-09-21 drop: modals and the archived card', () => {
    it('titles the Archive modal with the system name', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.get('[data-testid="archive-system-action-button"]').trigger('click')

      expect(wrapper.get('[data-testid="archive-system-modal"] h2').text()).toBe('Archive Drop System?')
    })

    it('draws the Archive confirm as a red outline on white, and keeps it enabled with inline errors', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.get('[data-testid="archive-system-action-button"]').trigger('click')

      const confirm = wrapper.get('[data-testid="archive-system-confirm"]')
      expect(confirm.classes()).toEqual(
        expect.arrayContaining(['border', 'border-status-rejected', 'text-status-rejected', 'bg-white']),
      )
      expect(confirm.classes()).not.toContain('bg-status-rejected')
      expect(confirm.classes()).not.toContain('text-white')
      expect((confirm.element as HTMLButtonElement).disabled).toBe(false)
      await confirm.trigger('click')
      expect(wrapper.find('[data-testid="archive-system-reason-error"]').exists()).toBe(true)
    })

    it('labels the Suspend confirm "Suspend system"', async () => {
      stub()
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.get('[data-testid="suspend-system-action-button"]').trigger('click')

      expect(wrapper.get('[data-testid="suspend-system-confirm"]').text()).toBe('Suspend system')
    })

    it('pins the archived card: no action button, and the muted classes', async () => {
      stub({ archived: true })
      vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([])
      const wrapper = await mountView(SYSTEM_ID, router)

      const card = wrapper.get('[data-testid="system-archive-card"]')
      expect(card.find('[data-testid="archive-system-action-button"]').exists()).toBe(false)
      expect(card.find('button').exists()).toBe(false)
      expect(card.classes()).toContain('bg-canvas/50')
      expect(card.get('h2').classes()).toContain('text-ink-secondary')
      const fallback = card.get('div')
      expect(fallback.classes()).toEqual(
        expect.arrayContaining(['border-line', 'bg-white/50', 'text-ink-secondary']),
      )
      expect(fallback.text()).toBe('Archived')
    })
  })

  describe('2026-09-21 drop: credentials and activity', () => {
    const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

    it('shows the archived banner, and the revoked sentence instead of the archive warning, on the credentials card', async () => {
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(detail({ archived: true }))
      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.get('[data-testid="system-archived-banner"]').text()).toContain('This system is archived')
      const card = wrapper.get('[data-testid="system-credentials"]').text()
      expect(card).toContain('Credentials revoked')
      expect(card).not.toContain('Archiving a system will permanently disable')
    })

    it('shows the audit reason and never the raw actor id', async () => {
      vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([
        {
          id: '11111111-1111-4111-8111-111111111111',
          action: 'Suspended',
          performedBy: '22222222-2222-4222-8222-222222222222',
          createdAt: '2025-02-01T12:00:00Z',
          payload: { reason: 'Planned maintenance' },
        },
      ] as never)
      const wrapper = await mountView(SYSTEM_ID, router)

      const audit = wrapper.get('[data-testid="system-audit"]').text()
      expect(audit).not.toMatch(UUID)
      expect(audit).toContain('Planned maintenance')
    })

    it('names an edit by the field it changed, so a note-only edit never reads as a name change', async () => {
      vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([
        wire.systemAuditEntry({
          id: '33333333-3333-4333-8333-333333333333',
          entityKey: SYSTEM_ID,
          performedByAdmin: false,
          action: 'Modified',
          createdAt: '2025-02-02T12:00:00Z',
          payload: systemAuditPayload({ note: { from: null, to: 'PO-42' } }),
        }),
      ])
      const wrapper = await mountView(SYSTEM_ID, router)

      const audit = wrapper.get('[data-testid="system-audit"]').text()
      expect(audit).toContain('Note updated')
      expect(audit).not.toContain('Name updated')
    })

    it('says "by admin" on an entry an association admin performed, and names no actor on any other', async () => {
      vi.spyOn(onboardingDataSource, 'getSystemAuditTrail').mockResolvedValue([
        {
          id: '11111111-1111-4111-8111-111111111111',
          action: 'Suspended',
          performedByAdmin: true,
          createdAt: '2025-02-01T12:00:00Z',
        },
        {
          id: '33333333-3333-4333-8333-333333333333',
          action: 'Added',
          performedByAdmin: false,
          createdAt: '2025-01-01T12:00:00Z',
        },
      ] as never)
      const wrapper = await mountView(SYSTEM_ID, router)

      const actors = wrapper.findAll('[data-testid="activity-event-actor"]')
      expect(actors).toHaveLength(1)
      expect(actors[0]!.text()).toBe('· by admin')
      expect(actors[0]!.element.closest('[data-testid="activity-event"]')?.textContent).toContain('System suspended')
    })

    it('shows the credentials notice for a suspended system', async () => {
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(detail({ suspended: true }))
      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.get('[data-testid="system-credentials-suspended-notice"]').text()).toContain(
        'credentials are rejected',
      )
    })

    it('draws Copy and Reveal as text buttons with the secret hint, and says network not dataspace', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      const copy = wrapper.get('[data-testid="client-secret-copy"]')
      const toggle = wrapper.get('[data-testid="client-secret-toggle"]')
      expect(copy.text()).toBe('Copy')
      expect(toggle.text()).toBe('Reveal')
      await toggle.trigger('click')
      expect(toggle.text()).toBe('Hide')
      const card = wrapper.get('[data-testid="system-credentials"]').text()
      expect(card).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(wrapper.get('[data-testid="client-secret-hint"]').text()).toContain('Store the secret securely')
      expect(wrapper.text()).toContain('network')
      expect(wrapper.text().toLowerCase()).not.toContain('dataspace')
      expect(wrapper.find('[data-testid="token-endpoint-value"]').exists()).toBe(true)
      expect(wrapper.get('[data-testid="curl-example-content"]').isVisible()).toBe(false)
    })
  })

  /**
   * The detail body is one column until its own box is `--container-system-detail`
   * wide, then a main column with a side column. That split answers to the box,
   * not the viewport, so the side column never gets too thin next to the sidebar.
   * Classes are written mobile-first, so an unprefixed class is the Mobile layout.
   */
  describe('responsive layout', () => {
    it('pads 20px on mobile, 28px from tablet, and keeps its desktop 40px by 32px at wide', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      expectLayoutTiers(wrapper.get('[data-testid="system-detail"]').classes(), {
        mobile: ['px-5', 'py-5'],
        tablet: ['px-7', 'py-7'],
        wide: ['px-10', 'py-8'],
      })
    })

    it('stacks the detail body in one column and splits it in three once the body is system-detail wide', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.get('[data-testid="system-detail"]').classes()).toContain('@container/detail')
      expect(wrapper.get('[data-testid="system-detail-grid"]').classes()).toEqual(
        expect.arrayContaining(['grid', 'grid-cols-1', 'gap-6', '@system-detail/detail:grid-cols-3']),
      )
    })

    it('spans the main column over two thirds once split, and the side column takes the third', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      const main = wrapper.get('[data-testid="system-detail-main"]')
      expect(main.classes()).toEqual(
        expect.arrayContaining(['flex', 'flex-col', 'gap-6', '@system-detail/detail:col-span-2']),
      )
      expect(main.classes()).not.toContain('col-span-2')
      const side = wrapper.get('[data-testid="system-detail-side"]')
      expectLayoutTiers(side.classes(), { mobile: ['flex', 'flex-col', 'gap-6'] })
    })

    it('paints exactly the former desktop class set on every moved container at wide', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      expectWideSet(wrapper.get('[data-testid="system-detail"]').classes(), ['@container/detail', 'px-10', 'py-8'], {
        shadowed: ['px-5', 'py-5', 'px-7', 'py-7'],
      })
      expectWideSet(wrapper.get('[data-testid="system-detail-side"]').classes(), ['flex', 'flex-col', 'gap-6'])
    })

    it('names no stock responsive prefix', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
    })
  })

  // COMP-788: the section titles, the not-found title and the cURL copy
  // button carry named tokens (`text-panel-title`, `text-modal-title`,
  // `rounded-icon`), not the arbitrary `text-[16px]` / `text-[18px]` /
  // `rounded-[6px]` literals swept off this file.
  describe('named design tokens, not arbitrary literals (COMP-788)', () => {
    it('renders every section title with text-panel-title', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      const sectionTitles = wrapper.findAll('h2')
      expect(sectionTitles.length).toBeGreaterThan(0)
      for (const title of sectionTitles) {
        expect(title.classes()).toContain('text-panel-title')
        expect(title.classes()).not.toContain('text-[16px]')
      }
    })

    it('renders the cURL copy button with rounded-icon, not the arbitrary radius literal', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      const copyButton = wrapper.get('[data-testid="curl-example-content"] button')
      expect(copyButton.classes()).toContain('rounded-icon')
      expect(copyButton.classes()).not.toContain('rounded-[6px]')
    })

    it('renders the not-found title with text-modal-title, not the arbitrary literal', async () => {
      vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(undefined)

      const wrapper = await mountView('unknown', router)

      const title = wrapper.get('h1')
      expect(title.classes()).toContain('text-modal-title')
      expect(title.classes()).not.toContain('text-[18px]')
    })

    it('renders the Suspend/Archive confirmation modal titles with text-modal-title', async () => {
      const wrapper = await mountView(SYSTEM_ID, router)

      await wrapper.findAll('button').find((b) => b.text() === 'Suspend system')?.trigger('click')
      const suspendTitle = wrapper.get('[data-testid="suspend-system-modal"] h2')
      expect(suspendTitle.classes()).toContain('text-modal-title')
      expect(suspendTitle.classes()).not.toContain('text-[18px]')
    })
  })

  describe('participant suspension (TDR-CORE-0063)', () => {
    it('hides edit, and disables suspend and archive with a tooltip, when participant is suspended', async () => {
      const participantsStore = useParticipantsStore()
      participantsStore.summaries = [
        wire.participantSummary({
          createdAt: '2026-01-04T09:00:00Z',
          participantId: PARTICIPANT_ID,
          legalName: 'Suspended Org',
          status: 'Suspended',
        }),
      ]
      participantsStore.status = 'ready'

      const wrapper = await mountView(SYSTEM_ID, router)

      expect(wrapper.find('[data-testid="edit-system-name-button"]').exists()).toBe(false)

      const suspendButton = wrapper.find('[data-testid="suspend-system-action-button"]')
      expect(suspendButton.attributes('disabled')).toBeDefined()
      expect(suspendButton.attributes('title')).toBe('System management actions are locked while your organisation is suspended.')

      const archiveButton = wrapper.find('[data-testid="archive-system-action-button"]')
      expect(archiveButton.attributes('disabled')).toBeDefined()
      expect(archiveButton.attributes('title')).toBe('System management actions are locked while your organisation is suspended.')
    })

    describe('the client secret withheld by the server for an active participant', () => {
      function activeParticipantWithheldSecret(extra: Partial<SystemDetails> = {}) {
        const participantsStore = useParticipantsStore()
        participantsStore.summaries = [wire.participantSummary({ createdAt: '2026-01-04T09:00:00Z', participantId: PARTICIPANT_ID, legalName: 'Active Org', status: 'Active' })]
        participantsStore.status = 'ready'
        vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(wire.systemDetails({
          id: SYSTEM_ID,
          participantId: PARTICIPANT_ID,
          name: 'Held System',
          keycloakClientId: 'held-id',
          clientId: 'held-id',
          suspended: false,
          suspendedByAssociation: false,
          clientSecret: null,
          createdAt: '2025-01-01T12:00:00Z',
          ...extra,
        }))
      }

      it('shows the withheld state without masked dots or a Reveal toggle, and no masked value in curl', async () => {
        activeParticipantWithheldSecret()
        const wrapper = await mountView(SYSTEM_ID, router)

        const secret = wrapper.get('[data-testid="client-secret-value"]').text()
        expect(secret).toBe('Withheld by suspension')
        expect(secret).not.toContain('••••')
        expect(wrapper.find('[data-testid="client-secret-toggle"]').exists()).toBe(false)

        await wrapper.find('[data-testid="curl-example-toggle"]').trigger('click')
        const curl = wrapper.get('[data-testid="curl-example-content"]').text()
        expect(curl).toContain('client_secret=<CLIENT_SECRET>')
        expect(curl).not.toContain('••••')
      })

      it('disables Copy with the reason and hides the storage hint', async () => {
        activeParticipantWithheldSecret()
        const wrapper = await mountView(SYSTEM_ID, router)

        const copy = wrapper.get('[data-testid="client-secret-copy"]')
        expect(copy.attributes('disabled')).toBeDefined()
        expect(copy.attributes('title')).toBe('Withheld while your participant is suspended')
        expect(copy.attributes('aria-label')).toBe('Withheld while your participant is suspended')
        expect(wrapper.find('[data-testid="client-secret-hint"]').exists()).toBe(false)
      })

      it('keeps Copy enabled and the hint visible when the secret is present', async () => {
        activeParticipantWithheldSecret({ clientSecret: 'real-secret' })
        const wrapper = await mountView(SYSTEM_ID, router)

        expect(wrapper.get('[data-testid="client-secret-value"]').text()).toContain('••••')
        expect(wrapper.get('[data-testid="client-secret-copy"]').attributes('disabled')).toBeUndefined()
        expect(wrapper.find('[data-testid="client-secret-hint"]').exists()).toBe(true)
        await wrapper.get('[data-testid="client-secret-toggle"]').trigger('click')
        expect(wrapper.get('[data-testid="client-secret-value"]').text()).toBe('real-secret')
      })

      it('leaves an archived system on its revoked presentation', async () => {
        activeParticipantWithheldSecret({ archived: true })
        const wrapper = await mountView(SYSTEM_ID, router)

        expect(wrapper.find('[data-testid="client-secret-value"]').exists()).toBe(false)
        expect(wrapper.text()).not.toContain('Withheld by suspension')
        expect(wrapper.get('[data-testid="system-credentials"]').text()).toContain('Credentials revoked')
      })
    })

    describe('the client secret withheld while the organisation is suspended', () => {
      function suspendedOrganisationWithheldSecret() {
        const participantsStore = useParticipantsStore()
        participantsStore.summaries = [wire.participantSummary({ createdAt: '2026-01-04T09:00:00Z', participantId: PARTICIPANT_ID, legalName: 'Suspended Org', status: 'Suspended' })]
        participantsStore.status = 'ready'
        vi.spyOn(onboardingDataSource, 'getMySystemDetails').mockResolvedValue(wire.systemDetails({
          createdAt: '2026-07-30T09:00:00Z',
          id: SYSTEM_ID,
          participantId: PARTICIPANT_ID,
          name: 'Held System',
          keycloakClientId: 'held-id',
          clientId: 'held-id',
          suspended: true,
          suspendedByAssociation: false,
        }))
      }

      it.each([
        ['en-GB', 'Withheld by suspension'],
        ['nl-NL', 'Achtergehouden wegens schorsing'],
        ['de-DE', 'Wegen Sperrung zurückgehalten'],
      ] as const)('shows the secret as withheld, with the suspended-system notice beside it (%s)', async (locale, withheld) => {
        suspendedOrganisationWithheldSecret()
        i18n.global.locale.value = locale
        const wrapper = await mountView(SYSTEM_ID, router)

        const secret = wrapper.get('[data-testid="client-secret-value"]').text()
        expect(secret).toBe(withheld)
        // The suspended-system notice sits beside the withheld secret, not in place of it.
        expect(wrapper.get('[data-testid="system-credentials-suspended-notice"]').text()).toBe(
          i18n.global.t('participant.systemDetail.credentials.suspendedNotice'),
        )
        expect(wrapper.find('[data-testid="client-secret-toggle"]').exists()).toBe(false)
      })

      it('puts a placeholder in the curl example, not the masked dots of a hidden secret', async () => {
        suspendedOrganisationWithheldSecret()
        const wrapper = await mountView(SYSTEM_ID, router)

        await wrapper.find('[data-testid="curl-example-toggle"]').trigger('click')

        const curl = wrapper.get('[data-testid="curl-example-content"]').text()
        expect(curl).toContain('client_secret=<CLIENT_SECRET>')
        expect(curl).not.toContain('••••')
      })
    })
  })

  it('labels the suspend button with the nl loading text, not the raw key, while a suspend is in flight', async () => {
    i18n.global.locale.value = 'nl-NL'
    vi.spyOn(onboardingDataSource, 'suspendMySystem').mockReturnValue(new Promise(() => {}))
    const wrapper = await mountView(SYSTEM_ID, router)

    await wrapper.get('[data-testid="suspend-system-action-button"]').trigger('click')
    await wrapper.get('[data-testid="suspend-system-reason-input"]').setValue('Onderzoek')
    await wrapper.get('[data-testid="suspend-system-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="suspend-system-action-button"]').text()).toBe('Laden...')
  })

  describe('reason dialogs: an error per action and one shared hint, in every locale', () => {
    // The reporter's own texts: each dialog's error says what to enter for that action.
    const REASON_ERRORS = {
      'en-GB': {
        suspend: 'Enter a reason for suspending this system.',
        unsuspend: 'Enter a reason for lifting the suspension.',
        archive: 'Enter a reason for archiving this system.',
      },
      'nl-NL': {
        suspend: 'Vul een reden in voor het schorsen van dit systeem.',
        unsuspend: 'Vul een reden in voor het opheffen van de schorsing.',
        archive: 'Vul een reden in voor het archiveren van dit systeem.',
      },
      'de-DE': {
        suspend: 'Geben Sie einen Grund für die Sperrung dieses Systems an.',
        unsuspend: 'Geben Sie einen Grund für die Aufhebung der Sperrung an.',
        archive: 'Geben Sie einen Grund für die Archivierung dieses Systems an.',
      },
    } as const
    const LOCALES = Object.keys(REASON_ERRORS) as (keyof typeof REASON_ERRORS)[]

    // The top-level beforeEach puts the locale back to en-GB before every test.
    function inLocale(locale: keyof typeof REASON_ERRORS) {
      i18n.global.locale.value = locale
    }

    it.each(LOCALES)('suspend shows the suspend error in %s', async (locale) => {
      stub()
      inLocale(locale)
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.get('[data-testid="suspend-system-action-button"]').trigger('click')
      await wrapper.get('[data-testid="suspend-system-confirm"]').trigger('click')

      expect(wrapper.get('[data-testid="suspend-system-reason-error"]').text()).toBe(REASON_ERRORS[locale].suspend)
    })

    it.each(LOCALES)('unsuspend shows the unsuspend error in %s', async (locale) => {
      stub({ suspended: true })
      inLocale(locale)
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.get('[data-testid="suspend-system-action-button"]').trigger('click')
      await wrapper.get('[data-testid="suspend-system-confirm"]').trigger('click')

      expect(wrapper.get('[data-testid="suspend-system-reason-error"]').text()).toBe(REASON_ERRORS[locale].unsuspend)
    })

    it.each(LOCALES)('archive shows the archive error in %s', async (locale) => {
      stub()
      inLocale(locale)
      const wrapper = await mountView(SYSTEM_ID, router)
      await wrapper.get('[data-testid="archive-system-action-button"]').trigger('click')
      await wrapper.get('[data-testid="archive-system-confirm"]').trigger('click')

      expect(wrapper.get('[data-testid="archive-system-reason-error"]').text()).toBe(REASON_ERRORS[locale].archive)
    })

    // One hint for all three dialogs, in the page's own words: the list it points at is titled Recent activity.
    const REASON_HINTS = {
      'en-GB': "The reason is shown in this system's Recent activity.",
      'nl-NL': 'De reden wordt getoond bij Recente activiteit van dit systeem.',
      'de-DE': 'Der Grund wird unter „Letzte Aktivitäten“ dieses Systems angezeigt.',
    } as const
    const DIALOGS = [
      {
        action: 'suspend',
        over: {},
        opener: 'suspend-system-action-button',
        modal: 'suspend-system-modal',
        hint: 'suspend-system-reason-hint',
        input: 'suspend-system-reason-input',
        error: 'suspend-system-reason-error',
        confirm: 'suspend-system-confirm',
      },
      {
        action: 'unsuspend',
        over: { suspended: true },
        opener: 'suspend-system-action-button',
        modal: 'suspend-system-modal',
        hint: 'suspend-system-reason-hint',
        input: 'suspend-system-reason-input',
        error: 'suspend-system-reason-error',
        confirm: 'suspend-system-confirm',
      },
      {
        action: 'archive',
        over: {},
        opener: 'archive-system-action-button',
        modal: 'archive-system-modal',
        hint: 'archive-system-reason-hint',
        input: 'archive-system-reason-input',
        error: 'archive-system-reason-error',
        confirm: 'archive-system-confirm',
      },
    ] as const

    describe.each(DIALOGS)('the $action dialog', ({ action, over, opener, modal, hint, input: inputId, error, confirm }) => {
      it.each(LOCALES)('shows the shared hint in %s', async (locale) => {
        stub(over)
        inLocale(locale)
        const wrapper = await mountView(SYSTEM_ID, router)
        await wrapper.get(`[data-testid="${opener}"]`).trigger('click')

        expect(wrapper.get(`[data-testid="${modal}"] [data-testid="${hint}"]`).text()).toBe(REASON_HINTS[locale])
      })

      it.each(LOCALES)('says nothing about an audit log in %s, aloud or on screen, with its error showing', async (locale) => {
        stub(over)
        inLocale(locale)
        const wrapper = await mountView(SYSTEM_ID, router)
        await wrapper.get(`[data-testid="${opener}"]`).trigger('click')
        await wrapper.get(`[data-testid="${confirm}"]`).trigger('click')

        expect(wrapper.get(`[data-testid="${modal}"] [data-testid="${error}"]`).text()).toBe(REASON_ERRORS[locale][action])
        // What a reader or a screen reader meets: the visible text, the attributes read aloud, and every
        // aria-describedby/-labelledby target, resolved by id rather than assumed to sit inside the dialog.
        const dialog = wrapper.get(`[data-testid="${modal}"]`)
        const spoken = [dialog.text()]
        for (const el of dialog.element.querySelectorAll('*')) {
          for (const attr of ['aria-label', 'title', 'placeholder']) {
            const value = el.getAttribute(attr)
            if (value) spoken.push(value)
          }
          for (const attr of ['aria-describedby', 'aria-labelledby']) {
            for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) {
              spoken.push(wrapper.get(`[id="${id}"]`).text())
            }
          }
        }
        expect(spoken.length).toBeGreaterThan(1)
        // en "audit log/trail", nl "auditlog/audittrail/logboek", de "Audit-Trail/Prüfprotokoll/protokolliert".
        for (const said of spoken) expect(said).not.toMatch(/audit[\s-]?(log|trail)|logboek|protokoll/i)
      })

      it('describes the reason by the hint, and by the error first while the error shows', async () => {
        stub(over)
        const wrapper = await mountView(SYSTEM_ID, router)
        await wrapper.get(`[data-testid="${opener}"]`).trigger('click')

        const input = wrapper.get(`[data-testid="${inputId}"]`)
        const hintId = wrapper.get(`[data-testid="${hint}"]`).attributes('id')
        expect(hintId).toBeTruthy()
        expect(input.attributes('aria-describedby')).toBe(hintId)

        await wrapper.get(`[data-testid="${confirm}"]`).trigger('click')
        const errorId = wrapper.get(`[data-testid="${error}"]`).attributes('id')
        expect(errorId).toBeTruthy()
        expect(input.attributes('aria-describedby')?.split(/\s+/)).toEqual([errorId, hintId])

        await input.setValue('No longer needed')
        expect(input.attributes('aria-describedby')).toBe(hintId)
      })
    })
  })
})
