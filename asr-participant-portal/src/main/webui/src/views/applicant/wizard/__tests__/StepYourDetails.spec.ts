import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

import { routes } from '@/router'
import { i18n } from '@/i18n'
import { onboardingDataSource, type OnboardingRequest } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { useAuthStore } from '@/stores/auth'
import { useToasts } from '@/composables/useToasts'
import * as wire from '@/data/mock/wire'
import { ctnOnboarding } from '@/data/ctnOnboarding'

/**
 * Request wizard Step 1 "Bedrijfsgegevens" as designed with the business-register lookup: the KvK (NL) or KBO (BE)
 * is asked when the step opens, its answer fills a card above the form, and the registered address is one search
 * field. One `describe` per group of acceptance lines; the copy is the real nl-NL copy.
 *
 * The lookup only runs in a mock build (`VITE_DATA_SOURCE=mock`) for now, answering after 1200 ms with the outcome
 * the `?kvk=<state>` query asks for. These tests stub that env and drive the clock.
 */

const REQUEST_ID = '5a1e0c3d-0000-4000-8000-000000000300'
const LOOKUP_MS = 1200
const ACCOUNT_EMAIL = 'anneke@acme.example'
const INTAKE_NAME = 'Acme Logistics B.V.'

const applyPath = (extra = '') => `/my-requests/apply?requestId=${REQUEST_ID}${extra}`

type Country = 'NL' | 'BE' | 'DE'

function identifierFor(country: Country): NonNullable<OnboardingRequest['identifiers']>[number] {
  if (country === 'BE') {
    return wire.identifier({
      validationStatus: 'Pending',
      id: 'kbo-1',
      label: 'KBO 0724456772',
      identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0724456772' },
    })
  }
  if (country === 'DE') {
    return wire.identifier({
      validationStatus: 'Pending',
      id: 'euid-1',
      label: 'EUID DED2601V.HRB12345',
      identifierUri: { scheme: { value: 'urn:bdi:legal-id:euid' }, value: 'DED2601V.HRB12345' },
    })
  }
  return wire.identifier({
    validationStatus: 'Pending',
    id: 'kvk-1',
    label: 'KvK 68750110',
    identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
  })
}

/** A request still being filled in: the name given at intake, the representative, no address yet. */
function requestFor(country: Country, overrides: Partial<OnboardingRequest> = {}): OnboardingRequest {
  return wire.onboardingRequest({
    createdAt: '2026-12-01T09:00:00Z',
    id: REQUEST_ID,
    status: 'InProgress',
    legalName: INTAKE_NAME,
    applicantName: 'Anneke de Vries',
    applicantEmail: ACCOUNT_EMAIL,
    representativePhone: '+31 6 1234 5678',
    intakeCountry: country,
    identifiers: [identifierFor(country)],
    ...overrides,
  })
}

let router: Router

function seedUser(): void {
  const auth = useAuthStore()
  auth.user = { name: 'Anneke de Vries', email: ACCOUNT_EMAIL, roles: [] }
  auth.status = 'authenticated'
}

/**
 * Opens Step 1 for a `country` request. `kvk` is the register's answer (`?kvk=`), absent meaning found. With
 * `settle`, the clock runs past the lookup so the answer is in; without, the step is caught while it checks.
 */
async function openStep1(
  country: Country,
  { kvk, settle = true, request = {} }: { kvk?: string; settle?: boolean; request?: Partial<OnboardingRequest> } = {},
): Promise<VueWrapper> {
  vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(requestFor(country, request))
  await router.push(applyPath(kvk ? `&kvk=${kvk}` : ''))
  await router.isReady()
  const wrapper = mount(
    { template: '<router-view />' },
    { attachTo: document.body, global: { plugins: [router, i18n, createPinia(), PrimeVue] } },
  )
  seedUser()
  await flushPromises()
  if (settle) await settleLookup()
  return wrapper
}

