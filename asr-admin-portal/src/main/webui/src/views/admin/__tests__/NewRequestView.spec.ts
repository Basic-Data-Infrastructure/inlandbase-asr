import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import NewRequestView from '../NewRequestView.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { onboardingDataSource, ValidationError } from '@/data'
import { ctnOnboarding } from '@/data/ctnOnboarding'
import { resetMockOnboardingData } from '@/data/mock'
import { LEGAL_NAME_MAX_LENGTH } from '@/lib/validationLimits'

let pinia: Pinia
let router: Router

async function mountForm(path = '/admin/requests/new') {
  router.push(path)
  await router.isReady()
  const wrapper = mount(NewRequestView, {
    attachTo: document.body,
    global: { plugins: [pinia, router, i18n, PrimeVue] },
  })
  await flushPromises()
  return wrapper
}

enableAutoUnmount(afterEach)

describe('NewRequestView', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  it('is a single screen with both tabs, single form active by default', async () => {
    const wrapper = await mountForm()

    expect(wrapper.find('[data-testid="tab-single"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.find('[data-testid="tab-bulk"]').attributes('aria-selected')).toBe('false')
    expect(wrapper.find('[data-testid="field-legalName"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="bulk-country"]').exists()).toBe(false)
  })

  it('lays the tabs out as left-aligned underline tabs, bold with an accent underline when active', async () => {
    const wrapper = await mountForm()

    const tablist = wrapper.get('[role="tablist"]').classes()
    expect(tablist).toContain('flex')
    expect(tablist.some((token) => token.startsWith('gap-'))).toBe(true)
    const active = wrapper.get('[data-testid="tab-single"]').classes()
    const inactive = wrapper.get('[data-testid="tab-bulk"]').classes()
    for (const tab of [active, inactive]) {
      expect(tab).not.toContain('flex-1')
      expect(tab).not.toContain('text-center')
    }
    expect(active).toEqual(expect.arrayContaining(['font-bold', 'border-b-2', 'border-accent']))
    expect(inactive).toEqual(expect.arrayContaining(['border-b-2', 'border-transparent']))
    expect(inactive).not.toContain('border-accent')
    expect(inactive).not.toContain('font-bold')
  })

  it('heads the screen New request, under a breadcrumb back to the queue, with the design lead in the header card', async () => {
    const wrapper = await mountForm()

    expect(wrapper.get('h1').text()).toBe('New request')
    const crumb = wrapper.get('[data-testid="new-request-breadcrumb"]')
    expect(crumb.text().replace(/\s*\/\s*/, ' / ')).toBe('Onboarding requests / New request')
    expect(crumb.get('a').attributes('href')).toBe('/admin/requests')
    const card = wrapper.get('[data-testid="new-request-head-card"]')
    expect(card.element.contains(wrapper.get('h1').element)).toBe(true)
    expect(card.text()).toContain(
      'Register applicants by filling out the form or uploading a sheet — they become participants once approved.',
    )
  })

  it('still asks for the contact person on the single form', async () => {
    const wrapper = await mountForm()

    expect(wrapper.find('[data-testid="field-applicantName"]').exists()).toBe(true)
  })

  it('switches to the bulk tab on the same screen, no navigation', async () => {
    const wrapper = await mountForm()

    await wrapper.find('[data-testid="tab-bulk"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/admin/requests/new')
    expect(router.currentRoute.value.query.tab).toBe('bulk')
    expect(wrapper.find('[data-testid="tab-bulk"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.find('[data-testid="bulk-country"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-legalName"]').exists()).toBe(false)
  })

  it('opens on the bulk tab when the tab query param says so', async () => {
    const wrapper = await mountForm('/admin/requests/new?tab=bulk')

    expect(wrapper.find('[data-testid="tab-bulk"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.find('[data-testid="bulk-country"]').exists()).toBe(true)
  })

  it('redirects the old bulk-upload route to the bulk tab of this screen', async () => {
    router.push('/admin/requests/new/bulk')
    await router.isReady()

    expect(router.currentRoute.value.path).toBe('/admin/requests/new')
    expect(router.currentRoute.value.query.tab).toBe('bulk')
  })

  it('asks for the KvK number while the Netherlands is selected', async () => {
    const wrapper = await mountForm()

    expect(wrapper.text()).toContain('KvK number')
  })

  it('switches to the German register identifier fields with the country', async () => {
    const wrapper = await mountForm()

    await wrapper.find('[data-testid="field-country"]').setValue('DE')

    const text = wrapper.text()
    expect(text).toContain('Register court')
    expect(text).toContain('Register type')
    expect(text).toContain('Register number')
    expect(text).not.toContain('KvK number')
  })

  /**
   * An unchosen court select shows a prompt to choose, never a court name: a court name in the empty
   * select reads as a court already chosen, while the request still goes out without one.
   */
  it('prompts to choose a register court in every locale, rather than showing a court', async () => {
    const wrapper = await mountForm()
    await wrapper.find('[data-testid="field-country"]').setValue('DE')

    const shown = new Map<string, string>()
    for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
      i18n.global.locale.value = locale
      await flushPromises()
      shown.set(locale, wrapper.get('[data-testid="field-registerCourt"]').text())
    }

    expect(Object.fromEntries(shown)).toEqual({
      'en-GB': '— Select register court —',
      'nl-NL': '— Kies registergericht —',
      'de-DE': '— Registergericht wählen —',
    })
  })

  it('Submit is reachable with every required field empty (COMP-792); a press produces errors and a summary', async () => {
    const create = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
    const wrapper = await mountForm()

    expect(wrapper.find('[data-testid="submit"]').attributes('disabled')).toBeUndefined()
    // Subtle tier: markers on every required-but-empty field before any press.
    expect(wrapper.find('[data-testid="required-legalName"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="required-kvkNumber"]').exists()).toBe(true)

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    // Loud tier: a failed press, no POST, and a summary naming every gap.
    expect(create).not.toHaveBeenCalled()
    const summary = wrapper.get('[data-testid="validation-summary"]')
    expect(summary.text()).toContain('Organisation name')

    await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')

    expect(wrapper.find('[data-testid="required-legalName"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="submit"]').attributes('disabled')).toBeUndefined()
  })

  it('rejects a domain-less applicant email with an inline message, and a press posts nothing', async () => {
    const create = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
    const wrapper = await mountForm()

    await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel')

    expect(wrapper.find('[data-testid="error-applicantEmail"]').exists()).toBe(true)
    // Submit stays reachable — the shape error is what refuses the press, not a disabled control.
    expect(wrapper.find('[data-testid="submit"]').attributes('disabled')).toBeUndefined()

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()
    expect(create).not.toHaveBeenCalled()

    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')

    expect(wrapper.find('[data-testid="error-applicantEmail"]').exists()).toBe(false)

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    expect(create).toHaveBeenCalled()
  })

  it('a blank applicant email is required-but-empty, so a press posts nothing even though every other field is filled', async () => {
    const create = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
    const wrapper = await mountForm()

    await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    // applicantEmail left blank on purpose.

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    expect(create).not.toHaveBeenCalled()
  })

  it('creates the request through the seam and returns to the list', async () => {
    const wrapper = await mountForm()
    await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    const listed = await onboardingDataSource.listOnboardingRequests()
    expect(listed.some((request) => request.legalName === 'Nieuwe Handel B.V.')).toBe(true)
    expect(router.currentRoute.value.path).toBe('/admin/requests')
  })

  async function fillNlForm(wrapper: Awaited<ReturnType<typeof mountForm>>) {
    await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')
  }

  it('a 201 carrying a duplicate warning shows the warning and stays on the form', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockResolvedValueOnce({
      id: '11111111-1111-1111-1111-111111111111',
      warning: {
        message: 'Another request is open for this KvK',
        key: 'onboarding.request.duplicateInProgress',
        params: { identifier: '12345678' },
      },
    })
    const wrapper = await mountForm()
    await fillNlForm(wrapper)

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    const warning = wrapper.get('[data-testid="submit-warning"]').text()
    expect(warning).toContain('An onboarding request with KvK number 12345678 is already in progress.')
    expect(warning).not.toContain('Nieuwe Handel B.V.')
    expect(router.currentRoute.value.path).toBe('/admin/requests/new')
  })

  it('a 400 on identifiers shows on the KvK field, not in the submit-error banner', async () => {
    // The api layer has already rewritten `identifiers` to the country's identifier input.
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
      new ValidationError('Validation failed', [
        {
          checkId: 'kvkNumber',
          message: 'at least one identifier is required',
          messageKey: 'onboarding.validation.identifiers.notEmpty',
        },
      ]),
    )
    const wrapper = await mountForm()
    await fillNlForm(wrapper)

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="error-kvkNumber"]').text()).toContain(
      'must name at least one identifier',
    )
    expect(wrapper.find('[data-testid="submit-error"]').exists()).toBe(false)
    expect(router.currentRoute.value.path).toBe('/admin/requests/new')
  })

  it('a 400 on identifiers shows on the register number field for a German request', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
      new ValidationError('Validation failed', [
        {
          checkId: 'registerNumber',
          message: 'at least one identifier is required',
          messageKey: 'onboarding.validation.identifiers.notEmpty',
        },
      ]),
    )
    const wrapper = await mountForm()
    await wrapper.find('[data-testid="field-country"]').setValue('DE')
    await wrapper.find('[data-testid="field-legalName"]').setValue('Hamburger Hafen GmbH')
    // The court is a closed choice: open the PrimeVue Select and pick by mousedown.
    await wrapper.get('[data-testid="field-registerCourt"]').trigger('click')
    await flushPromises()
    const hamburg = Array.from(document.body.querySelectorAll('li.p-select-option')).find(
      (o) => o.textContent?.trim() === 'Amtsgericht Hamburg',
    )!
    await new DOMWrapper(hamburg).trigger('mousedown')
    await flushPromises()
    await wrapper.find('[data-testid="field-registerType"]').setValue('HRB')
    await wrapper.find('[data-testid="field-registerNumber"]').setValue('71145')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="error-registerNumber"]').text()).toContain(
      'must name at least one identifier',
    )
    expect(wrapper.find('[data-testid="submit-error"]').exists()).toBe(false)
  })

  it('has a hard length cap on the legal name field', async () => {
    const wrapper = await mountForm()

    expect(wrapper.find('[data-testid="field-legalName"]').attributes('maxlength')).toBe(
      String(LEGAL_NAME_MAX_LENGTH),
    )
  })

  it('rejects an over-cap legal name with an inline message, reachable Submit still posts nothing', async () => {
    const create = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
    const wrapper = await mountForm()

    await wrapper.find('[data-testid="field-legalName"]').setValue('A'.repeat(LEGAL_NAME_MAX_LENGTH + 1))
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')

    expect(wrapper.get('[data-testid="error-legalName"]').text()).toContain(
      String(LEGAL_NAME_MAX_LENGTH),
    )
    expect(wrapper.find('[data-testid="submit"]').attributes('disabled')).toBeUndefined()

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    expect(create).not.toHaveBeenCalled()
  })

  it('renders the over-cap legal-name message per locale', async () => {
    const wrapper = await mountForm()
    await wrapper.find('[data-testid="field-legalName"]').setValue('A'.repeat(LEGAL_NAME_MAX_LENGTH + 1))

    const messages = new Map<string, string>()
    for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
      i18n.global.locale.value = locale
      await flushPromises()
      messages.set(locale, wrapper.get('[data-testid="error-legalName"]').text())
    }

    expect(messages.get('en-GB')).toContain('at most')
    expect(messages.get('nl-NL')).toContain('maximaal')
    expect(messages.get('de-DE')).toContain('höchstens')
  })

  it('falls back to a translated message when the failure carries no detail', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
      new TypeError('fetch failed'),
    )
    const wrapper = await mountForm()
    await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
    await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
    await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="submit-error"]').text()).toContain(
      'The request could not be submitted. Please try again.',
    )
  })
})
