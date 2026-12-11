import { beforeEach, describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import CredentialRow from '@basic-data-infrastructure/participant-portal/components/CredentialRow.vue'
import { i18n } from '@/i18n'

const props = {
  label: 'Client secret',
  displayValue: '••••',
  copyValue: 'real-secret',
  copyLabel: 'Copy client secret',
  valueTestId: 'row-value',
  copyTestId: 'row-copy',
}

const global = { plugins: [i18n] }

describe('CredentialRow', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('renders the label and the displayed value', () => {
    const w = mount(CredentialRow, { global, props })
    expect(w.text()).toContain('Client secret')
    expect(w.get('[data-testid="row-value"]').text()).toBe('••••')
  })

  it('emits the copy value, not the displayed value', async () => {
    const w = mount(CredentialRow, { global, props })
    await w.get('[data-testid="row-copy"]').trigger('click')
    expect(w.emitted('copy')).toEqual([['real-secret']])
  })

  it('labels the Copy button in the active locale', () => {
    const w = mount(CredentialRow, { global, props })
    expect(w.get('[data-testid="row-copy"]').text()).toBe('Copy')
  })

  it('renders the actions slot between the value and the Copy button', () => {
    const w = mount(CredentialRow, {
      global,
      props,
      slots: { actions: '<button data-testid="extra">Reveal</button>' },
    })
    const ids = w.findAll('[data-testid]').map((e) => e.attributes('data-testid'))
    expect(ids).toEqual(['row-value', 'extra', 'row-copy'])
  })

  it('renders the hint slot', () => {
    const w = mount(CredentialRow, {
      global,
      props,
      slots: { hint: '<p data-testid="hint">Shown once</p>' },
    })
    expect(w.get('[data-testid="hint"]').text()).toBe('Shown once')
  })

  it('hands the shared button class to the actions slot', () => {
    const w = mount(CredentialRow, {
      global,
      props,
      slots: {
        actions: `<template #actions="{ buttonClass }"><button data-testid="extra" :class="buttonClass">Reveal</button></template>`,
      },
    })
    expect(w.get('[data-testid="extra"]').classes()).toEqual(
      w.get('[data-testid="row-copy"]').classes(),
    )
  })

  it('omits data-testid on the value when valueTestId is not given', () => {
    const w = mount(CredentialRow, { global, props: { ...props, valueTestId: undefined } })
    expect(w.get('div.font-mono').attributes('data-testid')).toBeUndefined()
  })

  it('renders Copy disabled with the reason and emits nothing when copyDisabledReason is set', async () => {
    const w = mount(CredentialRow, { global, props: { ...props, copyDisabledReason: 'Not available' } })
    const copy = w.get('[data-testid="row-copy"]')
    expect(copy.attributes('disabled')).toBeDefined()
    expect(copy.attributes('title')).toBe('Not available')
    expect(copy.attributes('aria-label')).toBe('Not available')
    await copy.trigger('click')
    expect(w.emitted('copy')).toBeUndefined()
  })
})