async function settleLookup(): Promise<void> {
  await vi.advanceTimersByTimeAsync(LOOKUP_MS)
  await flushPromises()
}

/** The address search waits 150 ms after the last key. */
async function searchAddress(wrapper: VueWrapper, query: string): Promise<void> {
  await wrapper.get('[data-testid="field-address"]').setValue(query)
  await vi.advanceTimersByTimeAsync(200)
  await flushPromises()
}

const listedAddresses = (): string[] =>
  [...document.body.querySelectorAll('[role="option"]')].map(
    (option) => option.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  )

async function pickListedAddress(index: number): Promise<void> {
  const options = document.body.querySelectorAll<HTMLElement>('[role="option"]')
  options[index]!.click()
  await flushPromises()
}

/** Fills the address by picking the first address a search for `query` lists. */
async function pickListedAddressFor(wrapper: VueWrapper, query: string): Promise<void> {
  await searchAddress(wrapper, query)
  await pickListedAddress(0)
}

const step1 = (wrapper: VueWrapper) => wrapper.get('[data-testid="step-your-details"]')
const card = (wrapper: VueWrapper) => wrapper.get('[data-testid="register-lookup"]')
const inputValue = (wrapper: VueWrapper, testid: string) =>
  (wrapper.get(`[data-testid="${testid}"]`).element as HTMLInputElement).value

/** The form field holding `el`: FormField wraps its label, control, hint and error together. */
function fieldOf(el: Pick<DOMWrapper<Element>, 'element'>): HTMLElement {
  const field = el.element.closest('label, div.flex-col')
  expect(field, 'the control sits in a form field').not.toBeNull()
  return field as HTMLElement
}

const toastMessages = () => useToasts().toasts.map((toast) => `${toast.kind}: ${toast.message}`)

async function pressNext(wrapper: VueWrapper): Promise<void> {
  await wrapper.get('[data-testid="step-your-details"] [data-testid="wizard-next"]').trigger('click')
  await flushPromises()
}

const onStep2 = (wrapper: VueWrapper) => wrapper.get('[data-testid="step-verification"]').isVisible()

