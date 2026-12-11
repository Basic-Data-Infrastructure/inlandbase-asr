import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import HolderConfirmationModal from '@basic-data-infrastructure/participant-portal/components/HolderConfirmationModal.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { ApiError, ConflictError, UpstreamTimeoutError, onboardingDataSource } from '@/data'
import { resetMockOnboardingData, seedMockAwaitingHolderRequests } from '@/data/mock'
import { useMyRequestsStore } from '@/stores/myRequests'

let router: Router

/**
 * Seeds `count` awaiting requests, loads them into the store and mounts the
 * modal over them, attached to the `attachTo` selector when given.
 */
async function mountModal(
  count: number,
  attachTo?: string,
): Promise<{ wrapper: VueWrapper; ids: string[] }> {
  const seeded = seedMockAwaitingHolderRequests(count)
  await useMyRequestsStore().load()
  router.push('/participant')
  await router.isReady()
  const wrapper = mount(HolderConfirmationModal, { attachTo, global: { plugins: [router, i18n] } })
  await flushPromises()
  return { wrapper, ids: seeded.map((request) => request.id!) }
}

describe('HolderConfirmationModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    vi.restoreAllMocks()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  describe('one awaiting request', () => {
    it('asks the single-request question with the request, its country and its KvK number', async () => {
      const { wrapper } = await mountModal(1)

      expect(wrapper.get('[data-testid="holder-modal-title"]').text()).toBe(
        'New application linked to your account',
      )
      expect(wrapper.get('[data-testid="holder-modal-org"]').text()).toBe('Holder Request 1 B.V.')
      expect(wrapper.get('[data-testid="holder-modal-country"]').text()).toBe('Netherlands')
      expect(wrapper.get('[data-testid="holder-modal-kvk"]').text()).toBe('70000001')
      expect(wrapper.get('[data-testid="holder-modal-accept"]').text()).toBe('Yes, add to my account')
      expect(wrapper.get('[data-testid="holder-modal-deny"]').text()).toBe('No, this is not mine')
      expect(wrapper.find('[data-testid="holder-modal-confirm"]').exists()).toBe(false)
    })

    it('has no close control, and neither Escape nor a click on the backdrop dismisses it', async () => {
      const { wrapper } = await mountModal(1)
      const modal = wrapper.get('[data-testid="holder-confirmation-modal"]')

      expect(wrapper.findAll('button').map((button) => button.text())).toEqual([
        'No, this is not mine',
        'Yes, add to my account',
      ])
      await modal.trigger('keydown', { key: 'Escape' })
      await modal.trigger('click')

      expect(wrapper.find('[data-testid="holder-confirmation-modal"]').exists()).toBe(true)
      expect(useMyRequestsStore().awaitingHolder).toHaveLength(1)
    })

    it('confirms through the seam and lands on the Requests list', async () => {
      const confirm = vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest')
      const decline = vi.spyOn(onboardingDataSource, 'declineHolderOnboardingRequest')
      const { wrapper, ids } = await mountModal(1)

      await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
      await flushPromises()

      expect(confirm).toHaveBeenCalledExactlyOnceWith(ids[0])
      expect(decline).not.toHaveBeenCalled()
      expect(router.currentRoute.value.path).toBe('/my-requests')
      expect(useMyRequestsStore().awaitingHolder).toHaveLength(0)
    })

    it.each([
      ['nl-NL', new ApiError(502, 'The backend is unreachable', 'upstream-unreachable'), 'We konden uw antwoord niet opslaan. Probeer het opnieuw.'],
      ['en-GB', new UpstreamTimeoutError('The backend did not answer in time'), 'We could not save your answer. Please try again.'],
      ['nl-NL', new UpstreamTimeoutError('The backend did not answer in time'), 'We konden uw antwoord niet opslaan. Probeer het opnieuw.'],
      ['en-GB', new ApiError(404, 'No such request'), 'We could not save your answer. Please try again.'],
      ['nl-NL', new ApiError(404, 'No such request'), 'We konden uw antwoord niet opslaan. Probeer het opnieuw.'],
      ['en-GB', new ConflictError('already answered'), 'One or more requests no longer require your confirmation. The list has been updated.'],
      ['nl-NL', new ConflictError('already answered'), 'Een of meer aanvragen hebben uw bevestiging niet meer nodig. De lijst is bijgewerkt.'],
    ] as const)('keeps a %s refusal as the error and shows the right error copy, never the detail', async (locale, error, copy) => {
      i18n.global.locale.value = locale
      vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest').mockRejectedValueOnce(error)
      const { wrapper } = await mountModal(1)

      await wrapper.get('[data-testid="holder-modal-accept"]').trigger('click')
      await flushPromises()

      expect(useMyRequestsStore().holderError).toBe(error)
      expect(wrapper.get('[data-testid="holder-modal-error"]').text()).toBe(copy)
      expect(wrapper.text()).not.toContain(error.message)
    })

    it('declines through the seam, and the request then reads Cancelled', async () => {
      const confirm = vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest')
      const decline = vi.spyOn(onboardingDataSource, 'declineHolderOnboardingRequest')
      const { wrapper, ids } = await mountModal(1)

      await wrapper.get('[data-testid="holder-modal-deny"]').trigger('click')
      await flushPromises()

      expect(decline).toHaveBeenCalledExactlyOnceWith(ids[0])
      expect(confirm).not.toHaveBeenCalled()
      expect(useMyRequestsStore().byId(ids[0]!)?.status).toBe('Cancelled')
      expect(router.currentRoute.value.path).toBe('/participant')
    })
  })

  describe('several awaiting requests', () => {
    it('lists every request with Yes preselected and one Confirm', async () => {
      const { wrapper } = await mountModal(2)

      expect(wrapper.get('[data-testid="holder-modal-title"]').text()).toBe(
        'New applications linked to your account',
      )
      expect(wrapper.findAll('[data-testid="holder-modal-row"]')).toHaveLength(2)
      for (const yes of wrapper.findAll('[data-testid="holder-pick-yes"]')) {
        expect(yes.attributes('aria-checked')).toBe('true')
      }
      expect(wrapper.get('[data-testid="holder-modal-confirm"]').text()).toBe('Confirm')
      expect(wrapper.find('[data-testid="holder-modal-accept"]').exists()).toBe(false)
    })
  })

  describe('keyboard focus', () => {
    /** More Tab presses than the dialog has stops, so a full cycle must wrap at least once. */
    const MORE_STEPS_THAN_STOPS = 12

    let wrapper: VueWrapper | undefined

    /**
     * Mounts the modal between two controls of the page behind it, as the shell
     * does, so a focus that escapes the dialog has somewhere to land.
     */
    async function mountOverPage(count: number): Promise<{ wrapper: VueWrapper; ids: string[] }> {
      document.body.innerHTML =
        '<button data-testid="page-before">before</button><div id="host"></div><button data-testid="page-after">after</button>'
      const mounted = await mountModal(count, '#host')
      wrapper = mounted.wrapper
      return mounted
    }

    /**
     * What a browser does on Tab (or Shift+Tab), which jsdom does not: focus the
     * next (or previous) tabbable element in document order. Knows only the
     * tabbables this dialog has: buttons and `tabindex` elements.
     */
    function tab(backward = false): void {
      const tabbables = [
        ...document.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ]
      const active = document.activeElement as HTMLElement
      const position = (element: HTMLElement): number => active.compareDocumentPosition(element)
      const next = backward
        ? tabbables.filter((element) => position(element) & Node.DOCUMENT_POSITION_PRECEDING).at(-1)
        : tabbables.find((element) => position(element) & Node.DOCUMENT_POSITION_FOLLOWING)
      next?.focus()
    }

    function focusedTestId(): string | null {
      return (document.activeElement as HTMLElement | null)?.dataset.testid ?? null
    }

    function focusIsInDialog(): boolean {
      return document.querySelector('[data-testid="holder-confirmation-modal"]')!.contains(document.activeElement)
    }

    afterEach(() => {
      wrapper?.unmount()
      wrapper = undefined
      document.body.innerHTML = ''
    })

    it('opens with focus on the dialog, which carries its name', async () => {
      await mountOverPage(1)

      const focused = document.activeElement as HTMLElement
      expect(focused.getAttribute('role')).toBe('dialog')
      expect(focused.getAttribute('aria-modal')).toBe('true')
      expect(focused.getAttribute('aria-label')).toBe('New application linked to your account')
      expect(focusIsInDialog()).toBe(true)
    })

    it('wraps Tab from the last control back to the first', async () => {
      await mountOverPage(1)

      tab()
      expect(focusedTestId()).toBe('holder-modal-deny')
      tab()
      expect(focusedTestId()).toBe('holder-modal-accept')
      tab()
      expect(focusedTestId()).toBe('holder-modal-deny')
    })

    it('wraps Shift+Tab from where focus opens to the last control', async () => {
      await mountOverPage(2)

      tab(true)
      expect(focusedTestId()).toBe('holder-modal-confirm')
      tab(true)
      expect(focusedTestId()).toBe('holder-pick-no')
    })

    it('never lets the keyboard reach the page behind', async () => {
      await mountOverPage(2)

      for (const backward of [false, true]) {
        for (let step = 0; step < MORE_STEPS_THAN_STOPS; step++) {
          tab(backward)
          expect(focusedTestId()).not.toMatch(/^page-/)
        }
      }
    })

    it('keeps the keyboard in the dialog while an answer is being sent, and sends it once', async () => {
      const confirm = vi
        .spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest')
        .mockReturnValue(new Promise(() => {}))
      const { wrapper } = await mountOverPage(1)
      const accept = wrapper.get('[data-testid="holder-modal-accept"]')

      ;(accept.element as HTMLElement).focus()
      await accept.trigger('click')
      expect(accept.attributes('aria-disabled')).toBe('true')
      expect(focusedTestId()).toBe('holder-modal-accept')
      await accept.trigger('click')
      for (let step = 0; step < MORE_STEPS_THAN_STOPS; step++) {
        tab()
        expect(focusedTestId()).not.toMatch(/^page-/)
      }
      expect(confirm).toHaveBeenCalledOnce()
    })

    it('brings focus back into the dialog when a refused answer re-renders it', async () => {
      const { wrapper, ids } = await mountOverPage(2)
      const confirm = onboardingDataSource.confirmHolderOnboardingRequest.bind(onboardingDataSource)
      vi.spyOn(onboardingDataSource, 'confirmHolderOnboardingRequest').mockImplementation((id) =>
        id === ids[1] ? Promise.reject(new ApiError(409, 'refused')) : confirm(id),
      )
      const confirmButton = wrapper.get('[data-testid="holder-modal-confirm"]')

      ;(confirmButton.element as HTMLElement).focus()
      await confirmButton.trigger('click')
      await flushPromises()

      // One request is left, so the single-request buttons replaced the focused Confirm.
      expect(wrapper.find('[data-testid="holder-modal-confirm"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="holder-modal-error"]').exists()).toBe(true)
      expect(focusIsInDialog()).toBe(true)
      tab()
      expect(focusedTestId()).toBe('holder-modal-deny')
    })
  })

  it.each([
    ['nl-NL', 'Nieuwe aanvraag gekoppeld aan uw account'],
    ['de-DE', 'Neuer Antrag mit Ihrem Konto verknüpft'],
  ] as const)('speaks %s', async (locale, title) => {
    i18n.global.locale.value = locale

    const { wrapper } = await mountModal(1)

    expect(wrapper.get('[data-testid="holder-modal-title"]').text()).toBe(title)
  })
})
