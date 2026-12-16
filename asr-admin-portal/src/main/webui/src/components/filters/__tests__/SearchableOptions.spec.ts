import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'

import SearchableOptions from '../SearchableOptions.vue'
import { i18n } from '@/i18n'

type Option = { id: string; name: string }

const options = (count: number): Option[] => Array.from({ length: count }, (_, index) => ({ id: `p${index}`, name: `Participant ${index}` }))

function mountOptions(items: Option[]) {
  i18n.global.locale.value = 'en-GB'
  return mount(SearchableOptions<Option>, {
    props: { items, nameOf: (item: Option) => item.name, keyOf: (item: Option) => item.id, placeholder: 'Search participant', label: 'Search participant' },
    slots: { default: ({ item }: { item: Option }) => h('span', { 'data-testid': 'option' }, item.name) },
    global: { plugins: [i18n] },
  })
}

const shown = (wrapper: ReturnType<typeof mountOptions>) => wrapper.findAll('[data-testid="option"]').map((option) => option.text())

describe('SearchableOptions', () => {
  it('shows a short list without a search field', () => {
    const wrapper = mountOptions(options(7))

    expect(wrapper.find('[data-testid="filter-menu-search"]').exists()).toBe(false)
    expect(shown(wrapper)).toHaveLength(7)
  })

  it('narrows a long list by name, ignoring case, and says when nothing matches', async () => {
    const wrapper = mountOptions([...options(8), { id: 'x', name: 'Antwerp Tank Terminals NV' }])

    await wrapper.get('[data-testid="filter-menu-search"]').setValue('ANTWERP')
    expect(shown(wrapper)).toEqual(['Antwerp Tank Terminals NV'])

    await wrapper.get('[data-testid="filter-menu-search"]').setValue('nobody')
    expect(shown(wrapper)).toEqual([])
    expect(wrapper.get('[data-testid="filter-menu-no-match"]').text()).toBe('Nothing found')
  })
})
