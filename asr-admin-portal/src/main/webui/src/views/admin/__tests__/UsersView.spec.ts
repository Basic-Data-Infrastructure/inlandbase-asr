import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PrimeVue from 'primevue/config'

import UsersView from '@basic-data-infrastructure/admin-portal/views/admin/UsersView.vue'
import { useToasts } from '@basic-data-infrastructure/core-ui/composables/useToasts.ts'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { onboardingDataSource, type UserListItem } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'

const ACME = '00000000-0000-4000-8000-0000000000b1'
const BOLT = '00000000-0000-4000-8000-0000000000b2'

function user(id: string, fullName: string | null, extra: Partial<UserListItem> = {}): UserListItem {
  return {
    id,
    fullName,
    email: `${id}@example.com`,
    status: 'ACTIVE',
    memberships: [{ participantId: ACME, participantName: 'Acme Logistics B.V.', roles: ['PARTICIPANT_ADMIN'] }],
    lastSignInAt: '2026-11-01T08:00:00Z',
    invitedAt: null,
    credentials: ['AUTHENTICATOR', 'RECOVERY_CODES'],
    passwordResetPending: false,
    ...extra,
  }
}

const USERS: UserListItem[] = [
  user('jonas', 'Jonas Becker'),
  user('mia', 'Mia Schulz', {
    memberships: [
      { participantId: BOLT, participantName: 'Bolt Freight BV', roles: ['SIGNATORY'] },
      { participantId: ACME, participantName: 'Acme Logistics B.V.', roles: ['IT_RESPONSIBLE'] },
    ],
  }),
  user('new', null, { status: 'INVITED', lastSignInAt: null, invitedAt: '2026-11-12T08:00:00Z', credentials: [] }),
  user('gone', 'Paul Weber', { status: 'INACTIVE', memberships: [{ participantId: BOLT, participantName: 'Bolt Freight BV', roles: ['SIGNATORY'] }] }),
]

let pinia: Pinia
let router: Router
let mounted: VueWrapper | undefined

/** Mounts the page as an admin opens it. The filters outlive the view, so a test starts by clearing them. */
async function mountView(path = '/admin/users') {
  router.push(path)
  await router.isReady()
  mounted = mount(UsersView, {
    global: { plugins: [pinia, router, i18n, PrimeVue], stubs: { transition: false } },
    attachTo: document.body,
  })
  await flushPromises()
  const clear = mounted.find('[data-testid="clear-all-filters"]')
  if (path === '/admin/users' && clear.exists()) await clear.trigger('click')
  return mounted
}

const rowNames = (wrapper: VueWrapper) => wrapper.findAll('[data-testid="user-row-name"]').map((cell) => cell.text())
const row = (wrapper: VueWrapper, id: string) => wrapper.get(`[data-testid="user-row"][data-user-id="${id}"]`)

async function tick(wrapper: VueWrapper, filter: string, label: string) {
  const button = wrapper.get(`[data-testid="${filter}"] [data-testid="filter-button"]`)
  if (button.attributes('aria-expanded') !== 'true') await button.trigger('click')
  const option = wrapper.findAll('[data-testid="filter-option"]').find((candidate) => candidate.text().includes(label))
  if (!option) throw new Error(`No option ${label} in ${filter}`)
  await option.get('input').setValue(true)
}

/** Opens a row's ⋮ menu and chooses an action; the dialog renders in the page (append-to self). */
async function choose(wrapper: VueWrapper, id: string, action: string) {
  await row(wrapper, id).get('[data-testid="user-menu-trigger"]').trigger('click')
  await row(wrapper, id).get(`[data-testid="user-menu-${action}"]`).trigger('click')
  await flushPromises()
}

