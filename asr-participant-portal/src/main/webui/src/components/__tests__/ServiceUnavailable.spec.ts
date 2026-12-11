import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { i18n } from '@/i18n'

describe('ServiceUnavailable', () => {
  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('states that the service is unavailable, offers Retry and emits retry when it is pressed', async () => {
    i18n.global.locale.value = 'en-GB'
    const wrapper = mount(ServiceUnavailable, { global: { plugins: [i18n] } })

    expect(wrapper.text()).toContain('Service unavailable')
    const retry = wrapper.get('[data-testid="service-unavailable-retry"]')
    expect(retry.text()).toBe('Retry')

    await retry.trigger('click')

    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('speaks Dutch and German', () => {
    i18n.global.locale.value = 'nl-NL'
    expect(mount(ServiceUnavailable, { global: { plugins: [i18n] } }).text()).toContain('Dienst niet beschikbaar')
    i18n.global.locale.value = 'de-DE'
    expect(mount(ServiceUnavailable, { global: { plugins: [i18n] } }).text()).toContain('Dienst nicht verfügbar')
  })

  it('is a left-aligned white bordered card', () => {
    i18n.global.locale.value = 'en-GB'
    const root = mount(ServiceUnavailable, { global: { plugins: [i18n] } }).get('[data-testid="service-unavailable"]')

    for (const cls of ['border', 'bg-white', 'rounded-card']) expect(root.classes()).toContain(cls)
    expect(root.classes()).not.toContain('text-center')
    expect(root.classes()).not.toContain('items-center')
    expect(root.find('.text-center').exists()).toBe(false)
  })

  it('holds a red-soft icon well with a decorative svg', () => {
    const well = mount(ServiceUnavailable, { global: { plugins: [i18n] } }).get('.bg-status-rejected-soft')

    expect(well.get('svg').attributes('aria-hidden')).toBe('true')
  })

  it('titles the card with an h1 at the page-title size', () => {
    const title = mount(ServiceUnavailable, { global: { plugins: [i18n] } }).get('h1')

    expect(title.classes()).toContain('text-page-title')
  })

  it('keeps Retry as the primary button', () => {
    const retry = mount(ServiceUnavailable, { global: { plugins: [i18n] } }).get('[data-testid="service-unavailable-retry"]')

    expect(retry.classes()).toContain('bg-accent')
    expect(retry.classes()).toContain('text-white')
  })

  it('uses the drop copy for the body', () => {
    i18n.global.locale.value = 'en-GB'
    const wrapper = mount(ServiceUnavailable, { global: { plugins: [i18n] } })

    expect(wrapper.get('p').text()).toBe("We can't reach the register right now. Please try again in a moment.")
  })

  describe('matches the 2026-09-21 drop', () => {
    function mountCard() {
      i18n.global.locale.value = 'en-GB'
      return mount(ServiceUnavailable, { global: { plugins: [i18n] } })
    }

    it('stacks the icon well above the title in a column', () => {
      const wrapper = mountCard()
      const root = wrapper.get('[data-testid="service-unavailable"]')

      expect(root.classes()).toContain('flex-col')
      const well = wrapper.get('[data-testid="service-unavailable-well"]')
      const title = wrapper.get('h1')
      expect(well.element.parentElement).toBe(title.element.parentElement)
      expect(well.element.compareDocumentPosition(title.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('is not centred and pads 30px', () => {
      const root = mountCard().get('[data-testid="service-unavailable"]')

      expect(root.classes()).not.toContain('mx-auto')
      expect(root.classes()).toContain('p-[30px]')
    })

    it('holds a 48px rejected-soft well with the warning triangle', () => {
      const well = mountCard().get('[data-testid="service-unavailable-well"]')

      expect(well.classes()).toEqual(expect.arrayContaining(['h-12', 'w-12', 'bg-status-rejected-soft']))
      const paths = well.findAll('path').map((path) => path.attributes('d'))
      expect(paths).toContain('M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z')
      expect(paths).toContain('M12 9v4M12 17h.01')
    })

    it('makes Retry 42px high', () => {
      const retry = mountCard().get('[data-testid="service-unavailable-retry"]')

      expect(retry.classes()).toContain('h-[42px]')
    })
  })
})
