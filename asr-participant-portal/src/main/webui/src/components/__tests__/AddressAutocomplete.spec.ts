import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'

import AddressAutocomplete from '@/components/AddressAutocomplete.vue'
import { formatAddress, searchAddresses, type Address } from '@/lib/addressSearch'

/**
 * The one "Registered address" field (portal-shared): the applicant types a postcode and house number, or a street,
 * and picks the address from the list under the field; picking fills the five address parts at once.
 */

const EMPTY: Address = { street: '', houseNumber: '', addition: '', postalCode: '', city: '' }
const SEARCH_DELAY_MS = 150

function mountField(props: Partial<InstanceType<typeof AddressAutocomplete>['$props']> = {}, address = EMPTY) {
  const model = { value: { ...address } }
  const wrapper = mount(AddressAutocomplete, {
    attachTo: document.body,
    props: {
      modelValue: model.value,
      'onUpdate:modelValue': (value: Address) => {
        model.value = value
        void wrapper.setProps({ modelValue: value })
      },
      country: 'NL',
      label: 'Geregistreerd adres',
      testid: 'field-address',
      placeholder: 'Zoek op postcode en huisnummer of straat',
      ...props,
    },
    global: { plugins: [PrimeVue] },
  })
  return { wrapper, model }
}

const input = (wrapper: VueWrapper) => wrapper.get('[data-testid="field-address"]')
const shown = (wrapper: VueWrapper) => (input(wrapper).element as HTMLInputElement).value
const options = () => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')]

async function type(wrapper: VueWrapper, text: string): Promise<void> {
  await input(wrapper).setValue(text)
  await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS + 50)
  await flushPromises()
}

describe('AddressAutocomplete', () => {
  enableAutoUnmount(afterEach)

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is one search field named for a screen reader, with its placeholder', () => {
    const { wrapper } = mountField({ required: true, invalid: true })

    const field = input(wrapper)
    expect(field.element.tagName).toBe('INPUT')
    expect(field.attributes('role')).toBe('combobox')
    expect(field.attributes('aria-label')).toBe('Geregistreerd adres')
    expect(field.attributes('aria-required')).toBe('true')
    expect(field.attributes('aria-invalid')).toBe('true')
    expect(field.attributes('autocomplete')).toBe('off')
    expect(field.attributes('placeholder')).toBe('Zoek op postcode en huisnummer of straat')
  })

  it('shows an address it is given as one line', () => {
    const { wrapper } = mountField({}, {
      street: 'Wilhelminakade',
      houseNumber: '909',
      addition: '',
      postalCode: '3072 AP',
      city: 'Rotterdam',
    })

    expect(shown(wrapper)).toBe('Wilhelminakade 909, 3072 AP Rotterdam')
  })

  it('shows an address set from outside (the register answering) as picked', async () => {
    const { wrapper } = mountField()
    expect(shown(wrapper)).toBe('')

    await wrapper.setProps({
      modelValue: { street: 'Noorderlaan', houseNumber: '147', addition: 'bus 3', postalCode: '2030', city: 'Antwerpen' },
    })

    expect(shown(wrapper)).toBe('Noorderlaan 147 bus 3, 2030 Antwerpen')
  })

  it('lists the addresses matching a postcode and house number, typed without the space, and reports how many', async () => {
    const { wrapper } = mountField()

    await type(wrapper, '3011ad 40')

    expect(options().map((option) => option.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Coolsingel 40 3011 AD Rotterdam',
      'Coolsingel 40 A 3011 AD Rotterdam',
    ])
    expect(wrapper.emitted('searched')).toEqual([[2]])
  })

  it('lists the addresses on a street, in the country it is given', async () => {
    const { wrapper } = mountField({ country: 'BE' })

    await type(wrapper, 'Meir')

    expect(options().map((option) => option.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Meir 50 2000 Antwerpen',
    ])
  })

  it('fills all five parts when an address is picked, and says so', async () => {
    const { wrapper, model } = mountField()

    await type(wrapper, '3011AD 40')
    options()[1]!.click()
    await flushPromises()

    expect(model.value).toEqual({
      street: 'Coolsingel',
      houseNumber: '40',
      addition: 'A',
      postalCode: '3011 AD',
      city: 'Rotterdam',
    })
    expect(shown(wrapper)).toBe('Coolsingel 40 A, 3011 AD Rotterdam')
    expect(wrapper.emitted('picked')).toHaveLength(1)
    expect(wrapper.emitted('change')).toHaveLength(1)
  })

  it('reports a search that finds nothing, so the separate fields can open', async () => {
    const { wrapper } = mountField()

    await type(wrapper, 'Onvindbare Laan 999')

    expect(options()).toHaveLength(0)
    expect(wrapper.emitted('searched')).toEqual([[0]])
  })

  it('empties a picked address as soon as the applicant types over it: only a picked address is whole', async () => {
    const { wrapper, model } = mountField({}, {
      street: 'Coolsingel',
      houseNumber: '40',
      addition: '',
      postalCode: '3011 AD',
      city: 'Rotterdam',
    })

    await type(wrapper, 'Cool')

    expect(model.value).toEqual(EMPTY)
    expect(wrapper.emitted('change')).toHaveLength(1)
  })

  it('leaves the address alone while it is typed in the separate fields', async () => {
    const typedByHand: Address = {
      street: 'Nieuwe Haven',
      houseNumber: '12',
      addition: '',
      postalCode: '3011 AB',
      city: 'Rotterdam',
    }
    const { wrapper, model } = mountField({ manual: true }, typedByHand)

    await type(wrapper, 'Nieuwe Haven 12')
    await wrapper.setProps({ modelValue: { ...typedByHand, city: 'Schiedam' } })

    expect(model.value).toEqual(typedByHand)
    expect(wrapper.emitted('change')).toBeUndefined()
    expect(shown(wrapper)).toBe('Nieuwe Haven 12')
  })

  it('passes its blur on', async () => {
    const { wrapper } = mountField()

    await input(wrapper).trigger('blur')

    expect(wrapper.emitted('blur')).toHaveLength(1)
  })
})

describe('addressSearch', () => {
  it('matches every word typed, a postcode with or without its space', () => {
    expect(searchAddresses('3011 AD 40', 'NL').map((s) => s.label)).toEqual(
      searchAddresses('3011ad 40', 'NL').map((s) => s.label),
    )
    expect(searchAddresses('Coolsingel 42', 'NL').map((s) => s.label)).toEqual(['Coolsingel 42, 3011 AD Rotterdam'])
  })

  it('finds nothing for an empty query or a country it does not know', () => {
    expect(searchAddresses('   ', 'NL')).toEqual([])
    expect(searchAddresses('Coolsingel', 'FR')).toEqual([])
  })

  it('writes an address on one line, leaving out the parts that are empty', () => {
    expect(formatAddress(EMPTY)).toBe('')
    expect(formatAddress({ ...EMPTY, street: 'Meir', houseNumber: '50', city: 'Antwerpen' })).toBe('Meir 50, Antwerpen')
  })
})
