import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import OrgChip from '@basic-data-infrastructure/participant-portal/components/OrgChip.vue'
import AppErrorView from '@/views/AppErrorView.vue'
import { i18n } from '@/i18n'
import { useParticipantsStore } from '@/stores/participants'
import * as wire from '@/data/mock/wire'

// The deactivated participant: only the mock knows it today, so the spec says which one it is.
vi.mock('@/lib/organisationAccess', () => ({ isAccessBlocked: (participantId?: string) => participantId === 'p-2' }))

beforeEach(() => {
  setActivePinia(createPinia())
  i18n.global.locale.value = 'en-GB'
})

describe('No access', () => {
  it('names the participant and who to ask, never a reason', () => {
    const wrapper = mount(AppErrorView, {
      props: { kind: 'no-access', brand: 'applicant.brand', participant: 'Rhein Kontor GmbH' },
      global: { plugins: [i18n] },
    })
    expect(wrapper.get('h1').text()).toBe('You no longer have access to Rhein Kontor GmbH')
    expect(wrapper.get('[data-testid="app-error-message"]').text()).toBe(
      'Contact a participant admin of Rhein Kontor GmbH if you need access again.',
    )
  })

  it('still reads when the participant is not known', () => {
    const wrapper = mount(AppErrorView, { props: { kind: 'no-access', brand: 'applicant.brand' }, global: { plugins: [i18n] } })
    expect(wrapper.get('h1').text()).toBe('You no longer have access to this participant')
  })
})

describe('the organisation switcher with a deactivated participant', () => {
  it('keeps it in the list with an Inactive mark, and opens No access for it', async () => {
    const participants = useParticipantsStore()
    participants.summaries = [
      wire.participantSummary({ participantId: 'p-1', legalName: 'North Sea Logistics B.V.', status: 'Active', createdAt: '2026-01-04T09:00:00Z' }),
      wire.participantSummary({ participantId: 'p-2', legalName: 'Rhein Kontor GmbH', status: 'Active', createdAt: '2026-02-04T09:00:00Z' }),
    ]
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/participant', name: 'participant-overview', component: { template: '<div />' } },
        { path: '/no-access/:participantId?', name: 'no-access', component: { template: '<div />' } },
      ],
    })
    await router.push('/participant')
    const wrapper = mount(OrgChip, { global: { plugins: [i18n, router] }, attachTo: document.body })

    await wrapper.get('[data-testid="org-chip"]').trigger('click')
    const options = wrapper.findAll('[data-testid="org-chip-option"]')
    const inactive = options.find((option) => option.attributes('data-participant-id') === 'p-2')!
    expect(inactive.get('[data-testid="org-chip-inactive-tooltip"]').text()).toBe('Your access to this organisation was deactivated.')
    expect(inactive.attributes('aria-describedby')).toBe(inactive.get('[data-testid="org-chip-inactive-tooltip"]').attributes('id'))
    expect(options.find((option) => option.attributes('data-participant-id') === 'p-1')!.find('[data-testid="org-chip-inactive-tooltip"]').exists()).toBe(false)

    await inactive.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/no-access/p-2')
    expect(participants.soleParticipantId).toBe('p-1')
    wrapper.unmount()
  })
})