describe('UsersView', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    vi.spyOn(onboardingDataSource, 'listAllUsers').mockResolvedValue(USERS)
    useToasts().toasts.splice(0)
  })

  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('keeps the coming-soon card where the stack has no users endpoint', async () => {
    vi.spyOn(onboardingDataSource, 'listAllUsers').mockResolvedValue(undefined)
    const wrapper = await mountView()

    expect(wrapper.get('[data-testid="users-empty-state"]').text()).toContain('User management is coming soon')
    expect(wrapper.find('[data-testid="users-table"]').exists()).toBe(false)
  })

  it('lists every user by name, with their participant, role there, status and last sign-in', async () => {
    const wrapper = await mountView()

    // By name; the invited user without a name sorts by their address.
    expect(rowNames(wrapper)).toEqual(['Jonas Becker', 'Mia Schulz', 'No name yet', 'Paul Weber'])
    const jonas = row(wrapper, 'jonas')
    expect(jonas.get('[data-testid="user-row-email"]').text()).toBe('jonas@example.com')
    expect(jonas.get('[data-testid="user-row-participant"]').text()).toContain('Acme Logistics B.V.')
    expect(jonas.get('[data-testid="user-row-roles"]').text()).toBe('Participant admin')
    expect(jonas.get('[data-testid="user-row-status"]').text()).toBe('Active')
    expect(row(wrapper, 'new').get('[data-testid="user-row-last-sign-in"]').text()).toBe('Invited 12 Nov 2026')
  })

  it('shows a user of two participants once, with a +1 in Signals that names the second', async () => {
    const wrapper = await mountView()

    const more = row(wrapper, 'mia').get('[data-testid="user-row-signals"] [data-testid="marker-more-participants"]')
    expect(more.text()).toContain('+1')
    expect(more.attributes('aria-label')).toBe('Also at Acme Logistics B.V. (IT responsible)')
  })

  it('shows the participant and role a filter found the user by', async () => {
    const wrapper = await mountView()

    await tick(wrapper, 'filter-participant', 'Acme Logistics')
    const mia = row(wrapper, 'mia')
    expect(mia.get('[data-testid="user-row-participant"] a').text()).toBe('Acme Logistics B.V.')
    expect(mia.get('[data-testid="user-row-roles"]').text()).toBe('IT responsible')
    expect(mia.get('[data-testid="marker-more-participants"]').attributes('aria-label')).toBe('Also at Bolt Freight BV (Signatory)')
  })

  it('marks an open password reset in Signals, and filters on the signals', async () => {
    vi.spyOn(onboardingDataSource, 'listAllUsers').mockResolvedValue([...USERS, user('reset', 'Rita Reset', { passwordResetPending: true })])
    const wrapper = await mountView()

    expect(row(wrapper, 'reset').find('[data-testid="marker-reset-pending"]').exists()).toBe(true)
    expect(row(wrapper, 'jonas').find('[data-testid="marker-reset-pending"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="column-header-signals"] button').exists()).toBe(false)

    await tick(wrapper, 'filter-signals', 'Password reset open')
    expect(rowNames(wrapper)).toEqual(['Rita Reset'])
    await tick(wrapper, 'filter-signals', 'At more participants')
    expect(rowNames(wrapper)).toEqual(['Mia Schulz', 'Rita Reset'])
    const chip = wrapper.get('[data-testid="filter-chip"][data-filter-key="signals"]').text()
    expect(chip).toContain('Password reset open')
    expect(chip).toContain('At more participants')
  })

  it('links a user to their participant’s users tab', async () => {
    const wrapper = await mountView()

    const link = row(wrapper, 'jonas').get('[data-testid="user-row-participant"] a')
    expect(link.attributes('href')).toBe(`/admin/participants/${ACME}?tab=users`)
  })

  it('searches name and email address', async () => {
    const wrapper = await mountView()

    await wrapper.get('[data-testid="search-input"]').setValue('mia@')
    expect(rowNames(wrapper)).toEqual(['Mia Schulz'])
  })

  it('filters participant and role on the same membership', async () => {
    const wrapper = await mountView()

    await tick(wrapper, 'filter-participant', 'Acme Logistics')
    expect(rowNames(wrapper)).toEqual(['Jonas Becker', 'Mia Schulz', 'No name yet'])
    await tick(wrapper, 'filter-role', 'Signatory')
    // Mia signs at Bolt, not at Acme.
    expect(rowNames(wrapper)).toEqual([])
    expect(wrapper.find('[data-testid="no-results"]').exists()).toBe(true)
  })

  it('opens on one participant’s users from a link', async () => {
    const wrapper = await mountView(`/admin/users?participant=${BOLT}`)

    expect(rowNames(wrapper)).toEqual(['Mia Schulz', 'Paul Weber'])
  })

  it('switches a quick-filter card on and off', async () => {
    const wrapper = await mountView()

    await wrapper.get('[data-testid="kpi-tile-invited"]').trigger('click')
    expect(rowNames(wrapper)).toEqual(['No name yet'])
    await wrapper.get('[data-testid="kpi-tile-invited"]').trigger('click')
    expect(rowNames(wrapper)).toHaveLength(USERS.length)
  })

  it('shows the empty state when there are no users at all', async () => {
    vi.spyOn(onboardingDataSource, 'listAllUsers').mockResolvedValue([])
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="empty-state"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="filter-bar"]').exists()).toBe(false)
  })

  it('turns the support actions off for an invited user, and says why', async () => {
    const wrapper = await mountView()

    await row(wrapper, 'new').get('[data-testid="user-menu-trigger"]').trigger('click')
    const reset = row(wrapper, 'new').get('[data-testid="user-menu-passwordReset"]')
    expect(reset.attributes('disabled')).toBeDefined()
    expect(reset.text()).toContain('Invitation not accepted yet')
    expect(row(wrapper, 'new').get('[data-testid="user-menu-change-email"]').attributes('disabled')).toBeDefined()
  })

  it('forces a password reset after the confirm step, and says so in a toast', async () => {
    const reset = vi.spyOn(onboardingDataSource, 'forceUserPasswordReset').mockResolvedValue()
    const wrapper = await mountView()

    await choose(wrapper, 'mia', 'passwordReset')
    const dialog = wrapper.get('[data-testid="user-support-dialog"]')
    expect(dialog.text()).toContain('All their sessions end')
    // One account at two participants: the dialog names both.
    expect(dialog.get('[data-testid="user-support-participants"]').text()).toContain('Bolt Freight BV, Acme Logistics B.V.')
    expect(reset).not.toHaveBeenCalled()

    await dialog.get('[data-testid="user-support-confirm"]').trigger('click')
    await flushPromises()

    expect(reset).toHaveBeenCalledWith('mia')
    // The dialog's leave transition runs over real animation frames.
    await new Promise((resolve) => setTimeout(resolve, 50))
    await flushPromises()
    expect(wrapper.find('[data-testid="user-support-title"]').exists()).toBe(false)
    expect(useToasts().toasts.map((toast) => toast.message)).toEqual(['Password reset sent to mia@example.com'])
  })

  it('resets only the sign-in methods the admin leaves ticked', async () => {
    const resetCredentials = vi.spyOn(onboardingDataSource, 'resetUserCredentials').mockResolvedValue()
    const wrapper = await mountView()

    await choose(wrapper, 'jonas', 'credentialsReset')
    await wrapper.get('[data-testid="user-support-credential-RECOVERY_CODES"]').setValue(false)
    await wrapper.get('[data-testid="user-support-confirm"]').trigger('click')
    await flushPromises()

    expect(resetCredentials).toHaveBeenCalledWith('jonas', ['AUTHENTICATOR'])
  })

  it('keeps the dialog open with the error and a retry when the action fails', async () => {
    vi.spyOn(onboardingDataSource, 'forceUserPasswordReset').mockRejectedValue(new Error('down'))
    const wrapper = await mountView()

    await choose(wrapper, 'jonas', 'passwordReset')
    await wrapper.get('[data-testid="user-support-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="user-support-error"]').text()).toContain('Nothing changed for Jonas Becker')
    expect(wrapper.get('[data-testid="user-support-confirm"]').text()).toBe('Try again')
    expect(useToasts().toasts).toHaveLength(0)
  })
})
