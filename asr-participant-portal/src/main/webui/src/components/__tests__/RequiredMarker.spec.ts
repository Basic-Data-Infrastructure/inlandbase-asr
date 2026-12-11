import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import RequiredMarker from '@/components/RequiredMarker.vue'
import { requiredMarkerId } from '@/components/requiredMarker'
import { i18n } from '@/i18n'

function mountMarker(field: string) {
  return mount(RequiredMarker, { props: { field }, global: { plugins: [i18n] } })
}

describe('RequiredMarker', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('carries the stable element id a call site points aria-describedby at', () => {
    const wrapper = mountMarker('legalName')

    expect(wrapper.attributes('id')).toBe(requiredMarkerId('legalName'))
    expect(requiredMarkerId('legalName')).toBe('required-legalName')
  })

  it('keeps its `required-<field>` test id, which the e2e guard and view specs select on', () => {
    expect(mountMarker('note-text').attributes('data-testid')).toBe('required-note-text')
  })

  it('says "required" and stays a plain badge — no native required attribute to raise a bubble', () => {
    const wrapper = mountMarker('applicantEmail')

    expect(wrapper.text()).toBe('Required')
    expect(wrapper.attributes('required')).toBeUndefined()
  })
})
