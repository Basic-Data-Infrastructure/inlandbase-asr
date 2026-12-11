import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import ChangesRequestedCallout from '@basic-data-infrastructure/participant-portal/components/ChangesRequestedCallout.vue'
import { i18n } from '@/i18n'
import type { RejectedItem } from '@/lib/rejectedItems'

function mountCallout(note?: string | null) {
  return mount(ChangesRequestedCallout, { props: { note }, global: { plugins: [i18n] } })
}

describe('ChangesRequestedCallout', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('is titled "Note from the register administrator" and holds the note', () => {
    const wrapper = mountCallout('Please supply a valid extract.')

    const callout = wrapper.get('[data-testid="changes-requested-callout"]')
    expect(callout.text()).toContain('Note from the register administrator')
    expect(callout.get('[data-testid="changes-requested-note"]').text()).toBe(
      'Please supply a valid extract.',
    )
  })

  it('renders the title without a note paragraph when there is no note', () => {
    const wrapper = mountCallout(null)

    expect(wrapper.text()).toContain('Note from the register administrator')
    expect(wrapper.find('[data-testid="changes-requested-note"]').exists()).toBe(false)
  })

  it('renders no list when there are no rejected items', () => {
    const wrapper = mount(ChangesRequestedCallout, {
      props: { note: 'x', items: [] },
      global: { plugins: [i18n] },
    })

    expect(wrapper.find('ul').exists()).toBe(false)
    expect(mountCallout('x').find('ul').exists()).toBe(false)
  })

  describe('rejected items', () => {
    const items: RejectedItem[] = [
      { kind: 'terms', step: 3 },
      { kind: 'document', step: 2, evidenceId: 'ev-a', label: 'volmacht.pdf' },
      { kind: 'document', step: 2, evidenceId: 'ev-b', label: undefined },
    ]

    function mountWithItems() {
      return mount(ChangesRequestedCallout, {
        props: { note: 'Please fix these.', items },
        global: { plugins: [i18n] },
      })
    }

    it('lists each item under the note, the terms first', () => {
      const lines = mountWithItems().findAll('[data-testid="rejected-item"]')

      expect(lines).toHaveLength(3)
      expect(lines[0].text()).toBe('Terms & conditions: sign again')
      expect(lines[1].text()).toBe('volmacht.pdf: upload a replacement')
      expect(lines[2].text()).toBe('Verification document: upload a replacement')
    })

    it('asks for the item\'s step when a line is clicked', async () => {
      const wrapper = mountWithItems()
      const lines = wrapper.findAll('[data-testid="rejected-item"]')

      await lines[0].trigger('click')
      await lines[1].trigger('click')

      expect(wrapper.emitted('open-step')).toEqual([[3], [2]])
    })

    it('words the lines in Dutch', () => {
      i18n.global.locale.value = 'nl-NL'

      const lines = mountWithItems().findAll('[data-testid="rejected-item"]')
      expect(lines[0].text()).toBe('Algemene voorwaarden: opnieuw ondertekenen')
    })
  })

  it.each([
    ['nl-NL', 'Bericht van de registerbeheerder'],
    ['de-DE', 'Hinweis des Register-Administrators'],
  ])('is titled in %s', (locale, title) => {
    i18n.global.locale.value = locale as 'nl-NL' | 'de-DE'

    expect(mountCallout('x').text()).toContain(title)
  })
})
