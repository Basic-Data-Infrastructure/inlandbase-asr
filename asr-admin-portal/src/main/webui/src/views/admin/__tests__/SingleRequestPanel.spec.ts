import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import SingleRequestPanel from '@/views/admin/SingleRequestPanel.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { UpstreamTimeoutError, ValidationError, onboardingDataSource } from '@/data'
import { ctnOnboarding } from '@/data/ctnOnboarding'
import { resetMockOnboardingData } from '@/data/mock'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'

/**
 * The single form creates through the association-admin endpoint (a
 * one-row bulk intake, so the applicant's account is an admin invitation), maps
 * the endpoint's bare field errors back onto the form's inputs, and surfaces
 * the duplicate-open-request warning before leaving.
 */
let pinia: Pinia
let router: Router

async function mountPanel() {
  router.push('/admin/requests/new')
  await router.isReady()
  const wrapper = mount(SingleRequestPanel, {
    attachTo: document.body,
    global: { plugins: [pinia, router, i18n, PrimeVue] },
  })
  await flushPromises()
  return wrapper
}

enableAutoUnmount(afterEach)

/** Opens the PrimeVue court Select and returns its teleported option `<li>`s. */
async function openCourtDropdown(wrapper: VueWrapper) {
  await wrapper.get('[data-testid="field-registerCourt"]').trigger('click')
  await flushPromises()
  return Array.from(document.body.querySelectorAll('li.p-select-option'))
}

/** Picks a court by its label; PrimeVue's Select picks an option on mousedown, not click. */
async function selectCourt(wrapper: VueWrapper, label: string) {
  const options = await openCourtDropdown(wrapper)
  const option = options.find((o) => o.textContent?.trim() === label)
  if (!option) throw new Error(`no court option "${label}"`)
  await new DOMWrapper(option).trigger('mousedown')
  await flushPromises()
}

async function fillAndSubmit(wrapper: Awaited<ReturnType<typeof mountPanel>>) {
  await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
  await wrapper.find('[data-testid="field-kvkNumber"]').setValue('12345678')
  await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
  await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')
  await wrapper.find('[data-testid="submit"]').trigger('submit')
  await flushPromises()
}

/** Fills the form for an organisation in `country`, with that country's identifier fields, and submits it. */
async function fillAndSubmitIn(
  wrapper: Awaited<ReturnType<typeof mountPanel>>,
  country: 'NL' | 'BE' | 'DE',
  kvkNumber = '12345678',
) {
  await wrapper.find('[data-testid="field-country"]').setValue(country)
  if (country === 'NL') await wrapper.find('[data-testid="field-kvkNumber"]').setValue(kvkNumber)
  if (country === 'BE') await wrapper.find('[data-testid="field-enterpriseNumber"]').setValue('0200.065.765')
  if (country === 'DE') {
    await flushPromises()
    await selectCourt(wrapper, 'Amtsgericht München')
    await wrapper.find('[data-testid="field-registerType"]').setValue('HRB')
    await wrapper.find('[data-testid="field-registerNumber"]').setValue('98765')
  }
  await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
  await wrapper.find('[data-testid="field-applicantName"]').setValue('Piet Jansen')
  await wrapper.find('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')
  await wrapper.find('[data-testid="submit"]').trigger('submit')
  await flushPromises()
}