describe('Request wizard Step 1 "Bedrijfsgegevens" with the register lookup', () => {
  enableAutoUnmount(afterEach)

  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    localStorage.clear()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'nl-NL'
    vi.restoreAllMocks()
    vi.stubEnv('VITE_DATA_SOURCE', 'mock')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
  })

  afterEach(() => {
    const { toasts, dismiss } = useToasts()
    for (const toast of [...toasts]) dismiss(toast.id)
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    i18n.global.locale.value = 'en-GB'
  })

  describe('KvK lookup', () => {
    it('AC1: runs the lookup when Step 1 opens, shows it is checking, and keeps the register fields read-only', async () => {
      const wrapper = await openStep1('NL', { settle: false })

      expect(card(wrapper).attributes('data-state')).toBe('checking')
      expect(toastMessages()).toEqual(['loading: Controleren bij de KvK…'])
      // The register's own fields are no inputs: the legal name waits as a skeleton. The card's inputs are the
      // applicant's: the address (which they may change), the trading name and the website.
      expect(
        card(wrapper)
          .findAll('input, textarea, select')
          .map((el) => el.attributes('data-testid')),
      ).toEqual(['field-address', 'field-trading-name', 'field-website'])
      expect(card(wrapper).get('[data-testid="register-legal-name"]').attributes('data-tone')).toBe('loading')
      expect(card(wrapper).get('[data-testid="register-legal-name"]').text()).toBe('')
      expect(step1(wrapper).find('[data-testid="field-legal-name"]').exists()).toBe(false)
      // Asking again is not offered while it is still asking.
      expect(card(wrapper).get('[data-testid="register-lookup-refetch"]').attributes('disabled')).toBeDefined()

      // A lookup still running keeps the applicant on Step 1.
      await pickListedAddressFor(wrapper, '3011AD 40')
      await pressNext(wrapper)
      expect(onStep2(wrapper)).toBe(false)

      await settleLookup()
      expect(card(wrapper).attributes('data-state')).toBe('found')
    })

    it('AC2: a found number shows the KvK number and the "Statutaire naam", checked with the KvK, and fills in the one address field', async () => {
      const wrapper = await openStep1('NL')

      expect(card(wrapper).attributes('data-state')).toBe('found')
      expect(card(wrapper).get('h2').text()).toBe('Bedrijfsgegevens')

      const number = card(wrapper).get('[data-testid="register-lookup-number"]')
      expect(fieldOf(number).textContent).toContain('KvK-nummer')
      expect(number.text()).toBe('68750110')
      expect(number.attributes('data-tone')).toBe('positive')
      expect(fieldOf(number).textContent).toContain('Gecontroleerd bij de KvK')

      const legalName = card(wrapper).get('[data-testid="register-legal-name"]')
      expect(fieldOf(legalName).textContent).toContain('Statutaire naam')
      expect(legalName.text()).toBe('Rotterdam Trade B.V.')
      expect(legalName.attributes('data-tone')).toBe('positive')

      // One address: the register's, filled into the address field the applicant can still change.
      expect(card(wrapper).find('[data-testid="register-address"]').exists()).toBe(false)
      const address = step1(wrapper).get<HTMLInputElement>('[data-testid="field-address"]')
      expect(address.element.value).toBe('Wilhelminakade 909, 3072 AP Rotterdam')
      expect(address.element.readOnly).toBe(false)

      // The checking pill turns into the answer.
      expect(toastMessages()).toEqual(['success: Gecontroleerd bij de KvK'])
    })

    it('AC3: the legal name from the register cannot be changed, and is what Step 1 saves', async () => {
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
      const wrapper = await openStep1('NL')

      expect(step1(wrapper).find('[data-testid="field-legal-name"]').exists()).toBe(false)
      const legalName = card(wrapper).get('[data-testid="register-legal-name"]')
      expect(legalName.element.tagName).not.toBe('INPUT')
      expect(legalName.element.querySelector('input')).toBeNull()

      // Changing the trading name leaves the legal name as the register has it.
      await wrapper.get('[data-testid="field-trading-name"]').setValue('Acme Rotterdam')
      expect(legalName.text()).toBe('Rotterdam Trade B.V.')

      await pressNext(wrapper)
      expect(put).toHaveBeenCalledTimes(1)
      expect((put.mock.calls[0]![1].request as Record<string, unknown>).legalName).toBe('Rotterdam Trade B.V.')
    })

    it.each([
      [
        'wrong-format',
        'Dit is geen geldig KvK-nummer. Annuleer de aanvraag en vraag opnieuw aan met het juiste nummer.',
        'Geen geldig KvK-nummer',
      ],
      [
        'not-found',
        'Dit nummer staat niet bij de KvK. Annuleer de aanvraag en vraag opnieuw aan met het juiste nummer.',
        'Niet gevonden bij de KvK',
      ],
      [
        'inactive',
        'Deze organisatie staat niet meer actief ingeschreven bij de KvK. Alleen actieve organisaties kunnen zich registreren.',
        'Niet actief bij de KvK',
      ],
    ])('AC4: %s shows its own message and the applicant cannot go on', async (state, message, toast) => {
      const wrapper = await openStep1('NL', { kvk: state })

      expect(card(wrapper).attributes('data-state')).toBe(state)
      expect(card(wrapper).get('[data-testid="error-register-lookup"]').text()).toBe(message)
      const number = card(wrapper).get('[data-testid="register-lookup-number"]')
      expect(number.attributes('aria-invalid')).toBe('true')
      expect(number.attributes('aria-describedby')).toBe('register-lookup-error')
      expect(card(wrapper).text()).not.toContain('Gecontroleerd bij de KvK')
      expect(toastMessages()).toEqual([`error: ${toast}`])

      // Everything else is filled in, and still Next keeps the applicant here, on the register's answer.
      await pickListedAddressFor(wrapper, '3011AD 40')
      await pressNext(wrapper)
      expect(onStep2(wrapper)).toBe(false)
      expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
      expect(document.activeElement).toBe(number.element)
    })

    it('AC4: the three refusals each have a message of their own', async () => {
      const messages = new Set<string>()
      for (const state of ['wrong-format', 'not-found', 'inactive']) {
        const wrapper = await openStep1('NL', { kvk: state })
        messages.add(card(wrapper).get('[data-testid="error-register-lookup"]').text())
        wrapper.unmount()
      }
      expect(messages.size).toBe(3)
    })

    it('AC5: with the KvK down the applicant types the details by hand and still goes on, with no "checked" mark', async () => {
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })

      expect(card(wrapper).attributes('data-state')).toBe('unavailable')
      expect(toastMessages()).toEqual(['error: KvK niet bereikbaar'])
      // The number and the legal name become fields, marked as not checked.
      const number = card(wrapper).get('[data-testid="field-kvkNumber"]')
      expect((number.element as HTMLInputElement).value).toBe('68750110')
      expect(fieldOf(number).textContent).toContain(
        'De KvK is nu niet bereikbaar. Vul de gegevens zelf in; de registerbeheerder controleert ze later.',
      )
      const legalName = card(wrapper).get('[data-testid="field-legal-name"]')
      expect(legalName.element.tagName).toBe('INPUT')
      expect(fieldOf(legalName).textContent).toContain('Nog niet gecontroleerd')
      // No "checked" mark anywhere.
      expect(wrapper.text()).not.toContain('Gecontroleerd bij de KvK')
      expect(card(wrapper).find('[data-tone="positive"]').exists()).toBe(false)

      await legalName.setValue('Acme Logistics Holding B.V.')
      await pickListedAddressFor(wrapper, '3011AD 40')
      await pressNext(wrapper)

      expect(onStep2(wrapper)).toBe(true)
      const saved = put.mock.calls[0]![1].request as Record<string, unknown>
      expect(saved.legalName).toBe('Acme Logistics Holding B.V.')
      expect(saved.street).toBe('Coolsingel')
    })

    it('AC6: "↻ Gegevens opnieuw ophalen" runs the lookup again, saying it is busy and then done', async () => {
      const wrapper = await openStep1('NL')
      const button = card(wrapper).get('[data-testid="register-lookup-refetch"]')
      expect(button.text()).toBe('↻ Gegevens opnieuw ophalen')

      await button.trigger('click')
      await flushPromises()

      expect(card(wrapper).attributes('data-state')).toBe('checking')
      expect(button.text()).toBe('↻ Bezig met ophalen…')
      expect(button.attributes('disabled')).toBeDefined()
      expect(toastMessages()).toEqual(['loading: Gegevens worden opgehaald uit het register…'])

      await settleLookup()

      expect(card(wrapper).attributes('data-state')).toBe('found')
      expect(card(wrapper).get('[data-testid="register-legal-name"]').text()).toBe('Rotterdam Trade B.V.')
      expect(button.text()).toBe('↻ Gegevens opnieuw ophalen')
      expect(button.attributes('disabled')).toBeUndefined()
      expect(toastMessages()).toEqual(['success: Gegevens opnieuw opgehaald uit het register.'])
    })

    it('AC6: asking again while the register is down says it is down', async () => {
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })

      await card(wrapper).get('[data-testid="register-lookup-refetch"]').trigger('click')
      await flushPromises()
      expect(toastMessages()).toEqual(['loading: Gegevens worden opgehaald uit het register…'])

      await settleLookup()
      expect(toastMessages()).toEqual(['error: Het register is nu niet bereikbaar. Probeer het later opnieuw.'])
      expect(card(wrapper).attributes('data-state')).toBe('unavailable')
    })
  })

  describe('Address', () => {
    it('AC7: "Geregistreerd adres" is one search field, prefilled with the register address once the company is found', async () => {
      const wrapper = await openStep1('NL')

      const field = step1(wrapper).get('[data-testid="field-address"]')
      expect(field.element.tagName).toBe('INPUT')
      expect(field.attributes('role')).toBe('combobox')
      expect(field.attributes('aria-label')).toBe('Geregistreerd adres')
      expect(fieldOf(field).textContent).toContain('Geregistreerd adres')
      expect(field.attributes('placeholder')).toBe('Zoek op postcode en huisnummer of straat')
      expect(inputValue(wrapper, 'field-address')).toBe('Wilhelminakade 909, 3072 AP Rotterdam')
      // One field: the separate parts are not on the page.
      for (const part of ['street', 'house-number', 'addition', 'postal-code', 'city']) {
        expect(step1(wrapper).find(`[data-testid="field-${part}"]`).exists()).toBe(false)
      }
    })

    it('AC7: stays empty while the register has not found the company', async () => {
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })
      expect(inputValue(wrapper, 'field-address')).toBe('')
    })

    it('AC8: a postcode and house number lists the matching addresses; picking one fills the field', async () => {
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })

      await searchAddress(wrapper, '3011AD 40')
      expect(listedAddresses()).toEqual(['Coolsingel 40 3011 AD Rotterdam', 'Coolsingel 40 A 3011 AD Rotterdam'])

      await pickListedAddress(1)

      expect(inputValue(wrapper, 'field-address')).toBe('Coolsingel 40 A, 3011 AD Rotterdam')
      await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme Logistics Holding B.V.')
      await pressNext(wrapper)
      expect(put.mock.calls[0]![1].request).toMatchObject({
        street: 'Coolsingel',
        houseNumber: '40',
        addition: 'A',
        postalCode: '3011 AD',
        city: 'Rotterdam',
      })
    })

    it('AC8: a street lists the matching addresses', async () => {
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })

      await searchAddress(wrapper, 'Wilhelmina')

      expect(listedAddresses()).toEqual([
        'Wilhelminakade 909 3072 AP Rotterdam',
        'Wilhelminakade 1 3072 AP Rotterdam',
        'Wilhelminaplein 25 3072 DE Rotterdam',
      ])
      await pickListedAddress(2)
      expect(inputValue(wrapper, 'field-address')).toBe('Wilhelminaplein 25, 3072 DE Rotterdam')
    })

    it('AC9: a search that finds nothing opens street, house number + addition, postcode and city; picking a result closes them', async () => {
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })
      expect(step1(wrapper).find('[data-testid="manual-address"]').exists()).toBe(false)

      await searchAddress(wrapper, 'Onvindbare Laan 999')

      const manual = step1(wrapper).get('[data-testid="manual-address"]')
      expect(listedAddresses()).toEqual([])
      const labelOf = (testid: string) => fieldOf(manual.get(`[data-testid="${testid}"]`)).textContent
      expect(labelOf('field-street')).toContain('Straat')
      expect(labelOf('field-house-number')).toContain('Huisnummer')
      expect(labelOf('field-addition')).toContain('Toevoeging')
      expect(labelOf('field-addition')).toContain('(optioneel)')
      expect(labelOf('field-postal-code')).toContain('Postcode')
      expect(labelOf('field-city')).toContain('Plaats')
      for (const required of ['field-street', 'field-house-number', 'field-postal-code', 'field-city']) {
        expect(manual.get(`[data-testid="${required}"]`).attributes('aria-required')).toBe('true')
      }
      expect(manual.get('[data-testid="field-addition"]').attributes('aria-required')).toBeUndefined()
      // House number and addition share one row.
      const numberRow = manual.get('[data-testid="field-house-number"]').element.closest('div.grid')
      expect(numberRow?.querySelector('[data-testid="field-addition"]')).not.toBeNull()

      await searchAddress(wrapper, '3011AD 40')
      await pickListedAddress(0)

      expect(step1(wrapper).find('[data-testid="manual-address"]').exists()).toBe(false)
      expect(inputValue(wrapper, 'field-address')).toBe('Coolsingel 40, 3011 AD Rotterdam')
    })

    it('AC9: what is typed in the separate fields is saved', async () => {
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })
      await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme Logistics Holding B.V.')

      await searchAddress(wrapper, 'Nieuwe Haven 12')
      await wrapper.get('[data-testid="field-street"]').setValue('Nieuwe Haven')
      await wrapper.get('[data-testid="field-house-number"]').setValue('12')
      await wrapper.get('[data-testid="field-addition"]').setValue('B')
      await wrapper.get('[data-testid="field-postal-code"]').setValue('3011 AB')
      await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
      await pressNext(wrapper)

      expect(onStep2(wrapper)).toBe(true)
      expect(put.mock.calls[0]![1].request).toMatchObject({
        street: 'Nieuwe Haven',
        houseNumber: '12',
        addition: 'B',
        postalCode: '3011 AB',
        city: 'Rotterdam',
      })
    })

    it.each<Country>(['NL', 'BE', 'DE'])('AC10: %s has no "Land" field', async (country) => {
      const wrapper = await openStep1(country)

      expect(step1(wrapper).find('[data-testid="field-country"]').exists()).toBe(false)
      const labels = step1(wrapper)
        .findAll('label, span')
        .map((el) => el.text().trim())
      expect(labels).not.toContain('Land')
    })
  })

  describe('Organisation', () => {
    it('AC11: Website and Handelsnaam are optional; the trading name is free text apart from the legal name', async () => {
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
      const wrapper = await openStep1('NL')

      const website = step1(wrapper).get('[data-testid="field-website"]')
      expect(fieldOf(website).textContent).toContain('Website')
      expect(fieldOf(website).textContent).toContain('(optioneel)')
      expect(website.attributes('aria-required')).toBeUndefined()

      const tradingName = step1(wrapper).get('[data-testid="field-trading-name"]')
      expect(fieldOf(tradingName).textContent).toContain('Handelsnaam')
      expect(fieldOf(tradingName).textContent).toContain('(optioneel)')
      expect(tradingName.element.tagName).toBe('INPUT')
      expect(tradingName.attributes('aria-required')).toBeUndefined()
      // The name given at intake is the trading name; the legal name is the register's, in a field of its own.
      expect(inputValue(wrapper, 'field-trading-name')).toBe(INTAKE_NAME)
      expect(card(wrapper).get('[data-testid="register-legal-name"]').text()).toBe('Rotterdam Trade B.V.')

      await tradingName.setValue('Iets heel anders')
      expect(card(wrapper).get('[data-testid="register-legal-name"]').text()).toBe('Rotterdam Trade B.V.')

      // Both left empty, the applicant still goes on.
      await website.setValue('')
      await tradingName.setValue('')
      await pressNext(wrapper)
      expect(onStep2(wrapper)).toBe(true)
      expect((put.mock.calls[0]![1].request as Record<string, unknown>).website).toBeUndefined()
    })
  })

  describe('Contact person', () => {
    it('AC12: is headed "Uw gegevens" with the line "Dit is de persoon die de aanvraag indient."', async () => {
      const wrapper = await openStep1('NL')

      const heading = step1(wrapper)
        .findAll('h2')
        .find((h2) => h2.text() === 'Uw gegevens')
      expect(heading).toBeDefined()
      expect(heading!.element.nextElementSibling?.textContent?.trim()).toBe(
        'Dit is de persoon die de aanvraag indient.',
      )
    })

    it('AC13: has the account email read-only, full name, optional "Functie" and phone number', async () => {
      const wrapper = await openStep1('NL')

      const email = step1(wrapper).get('[data-testid="field-contact-email"]')
      expect(fieldOf(email).textContent).toContain('Contact-e-mailadres')
      expect(email.text()).toBe(ACCOUNT_EMAIL)
      expect(email.element.tagName).not.toBe('INPUT')
      expect(email.element.querySelector('input')).toBeNull()

      const name = step1(wrapper).get('[data-testid="field-representative-name"]')
      expect(fieldOf(name).textContent).toContain('Volledige naam')
      expect(name.attributes('aria-required')).toBe('true')
      expect(inputValue(wrapper, 'field-representative-name')).toBe('Anneke de Vries')

      const role = step1(wrapper).get('[data-testid="field-representative-role"]')
      expect(fieldOf(role).textContent).toContain('Functie')
      expect(fieldOf(role).textContent).toContain('(optioneel)')
      expect(role.attributes('aria-required')).toBeUndefined()

      const phone = step1(wrapper).get('[data-testid="field-representative-phone"]')
      expect(fieldOf(phone).textContent).toContain('Telefoonnummer')
      expect(fieldOf(phone).textContent).not.toContain('(optioneel)')
      expect(phone.attributes('type')).toBe('tel')
      expect(phone.attributes('aria-required')).toBe('true')
      expect(inputValue(wrapper, 'field-representative-phone')).toBe('+31 6 1234 5678')
    })
  })

  describe('Documents', () => {
    it.each<[Country, string]>([
      ['NL', 'unavailable'],
      ['BE', 'unavailable'],
    ])('AC14: %s with the register down asks the organisation documents in Step 1, after the form', async (country, kvk) => {
      const wrapper = await openStep1(country, { kvk })

      const documents = step1(wrapper).get('[data-testid="organisation-documents"]')
      expect(documents.isVisible()).toBe(true)
      const lastField = step1(wrapper).get('[data-testid="field-representative-phone"]').element
      expect(lastField.compareDocumentPosition(documents.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('AC14: Germany, with no register to ask, asks the organisation documents in Step 1, after the form', async () => {
      const wrapper = await openStep1('DE')

      expect(step1(wrapper).find('[data-testid="register-lookup"]').exists()).toBe(false)
      const documents = step1(wrapper).get('[data-testid="organisation-documents"]')
      expect(documents.isVisible()).toBe(true)
      const lastField = step1(wrapper).get('[data-testid="field-representative-phone"]').element
      expect(lastField.compareDocumentPosition(documents.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it.each<Country>(['NL', 'BE'])('AC15: %s with a good register result asks no documents in Step 1', async (country) => {
      const wrapper = await openStep1(country)

      expect(card(wrapper).attributes('data-state')).toBe('found')
      expect(step1(wrapper).find('[data-testid="organisation-documents"]').exists()).toBe(false)
    })
  })

  describe('Per country', () => {
    it('AC16: NL asks the KvK', async () => {
      const wrapper = await openStep1('NL')

      expect(card(wrapper).get('h2').text()).toBe('Bedrijfsgegevens')
      expect(card(wrapper).text()).toContain('Gecontroleerd bij de KvK')
      expect(card(wrapper).text()).not.toContain('KBO')
    })

    it('AC16: BE asks the KBO, and writes the enterprise number as the KBO does', async () => {
      const wrapper = await openStep1('BE', { settle: false })
      expect(toastMessages()).toEqual(['loading: Controleren bij de KBO…'])
      await settleLookup()

      expect(card(wrapper).get('h2').text()).toBe('Bedrijfsgegevens')
      expect(card(wrapper).get('[data-testid="register-lookup-number"]').text()).toBe('0724.456.772')
      expect(card(wrapper).text()).toContain('Gecontroleerd bij de KBO')
      expect(card(wrapper).get('[data-testid="register-legal-name"]').text()).toBe('Scheldt Freight NV')
      expect(step1(wrapper).get<HTMLInputElement>('[data-testid="field-address"]').element.value).toBe(
        'Noorderlaan 147 bus 3, 2030 Antwerpen',
      )
      expect(card(wrapper).text()).not.toContain('KvK')
    })

    it('AC16: DE has no lookup; the applicant types the legal name', async () => {
      const wrapper = await openStep1('DE', { settle: false })

      expect(step1(wrapper).find('[data-testid="register-lookup"]').exists()).toBe(false)
      expect(toastMessages()).toEqual([])
      await settleLookup()
      expect(toastMessages()).toEqual([])

      const legalName = step1(wrapper).get('[data-testid="field-legal-name"]')
      expect(legalName.element.tagName).toBe('INPUT')
      expect(fieldOf(legalName).textContent).toContain('Geregistreerde naam')
      expect(legalName.attributes('aria-required')).toBe('true')
      await legalName.setValue('Hanse Spedition GmbH')
      expect(inputValue(wrapper, 'field-legal-name')).toBe('Hanse Spedition GmbH')
      // The register number is typed too, in Germany's parts.
      expect(step1(wrapper).find('[data-testid="field-registerNumber"]').exists()).toBe(true)
    })
  })

  describe('Page', () => {
    it('AC17: is titled "Uw gegevens" with "Bedrijfsgegevens invoeren" under it', async () => {
      const wrapper = await openStep1('NL')

      expect(wrapper.get('h1').text()).toBe('Uw gegevens')
      const lead = wrapper.get('[data-testid="wizard-step-lead"]')
      expect(lead.text()).toBe('Bedrijfsgegevens invoeren')
      expect(wrapper.get('h1').element.nextElementSibling).toBe(lead.element)
    })

    it('AC18: a field error shows at the field', async () => {
      const wrapper = await openStep1('NL')

      const phone = step1(wrapper).get('[data-testid="field-representative-phone"]')
      await phone.setValue('')
      await phone.trigger('blur')

      const error = step1(wrapper).get('[data-testid="error-representative-phone"]')
      expect(error.text()).toBe('Dit veld is verplicht.')
      expect(phone.attributes('aria-invalid')).toBe('true')
      // In the same field as the input, not in a list elsewhere.
      expect(fieldOf(phone).contains(error.element)).toBe(true)
      expect(step1(wrapper).find('[data-testid="required-summary"]').exists()).toBe(false)

      // Next keeps the applicant here, on that field.
      await pressNext(wrapper)
      expect(onStep2(wrapper)).toBe(false)
      expect(document.activeElement).toBe(phone.element)
    })

    it('AC18: an empty address shows its message at the address field', async () => {
      const wrapper = await openStep1('NL', { kvk: 'unavailable' })

      await pressNext(wrapper)

      const address = step1(wrapper).get('[data-testid="field-address"]')
      const error = step1(wrapper).get('[data-testid="error-address"]')
      expect(error.text()).toBe('Dit veld is verplicht.')
      expect(address.attributes('aria-invalid')).toBe('true')
      expect(fieldOf(address).contains(error.element)).toBe(true)
    })

    it("AC18: a returned request shows the admin's note on Step 1", async () => {
      const note = 'Het KvK-uittreksel is ouder dan drie maanden. Upload een recent uittreksel.'
      const wrapper = await openStep1('NL', {
        request: {
          status: 'SentBack',
          street: 'Wilhelminakade',
          houseNumber: '909',
          postalCode: '3072 AP',
          city: 'Rotterdam',
          lastDecisionNote: note,
        },
      })

      expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
      expect(wrapper.get('[data-testid="sent-back-bar"]').text()).toContain('Teruggestuurd')
      const open = wrapper.get('[data-testid="sent-back-open"]')
      expect(open.text()).toBe('Bericht bekijken')

      await open.trigger('click')
      await flushPromises()

      const modal = document.body.querySelector('[data-testid="sent-back-modal"]')
      expect(modal).not.toBeNull()
      expect(modal!.textContent).toContain('Uw aanvraag is teruggestuurd')
      expect(modal!.textContent).toContain(note)
    })
  })
})
