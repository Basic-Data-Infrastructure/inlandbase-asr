import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'

import { i18n } from '@/i18n'
import ValidationSummary from '@/components/ValidationSummary.vue'
import type { FieldProblem } from '@/lib/requiredFieldValidation'

/**
 * COMP-805: the loud tier's summary has to be navigable, not just readable. A
 * sighted reader can see which control an entry means; a screen-reader or
 * keyboard user needs the entry to take them there. These pin that each entry is
 * an activatable control that moves focus to the field it names, and that the
 * `summary-<name>` test id every consumer already asserts on is unchanged.
 */

const PROBLEMS: FieldProblem[] = [
  {
    name: 'legalName',
    kind: 'missing',
    labelKey: 'public.register.fields.legalName',
    message: { key: 'common.errors.fieldRequired' },
  },
  {
    name: 'kvkNumber',
    kind: 'malformed',
    labelKey: 'public.register.fields.kvkNumber',
    message: { key: 'public.register.errors.kvkNumber' },
  },
]

/**
 * The summary next to the controls it names — the shape it has in a real form,
 * and the only shape in which "activating an entry focuses its field" is
 * observable. Attached to the document because focus is a document-level fact.
 */
function mountWithFields(problems: readonly FieldProblem[], renderedFields: readonly string[]) {
  return mount(
    {
      render: () =>
        h('form', [
          h(ValidationSummary, { problems }),
          ...renderedFields.map((name) => h('input', { 'data-testid': `field-${name}` })),
        ]),
    },
    { attachTo: document.body, global: { plugins: [i18n] } },
  )
}

describe('ValidationSummary', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
    document.body.innerHTML = ''
  })

  it('renders nothing at all for an empty problem list', () => {
    const wrapper = mountWithFields([], ['legalName'])

    expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(false)
  })

  it('lists one entry per problem, keeping the summary-<name> test id on the item', () => {
    const wrapper = mountWithFields(PROBLEMS, ['legalName', 'kvkNumber'])

    expect(wrapper.findAll('[data-testid^="summary-"]')).toHaveLength(2)
    expect(wrapper.find('[data-testid="summary-legalName"]').text()).toContain(
      i18n.global.t('public.register.fields.legalName'),
    )
    expect(wrapper.find('[data-testid="summary-kvkNumber"]').text()).toContain(
      i18n.global.t('public.register.errors.kvkNumber'),
    )
  })

  it('moves focus to the control an entry names when that entry is activated', async () => {
    const wrapper = mountWithFields(PROBLEMS, ['legalName', 'kvkNumber'])

    await wrapper.find('[data-testid="jump-kvkNumber"]').trigger('click')

    expect(document.activeElement).toBe(wrapper.find('[data-testid="field-kvkNumber"]').element)
  })

  it('offers the entry as a button, not a form-submitting control', () => {
    const wrapper = mountWithFields(PROBLEMS, ['legalName', 'kvkNumber'])

    const entry = wrapper.find('[data-testid="jump-legalName"]')
    expect(entry.element.tagName).toBe('BUTTON')
    // A default-type button inside the form would re-submit it instead of jumping.
    expect(entry.attributes('type')).toBe('button')
  })

  // Pins the `if (!ownForm) return;` half of jumpTo's fallback: with no
  // ancestor form at all, the scoped lookup cannot run, so the document-wide
  // fallback is reached directly rather than only after a scoped lookup that
  // came up empty. A mutation that made `!ownForm` return early instead of
  // falling through would fail this the same way it fails the "does not
  // contain the named control" case below.
  it('falls back to the document when the summary has no ancestor form at all', async () => {
    const wrapper = mount(
      {
        render: () =>
          h('div', [
            h(ValidationSummary, { problems: PROBLEMS }),
            h('input', { 'data-testid': 'field-kvkNumber' }),
          ]),
      },
      { attachTo: document.body, global: { plugins: [i18n] } },
    )

    await wrapper.find('[data-testid="jump-kvkNumber"]').trigger('click')

    expect(document.activeElement).toBe(wrapper.find('[data-testid="field-kvkNumber"]').element)
  })

  // COMP-868: a same-named field on another form on the page is not this
  // summary's field. Pins the scoped-to-`ownForm` half of jumpTo.
  it('focuses the control in its own form, not a same-named one elsewhere on the page', async () => {
    const wrapper = mount(
      {
        render: () =>
          h('div', [
            h('form', { id: 'other-form' }, [h('input', { 'data-testid': 'field-kvkNumber' })]),
            h('form', { id: 'own-form' }, [
              h(ValidationSummary, { problems: PROBLEMS }),
              h('input', { 'data-testid': 'field-kvkNumber' }),
            ]),
          ]),
      },
      { attachTo: document.body, global: { plugins: [i18n] } },
    )

    await wrapper.find('[data-testid="jump-kvkNumber"]').trigger('click')

    expect(document.activeElement?.closest('form')?.id).toBe('own-form')
  })

  // COMP-880: the scoped lookup and the document-wide fallback are one rule, not
  // two. A summary inside a form that does not render the named control is the
  // same situation as a summary inside no form at all — in both, its own scope
  // has nothing to offer — so both reach for the document.
  it('falls back to the document when its own form does not render the named control', async () => {
    const wrapper = mount(
      {
        render: () =>
          h('div', [
            h('form', { id: 'own-form' }, [h(ValidationSummary, { problems: PROBLEMS })]),
            h('form', { id: 'other-form' }, [h('input', { 'data-testid': 'field-kvkNumber' })]),
          ]),
      },
      { attachTo: document.body, global: { plugins: [i18n] } },
    )

    await wrapper.find('[data-testid="jump-kvkNumber"]').trigger('click')

    expect(document.activeElement).toBe(wrapper.find('#other-form input').element)
  })

  it('does nothing rather than throwing when the named control is not rendered', async () => {
    const wrapper = mountWithFields(PROBLEMS, ['legalName'])

    await wrapper.find('[data-testid="jump-kvkNumber"]').trigger('click')

    // The entry still names the field the applicant must fix; there is simply
    // nowhere on this screen to send them.
    expect(wrapper.find('[data-testid="summary-kvkNumber"]').exists()).toBe(true)
  })
})