describe('SingleRequestPanel', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  // The admin app's CTN module has no anonymous intake at all, so the admin create is the only path left to assert.
  it('submits through the admin create', async () => {
    const admin = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
    const wrapper = await mountPanel()

    await fillAndSubmit(wrapper)

    expect(admin).toHaveBeenCalledOnce()
    expect(admin.mock.calls[0]![0]).toMatchObject({
      country: 'NL',
      request: { kvkNumber: '12345678', applicantEmail: 'piet@nieuwehandel.example' },
    })
    expect(router.currentRoute.value.path).toBe('/admin/requests')
  })

  it.each(['NL', 'BE', 'DE'] as const)(
    '%s: sends no locale, so the mail follows the organisation country and not the admin portal language',
    async (country) => {
      const admin = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
      const wrapper = await mountPanel()
      await fillAndSubmitIn(wrapper, country)

      expect(admin).toHaveBeenCalledOnce()
      expect(admin.mock.calls[0]![0].country).toBe(country)
      expect(admin.mock.calls[0]![0].request).not.toHaveProperty('locale')
    },
  )

  it('shows an applicantEmail field error under the email field, never as a row address', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
      new ValidationError('Validation failed', [
        {
          checkId: 'applicantEmail',
          message: 'must be a well-formed email address',
          messageKey: 'onboarding.validation.applicantEmail.email',
        },
      ]),
    )
    const wrapper = await mountPanel()

    await fillAndSubmit(wrapper)

    expect(wrapper.get('[data-testid="error-applicantEmail"]').text()).toContain('must be a valid email address')
    expect(wrapper.text()).not.toContain('row[')
    expect(router.currentRoute.value.path).toBe('/admin/requests/new')
  })

  describe('an identifier a participant already holds', () => {
    const KEY = 'onboarding.request.activeParticipantExists'

    it.each([
      ['en-GB', 'NL', 'kvkNumber', '49158372', 'A participant with KvK number 49158372 already exists.'],
      ['en-GB', 'BE', 'enterpriseNumber', '0200.065.765', 'A participant with Enterprise number (Ondernemingsnummer) 0200.065.765 already exists.'],
      ['en-GB', 'DE', 'registerNumber', 'München HRB 98765', 'A participant with register entry München HRB 98765 already exists.'],
      ['nl-NL', 'NL', 'kvkNumber', '49158372', 'Er bestaat al een deelnemer met KvK-nummer 49158372.'],
      ['nl-NL', 'BE', 'enterpriseNumber', '0200.065.765', 'Er bestaat al een deelnemer met Ondernemingsnummer 0200.065.765.'],
      ['nl-NL', 'DE', 'registerNumber', 'München HRB 98765', 'Er bestaat al een deelnemer met registerinschrijving München HRB 98765.'],
      ['de-DE', 'NL', 'kvkNumber', '49158372', 'Ein Teilnehmer mit KvK-Nummer 49158372 existiert bereits.'],
      ['de-DE', 'BE', 'enterpriseNumber', '0200.065.765', 'Ein Teilnehmer mit Unternehmensnummer (Ondernemingsnummer) 0200.065.765 existiert bereits.'],
      ['de-DE', 'DE', 'registerNumber', 'München HRB 98765', 'Ein Teilnehmer mit Registereintrag München HRB 98765 existiert bereits.'],
    ] as const)('%s, %s: words it in the portal language under the identifier field', async (locale, country, field, identifier, expected) => {
      i18n.global.locale.value = locale
      vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
        new ValidationError('Validation failed', [
          {
            checkId: field,
            messageKey: KEY,
            message: `A participant with business register identifier ${identifier} already exists`,
            params: { identifier },
          },
        ]),
      )
      const wrapper = await mountPanel()

      await fillAndSubmitIn(wrapper, country, '49158372')

      expect(wrapper.get(`[data-testid="error-${field}"]`).text()).toBe(expected)
    })
  })

  it('words every violation in the portal language, never the backend English', async () => {
    i18n.global.locale.value = 'nl-NL'
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
      new ValidationError('Validation failed', [
        { checkId: 'kvkNumber', message: 'must be 8 digits', messageKey: 'onboarding.validation.kvkNumber.pattern' },
        { checkId: 'applicantEmail', message: 'some new rule', messageKey: 'onboarding.validation.somethingNew' },
        { checkId: 'somewhereElse', message: 'another new rule' },
      ]),
    )
    const wrapper = await mountPanel()

    await fillAndSubmit(wrapper)

    expect(wrapper.get('[data-testid="error-kvkNumber"]').text()).toBe('moet uit 8 cijfers bestaan')
    expect(wrapper.get('[data-testid="error-applicantEmail"]').text()).toBe('Deze waarde wordt niet geaccepteerd.')
    expect(wrapper.get('[data-testid="submit-error"]').text()).toContain('De aanvraag is niet geaccepteerd.')
    expect(wrapper.text()).not.toMatch(/new rule|must be/)
  })

  it('clears a field error from the previous attempt when the next submit succeeds', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
      new ValidationError('Validation failed', [
        { checkId: 'kvkNumber', message: 'bad KvK', messageKey: 'onboarding.validation.kvkNumber.pattern' },
      ]),
    )
    const wrapper = await mountPanel()

    await fillAndSubmit(wrapper)
    expect(wrapper.get('[data-testid="error-kvkNumber"]').text()).toContain('must be 8 digits')

    await wrapper.find('[data-testid="submit"]').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(false)
    expect(router.currentRoute.value.path).toBe('/admin/requests')
  })

  it('shows the duplicate-open-request warning and waits for the admin before leaving', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      warning: {
        message: 'An onboarding request for KvK 55555555 is already in progress',
        key: 'onboarding.request.duplicateInProgress',
        params: { identifier: '55555555' },
      },
    })
    const wrapper = await mountPanel()

    await fillAndSubmit(wrapper)

    const warning = wrapper.get('[data-testid="submit-warning"]').text()
    expect(warning).toContain('An onboarding request with KvK number 55555555 is already in progress.')
    expect(warning).not.toContain('Echo B.V.')
    expect(router.currentRoute.value.path).toBe('/admin/requests/new')

    await wrapper.get('[data-testid="back-to-queue"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/admin/requests')
  })

  describe('after a successful create the full list is not awaited', () => {
    const createdId = '22222222-2222-4222-8222-222222222222'
    const spies: { mockRestore: () => void }[] = []
    afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()))

    /** A list read that never answers, and a by-id read that returns the created request. */
    function stubSlowListAndFastRow() {
      spies.push(
        vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockReturnValue(new Promise(() => {})),
        vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue({
          id: createdId,
          legalName: 'Nieuwe Handel B.V.',
          status: 'Submitted',
        } as never),
        vi.spyOn(onboardingDataSource, 'getEvaluation').mockResolvedValue(undefined as never),
      )
    }

    it('navigates to the queue while the list call is still pending', async () => {
      stubSlowListAndFastRow()
      vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockResolvedValueOnce({ id: createdId, warning: null })
      const wrapper = await mountPanel()

      await fillAndSubmit(wrapper)

      expect(router.currentRoute.value.path).toBe('/admin/requests')
    })

    it('puts the created request into the store by id while the list call is still pending', async () => {
      stubSlowListAndFastRow()
      vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockResolvedValueOnce({ id: createdId, warning: null })
      const wrapper = await mountPanel()
      await fillAndSubmit(wrapper)

      expect(onboardingDataSource.getOnboardingRequest).toHaveBeenCalledWith(createdId)
      expect(useOnboardingRequestsStore(pinia).requests.map((r) => r.id)).toContain(createdId)
    })

    it('shows the warning without waiting for the list call', async () => {
      stubSlowListAndFastRow()
      vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockResolvedValueOnce({
        id: createdId,
        warning: {
          message: 'An onboarding request for KvK 55555555 is already in progress',
          key: 'onboarding.request.duplicateInProgress',
          params: { identifier: '55555555' },
        },
      })
      const wrapper = await mountPanel()

      await fillAndSubmit(wrapper)

      expect(wrapper.find('[data-testid="submit-warning"]').exists()).toBe(true)
      expect(router.currentRoute.value.path).toBe('/admin/requests/new')
    })
  })

  it('says the request has a warning, in the portal language, where the catalog does not know the key', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      warning: { message: 'Some other soft rule fired', key: 'onboarding.request.somethingElse' },
    })
    const wrapper = await mountPanel()

    await fillAndSubmit(wrapper)

    const warning = wrapper.get('[data-testid="submit-warning"]').text()
    expect(warning).toContain('This request has a warning.')
    expect(warning).not.toContain('Some other soft rule fired')
  })
  it('says the outcome is unknown when the server did not confirm the create in time, in every language', async () => {
    vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin').mockRejectedValueOnce(
      new UpstreamTimeoutError('The backend did not answer in time'),
    )
    const wrapper = await mountPanel()

    await fillAndSubmit(wrapper)

    const expected = {
      'en-GB':
        'The server did not confirm the request in time. It may still have been created: check the requests list before you submit it again.',
      'nl-NL':
        'De server heeft de aanvraag niet op tijd bevestigd. Mogelijk is die toch aangemaakt: controleer de lijst met aanvragen voordat u deze opnieuw indient.',
      'de-DE':
        'Der Server hat den Antrag nicht rechtzeitig bestätigt. Möglicherweise wurde er dennoch erstellt: Prüfen Sie die Antragsliste, bevor Sie ihn erneut einreichen.',
    }
    for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
      i18n.global.locale.value = locale
      await flushPromises()
      expect(wrapper.get('[data-testid="submit-outcome-unknown"]').text(), locale).toBe(expected[locale])
      expect(wrapper.find('[data-testid="submit-warning"]').exists(), locale).toBe(false)
      expect(wrapper.find('[data-testid="submit-error"]').exists(), locale).toBe(false)
      expect(wrapper.text(), locale).not.toContain('asr-service')
    }
    // Nothing confirmed a create, so the form stays put rather than leaving for the queue.
    expect(router.currentRoute.value.path).toBe('/admin/requests/new')
    wrapper.unmount()
  })

  describe('the DE register fields are closed choices', () => {
    it('offers exactly the six register types in a dropdown, with no free-text entry', async () => {
      const wrapper = await mountPanel()
      await wrapper.get('[data-testid="field-country"]').setValue('DE')

      const type = wrapper.get('[data-testid="field-registerType"]')
      expect(type.element.tagName).toBe('SELECT')
      const values = type
        .findAll('option')
        .map((o) => (o.element as HTMLOptionElement).value)
        .filter((v) => v !== '')
      expect(values).toEqual(['HRA', 'HRB', 'GnR', 'PR', 'VR', 'GsR'])
    })

    it('offers a filterable court dropdown with "Amtsgericht ..." labels from the descriptor', async () => {
      const wrapper = await mountPanel()
      await wrapper.get('[data-testid="field-country"]').setValue('DE')
      await flushPromises()

      const control = wrapper.get('[data-testid="field-registerCourt"]')
      expect(control.attributes('role')).toBe('combobox')
      const options = await openCourtDropdown(wrapper)
      expect(options.length).toBeGreaterThan(0)
      for (const option of options) expect(option.textContent).toContain('Amtsgericht')
      expect(document.body.querySelector('input.p-select-filter')).not.toBeNull()
    })

    it('sends the bare court name when "Amtsgericht München" is chosen', async () => {
      const admin = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
      const wrapper = await mountPanel()

      await fillAndSubmitIn(wrapper, 'DE')

      expect(admin).toHaveBeenCalledOnce()
      expect(admin.mock.calls[0]![0]).toMatchObject({
        country: 'DE',
        request: { registerCourt: 'München', registerType: 'HRB', registerNumber: '98765' },
      })
    })

    it('after switching away from DE and back, shows the earlier picks and sends exactly those', async () => {
      const admin = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
      const wrapper = await mountPanel()
      await wrapper.get('[data-testid="field-country"]').setValue('DE')
      await flushPromises()
      await selectCourt(wrapper, 'Amtsgericht München')
      await wrapper.get('[data-testid="field-registerType"]').setValue('HRB')

      await wrapper.get('[data-testid="field-country"]').setValue('NL')
      await wrapper.get('[data-testid="field-country"]').setValue('DE')
      await flushPromises()

      expect(wrapper.get('[data-testid="field-registerCourt"]').text()).toBe('Amtsgericht München')
      expect((wrapper.get('[data-testid="field-registerType"]').element as HTMLSelectElement).value).toBe('HRB')

      await wrapper.get('[data-testid="field-registerNumber"]').setValue('98765')
      await wrapper.get('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
      await wrapper.get('[data-testid="field-applicantName"]').setValue('Piet Jansen')
      await wrapper.get('[data-testid="field-applicantEmail"]').setValue('piet@nieuwehandel.example')
      await wrapper.get('[data-testid="submit"]').trigger('submit')
      await flushPromises()

      expect(admin).toHaveBeenCalledOnce()
      expect(admin.mock.calls[0]![0]).toMatchObject({
        country: 'DE',
        request: { registerCourt: 'München', registerType: 'HRB', registerNumber: '98765' },
      })
    })

    it('sends no DE register fields once the country is switched from DE to NL', async () => {
      const admin = vi.spyOn(ctnOnboarding, 'createOnboardingRequestAsAdmin')
      const wrapper = await mountPanel()
      await wrapper.get('[data-testid="field-country"]').setValue('DE')
      await flushPromises()
      await selectCourt(wrapper, 'Amtsgericht München')
      await wrapper.get('[data-testid="field-registerType"]').setValue('HRB')

      await fillAndSubmitIn(wrapper, 'NL')

      expect(admin).toHaveBeenCalledOnce()
      const intake = admin.mock.calls[0]![0]
      expect(intake.country).toBe('NL')
      expect(intake).not.toHaveProperty('request.registerCourt')
      expect(intake).not.toHaveProperty('request.registerType')
    })

    it('shows an inline error under the court field when the descriptor load fails', async () => {
      vi.spyOn(onboardingDataSource, 'lookupIntakeDescriptor').mockRejectedValueOnce(
        new Error('descriptor unavailable'),
      )
      const wrapper = await mountPanel()
      expect(wrapper.find('[data-testid="register-court-options-error"]').exists()).toBe(false)

      await wrapper.get('[data-testid="field-country"]').setValue('DE')
      await flushPromises()

      const alert = wrapper.get('[data-testid="register-court-options-error"]')
      expect(alert.attributes('role')).toBe('alert')
      expect(alert.text()).toBe('The list of register courts could not be loaded. Please try again.')
    })
  })
})
