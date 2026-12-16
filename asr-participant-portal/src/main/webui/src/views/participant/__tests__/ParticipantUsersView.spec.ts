import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import ParticipantUsersView from '../ParticipantUsersView.vue'
import { onboardingDataSource } from '@/data'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import { participantUsersFor, type MockViewer } from '@/data/mock/participantUserFixtures'
import { i18n } from '@/i18n'

async function mountUsers(viewer: MockViewer) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/participant/users', component: ParticipantUsersView }],
  })
  await router.push('/participant/users')
  vi.spyOn(onboardingDataSource, 'listMyParticipantUsers').mockResolvedValue(participantUsersFor(viewer, false))
  i18n.global.locale.value = 'en-GB'

  const wrapper = mount(ParticipantUsersView, {
    props: { participantId: PARTICIPANT_ID },
    global: { plugins: [createPinia(), PrimeVue, i18n, router], stubs: { teleport: true } },
  })
  await flushPromises()
  return { wrapper, router }
}

afterEach(() => vi.restoreAllMocks())

describe('Participant users', () => {
  it('starts newest first including invitations and sorts by user on demand', async () => {
    const { wrapper } = await mountUsers('admin')
    const names = () => wrapper.findAll('[data-testid="user-row-name"]').map((name) => name.text())

    expect(names().slice(0, 2)).toEqual(['Sanne Bakker', 'Joost de Wit'])
    expect(wrapper.get('[data-testid="column-header-joined"]').attributes('aria-sort')).toBe('descending')

    const nameHeader = wrapper.get('[data-testid="column-header-user"]')
    await nameHeader.get('button').trigger('click')
    expect(nameHeader.attributes('aria-sort')).toBe('ascending')
    expect(names().slice(0, 2)).toEqual(['Arda Yilmaz', 'Joost de Wit'])

    await nameHeader.get('button').trigger('click')
    expect(nameHeader.attributes('aria-sort')).toBe('descending')
    expect(names().slice(0, 2)).toEqual(['Sanne Bakker', 'Rob Smit'])
    wrapper.unmount()
  })

  it('opens an invited user’s details from their row and clears the URL on close', async () => {
    const { wrapper, router } = await mountUsers('admin')
    const invited = wrapper.get('[data-testid="user-row"][data-status="INVITED"]')
    await invited.get('[data-testid="user-row-name"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.query.user).toBe('pu-sanne')
    const details = wrapper.get('[data-testid="org-user-details"]')
    expect(details.get('h2').text()).toBe('Sanne Bakker')
    expect(details.get('[data-testid="org-user-details-card"]').text()).toContain('Invited on')
    await details.get('[data-testid="org-user-details-close"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.user).toBeUndefined()
    expect(wrapper.find('[data-testid="org-user-details"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('renders member rows without status, details or actions', async () => {
    const { wrapper } = await mountUsers('user')
    const table = wrapper.get('[data-testid="users-table"]')
    expect(table.findAll('[data-testid="user-row"]')).toHaveLength(2)
    expect(table.get('[data-testid="user-row-name"]').element.tagName).toBe('SPAN')
    expect(table.find('[data-testid="column-header-status"]').exists()).toBe(false)
    expect(table.find('[data-testid="user-row-status"]').exists()).toBe(false)
    expect(table.find('[data-testid="user-menu-trigger"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
