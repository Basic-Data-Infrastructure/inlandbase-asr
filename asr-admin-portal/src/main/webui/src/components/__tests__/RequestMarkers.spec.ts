import { beforeEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'

import RequestMarkers from '@basic-data-infrastructure/core-ui/components/RequestMarkers.vue'
import { i18n } from '@/i18n'

/** The tooltip text a marker is described by: what hover and focus show, and what a screen reader reads after its name. */
function description(wrapper: VueWrapper, testId: string): string {
  const id = wrapper.get(`[data-testid=${testId}]`).attributes('aria-describedby')
  return id ? wrapper.get(`[id="${id}"]`).text() : ''
}

describe('RequestMarkers', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('renders nothing when no marker applies', () => {
    const wrapper = mount(RequestMarkers, { props: { overdue: false }, global: { plugins: [i18n] } })
    expect(wrapper.find('[data-testid=marker-overdue]').exists()).toBe(false)
  })

  it('renders the overdue marker with a tooltip, beside — never instead of — the status pill', () => {
    const wrapper = mount(RequestMarkers, { props: { overdue: true }, global: { plugins: [i18n] } })
    expect(wrapper.find('[data-testid=marker-overdue]').exists()).toBe(true)
    expect(description(wrapper, 'marker-overdue')).toBeTruthy()
  })

  // The tooltip renders the fetched threshold (i18n interpolation), not a
  // frontend-hardcoded 7 — the only place the "no lifecycle threshold literal
  // in the frontend" rule can actually bite on the three locale files.
  it('renders the fetched overdue threshold in the tooltip, not a hardcoded 7', () => {
    const wrapper = mount(RequestMarkers, {
      props: { overdue: true, overdueThresholdDays: 3 },
      global: { plugins: [i18n] },
    })
    expect(description(wrapper, 'marker-overdue')).toContain('3')
    expect(description(wrapper, 'marker-overdue')).not.toContain('7')
  })

  it('falls back to the backend default threshold (7) in the tooltip when none is supplied', () => {
    const wrapper = mount(RequestMarkers, { props: { overdue: true }, global: { plugins: [i18n] } })
    expect(description(wrapper, 'marker-overdue')).toContain('7')
  })

  it('can render the flagged marker alongside overdue, so both coexist', () => {
    const wrapper = mount(RequestMarkers, {
      props: { overdue: true, flaggedReason: 'Duplicate identifier under review' },
      global: { plugins: [i18n] },
    })
    expect(wrapper.find('[data-testid=marker-overdue]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=marker-flagged]').exists()).toBe(true)
    expect(description(wrapper, 'marker-flagged')).toContain('Duplicate identifier under review')
  })

  it('renders no flagged marker when no reason is set', () => {
    const wrapper = mount(RequestMarkers, { props: { overdue: false }, global: { plugins: [i18n] } })
    expect(wrapper.find('[data-testid=marker-flagged]').exists()).toBe(false)
  })

  it('renders no new marker by default', () => {
    const wrapper = mount(RequestMarkers, { props: { overdue: false }, global: { plugins: [i18n] } })
    expect(wrapper.find('[data-testid=marker-new]').exists()).toBe(false)
  })

  it('renders the new marker with a tooltip when isNew is true', () => {
    const wrapper = mount(RequestMarkers, {
      props: { overdue: false, isNew: true },
      global: { plugins: [i18n] },
    })
    expect(wrapper.find('[data-testid=marker-new]').exists()).toBe(true)
    expect(description(wrapper, 'marker-new')).toBeTruthy()
  })

  it('makes the Overdue marker keyboard-focusable with a rendered tooltip for focus (not hover-only title)', () => {
    const wrapper = mount(RequestMarkers, { props: { overdue: true }, global: { plugins: [i18n] } })
    const marker = wrapper.find('[data-testid=marker-overdue]')
    expect(marker.attributes('tabindex')).toBe('0')

    const tooltip = wrapper.find('[data-testid=marker-overdue-tooltip]')
    expect(tooltip.exists()).toBe(true)
    expect(tooltip.attributes('role')).toBe('tooltip')
    expect(tooltip.classes()).toEqual(
      expect.arrayContaining(['group-hover/tip:block', 'group-focus-visible/tip:block']),
    )
  })

  it('makes the Flagged marker keyboard-focusable with a rendered tooltip for focus (not hover-only title)', () => {
    const wrapper = mount(RequestMarkers, {
      props: { overdue: false, flaggedReason: 'Duplicate identifier under review' },
      global: { plugins: [i18n] },
    })
    const marker = wrapper.find('[data-testid=marker-flagged]')
    expect(marker.attributes('tabindex')).toBe('0')

    const tooltip = wrapper.find('[data-testid=marker-flagged-tooltip]')
    expect(tooltip.exists()).toBe(true)
    expect(tooltip.attributes('role')).toBe('tooltip')
    // An administrator's flag reads as such, without the reason: the reason lives on the request, not the marker.
    expect(tooltip.text()).toBe('Flagged by an administrator')
    expect(tooltip.classes()).toEqual(
      expect.arrayContaining(['group-hover/tip:block', 'group-focus-visible/tip:block']),
    )
  })

  it('has no native title, so hovering shows one tooltip and the text is read once', () => {
    const wrapper = mount(RequestMarkers, {
      props: { overdue: true, flaggedReason: 'Duplicate identifier under review', isNew: true },
      global: { plugins: [i18n] },
    })
    for (const testId of ['marker-overdue', 'marker-new', 'marker-flagged']) {
      expect(wrapper.get(`[data-testid=${testId}]`).attributes('title')).toBeUndefined()
    }
  })

  it('coexists with Overdue and Flagged on the same row', () => {
    const wrapper = mount(RequestMarkers, {
      props: { overdue: true, flaggedReason: 'Duplicate identifier under review', isNew: true },
      global: { plugins: [i18n] },
    })
    expect(wrapper.find('[data-testid=marker-new]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=marker-overdue]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=marker-flagged]').exists()).toBe(true)
  })
})
