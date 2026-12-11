import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const push = vi.fn()
vi.mock('vue-router', async () => {
  const actual = await vi.importActual<typeof import('vue-router')>('vue-router')
  return {
    ...actual,
    useRouter: () => ({
      push,
    }),
  }
})

import ParticipantSystemsView from '@basic-data-infrastructure/participant-portal/views/participant/ParticipantSystemsView.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { expectLayoutTiers, expectWideSet, STOCK_PREFIX } from '@/__tests__/responsiveContract'
import { i18n } from '@/i18n'
import { onboardingDataSource } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'
import { useParticipantsStore } from '@/stores/participants'

/**
 * COMP-956: "My systems" promoted off ParticipantProfileView's tab set onto
 * its own route ({@link ../ParticipantSystemsView.vue}). These tests are that
 * migrated tab's own, verifying COMP-39/COMP-42/COMP-43 add/suspend/archive
 * behaviour is unchanged, only relocated.
 */
async function mountSystems(participantId: string | undefined) {
  const wrapper = mount(ParticipantSystemsView, {
    props: { participantId },
    global: {
      plugins: [i18n],
      stubs: { RouterLink: RouterLinkStub },
    },
  })
  await flushPromises()
  return wrapper
}

describe('ParticipantSystemsView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders truthful empty-state counts for linked systems (D1) via the shared EmptyState', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([])

    const wrapper = await mountSystems(PARTICIPANT_ID)

    const empty = wrapper.get('[data-testid="participant-systems-empty"]')
    expect(empty.find('[data-testid="empty-state-icon"]').exists()).toBe(true)
    expect(empty.text()).toContain('No systems registered yet')
    expect(empty.text()).toContain('No systems are connected yet')
  })

  // COMP-481: stubs listMySystems directly — the seam this view now reads
  // from — rather than getParticipantProfile; the view no longer touches
  // linkedSystems.m2mClients for its own list at all.
  it('lists m2m systems with links to details', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([
      { id: 'sys-1', name: 'System 1', clientId: 'system-sys-1', keycloakClientId: 'client-1', participantId: PARTICIPANT_ID, archived: false },
      { id: 'sys-2', name: 'System 2', clientId: 'system-sys-2', keycloakClientId: 'client-2', participantId: PARTICIPANT_ID, archived: false },
    ])

    const wrapper = await mountSystems(PARTICIPANT_ID)

    const rows = wrapper.findAll('[data-testid="participant-system-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('System 1')
    expect(rows[0].text()).toContain('system-sys-1')
    expect(rows[0].findComponent(RouterLinkStub).props('to')).toEqual({
      name: 'system-detail',
      params: { systemId: 'sys-1' },
    })
  })

  /** Opens the add-system modal. */
  async function openAddSystemModal() {
    const wrapper = await mountSystems(PARTICIPANT_ID)
    await wrapper.find('[data-testid="add-system-button"]').trigger('click')
    return wrapper
  }

  it('the create-system button carries no disabled attribute while the name is empty', async () => {
    // COMP-793: reachable-and-silent replaces disabled-and-mute.
    const wrapper = await openAddSystemModal()

    expect(wrapper.find('[data-testid="add-system-submit"]').attributes('disabled')).toBeUndefined()

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('   ')
    expect(wrapper.find('[data-testid="add-system-submit"]').attributes('disabled')).toBeUndefined()
  })

  it('pressing create with an empty name issues no call and renders no message', async () => {
    const createSpy = vi.spyOn(onboardingDataSource, 'createMySystem')
    const wrapper = await openAddSystemModal()

    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('   ')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(createSpy).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="add-system-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="add-system-modal"]').exists()).toBe(true)
  })

  it('navigates to the system details page after successful creation', async () => {
    vi.spyOn(onboardingDataSource, 'createMySystem').mockResolvedValue({
      id: 'sys-123',
      name: 'A new system',
      participantId: PARTICIPANT_ID,
      keycloakClientId: 'client-123',
      archived: false,
    })
    const wrapper = await openAddSystemModal()

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('A new system')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(push).toHaveBeenCalledWith({
      name: 'system-detail',
      params: { systemId: 'sys-123' },
    })
  })

  // COMP-986: the optional note field submits alongside the name, and an
  // untouched (blank) note is sent as undefined rather than an empty string.
  it('includes the note in the create call when filled in, and omits it when left blank', async () => {
    const createSpy = vi.spyOn(onboardingDataSource, 'createMySystem').mockResolvedValue({
      id: 'sys-123',
      name: 'A new system',
      participantId: PARTICIPANT_ID,
      keycloakClientId: 'client-123',
      archived: false,
    })
    const wrapper = await openAddSystemModal()

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('A new system')
    await wrapper.find('[data-testid="add-system-note-input"]').setValue('Internal asset tag: LOG-042')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(createSpy).toHaveBeenCalledWith(PARTICIPANT_ID, 'A new system', 'Internal asset tag: LOG-042')

    createSpy.mockClear()
    const wrapper2 = await openAddSystemModal()
    await wrapper2.find('[data-testid="field-add-system-name"]').setValue('Another system')
    await wrapper2.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(createSpy).toHaveBeenCalledWith(PARTICIPANT_ID, 'Another system', undefined)
  })

  /**
   * COMP-987 (2026-08-31 design drop): the create-failure message moves off
   * the plain `text-status-rejected` paragraph onto the shared
   * `components/Alert.vue` banner authored under COMP-981, so its
   * role="alert" semantics are the seam this asserts against rather than a
   * bespoke class.
   */
  it('renders a createSystem failure via the shared Alert banner, not plain text', async () => {
    vi.spyOn(onboardingDataSource, 'createMySystem').mockRejectedValue(new Error('Name already in use'))
    const wrapper = await openAddSystemModal()

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('A new system')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    const banner = wrapper.find('[data-testid="add-system-error"]')
    expect(banner.exists()).toBe(true)
    expect(banner.attributes('role')).toBe('alert')
    // The generic action-failed sentence of the 2026-09-21 drop; the raw error text never reaches the user.
    expect(banner.text()).toBe("We couldn't complete that action. Nothing has changed — please try again.")
    expect(banner.text()).not.toContain('Name already in use')
    expect(wrapper.html()).not.toContain('Name already in use')
  })

  it('still blocks a second create press while the first is in flight', async () => {
    let release: () => void = () => {}
    const createSpy = vi
      .spyOn(onboardingDataSource, 'createMySystem')
      .mockReturnValue(new Promise((resolve) => (release = () => resolve({ id: 'sys-9', name: 'A system' }))))
    const wrapper = await openAddSystemModal()

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('A system')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(createSpy).toHaveBeenCalledTimes(1)
    release()
    await flushPromises()
  })

  it('marks the empty system-name field as required, and drops the marker once a name is typed', async () => {
    const wrapper = await openAddSystemModal()

    expect(wrapper.find('[data-testid="required-add-system-name"]').exists()).toBe(true)

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('A system')
    expect(wrapper.find('[data-testid="required-add-system-name"]').exists()).toBe(false)
  })

  // COMP-826 — the marker explained the inert Create press on screen only.
  it('exposes the system-name field as required and describes it by the marker', async () => {
    const wrapper = await openAddSystemModal()

    const input = () => wrapper.find('[data-testid="field-add-system-name"]')
    expect(input().attributes('aria-required')).toBe('true')
    // A native `required` would raise the browser bubble COMP-793 removed.
    expect(input().attributes('required')).toBeUndefined()

    const describedBy = input().attributes('aria-describedby')
    expect(describedBy).toBe('required-add-system-name')
    expect(wrapper.find(`#${describedBy}`).exists()).toBe(true)

    await input().setValue('A system')
    expect(input().attributes('aria-describedby')).toBeUndefined()
  })

  it('drives the marker and the create no-op from the same blank predicate, whitespace included', async () => {
    const createSpy = vi.spyOn(onboardingDataSource, 'createMySystem')
    const wrapper = await openAddSystemModal()

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('   ')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="required-add-system-name"]').exists()).toBe(true)
    expect(
      wrapper.find('[data-testid="field-add-system-name"]').attributes('aria-describedby'),
    ).toContain('required-add-system-name')
    expect(createSpy).not.toHaveBeenCalled()
  })

  it('renders a not-found state for a participant id the caller does not hold', async () => {
    const wrapper = await mountSystems('00000000-0000-0000-0000-000000000000')

    expect(wrapper.find('[data-testid="participant-systems-not-found"]').exists()).toBe(true)
  })

  it('renders a not-found state rather than a blank page when no id is given', async () => {
    const wrapper = await mountSystems(undefined)

    expect(wrapper.find('[data-testid="participant-systems-not-found"]').exists()).toBe(true)
  })

  // COMP-788: the not-found and add-system-modal titles carry the named
  // `text-modal-title` token, not the arbitrary `text-[18px]` literal swept
  // off this file.
  it('renders the not-found title with text-modal-title, not the arbitrary literal', async () => {
    const wrapper = await mountSystems('00000000-0000-0000-0000-000000000000')

    const title = wrapper.get('[data-testid="participant-systems-not-found"] h1')
    expect(title.classes()).toContain('text-modal-title')
    expect(title.classes()).not.toContain('text-[18px]')
  })

  it('renders the add-system-modal title with text-modal-title, not the arbitrary literal', async () => {
    const wrapper = await openAddSystemModal()

    const title = wrapper.get('[data-testid="add-system-modal"] h2')
    expect(title.classes()).toContain('text-modal-title')
    expect(title.classes()).not.toContain('text-[18px]')
  })

  it('hides the add-system button, rather than disabling it, when participant is suspended (TDR-CORE-0063)', async () => {
    const participantsStore = useParticipantsStore()
    participantsStore.summaries = [
      {
        participantId: PARTICIPANT_ID,
        legalName: 'Suspended Org',
        status: 'Suspended',
      },
    ]
    participantsStore.status = 'ready'

    const wrapper = await mountSystems(PARTICIPANT_ID)
    expect(wrapper.find('[data-testid="add-system-button"]').exists()).toBe(false)
  })

  it('draws Add system without disabled: variants, since it is absent rather than disabled while suspended', async () => {
    const wrapper = await mountSystems(PARTICIPANT_ID)

    const button = wrapper.get('[data-testid="add-system-button"]')
    expect(button.classes().filter((cls) => cls.startsWith('disabled:'))).toEqual([])
  })
})

describe('ParticipantSystemsView 2026-09-21 drop', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    i18n.global.locale.value = 'en-GB'
  })

  const system = (over: Record<string, unknown> = {}) => ({
    id: 'sys-1',
    name: 'System 1',
    clientId: 'system-sys-1',
    keycloakClientId: 'client-1',
    participantId: PARTICIPANT_ID,
    archived: false,
    ...over,
  })

  async function openModal() {
    const wrapper = await mountSystems(PARTICIPANT_ID)
    await wrapper.find('[data-testid="add-system-button"]').trigger('click')
    return wrapper
  }

  it('pressing create with an empty name shows an inline error on the name field, summary, and focuses the field', async () => {
    const createSpy = vi.spyOn(onboardingDataSource, 'createMySystem')
    const wrapper = mount(ParticipantSystemsView, {
      props: { participantId: PARTICIPANT_ID },
      attachTo: document.body,
      global: {
        plugins: [i18n],
        stubs: { RouterLink: RouterLinkStub },
      },
    })
    await flushPromises()
    await wrapper.find('[data-testid="add-system-button"]').trigger('click')

    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    const error = wrapper.get('[data-testid="add-system-name-error"]')
    expect(error.text()).toBe('This field is required.')
    const input = wrapper.get('[data-testid="field-add-system-name"]')
    expect(input.attributes('aria-invalid')).toBe('true')
    // The red border keys off that same attribute, so it cannot outlive or miss the error.
    expect(input.classes()).toContain('aria-invalid:border-status-rejected')
    expect(input.attributes('aria-describedby')).toContain(error.attributes('id'))

    const summary = wrapper.get('[data-testid="validation-summary"]')
    expect(summary.text()).toContain('System name — This field is required.')
    expect(wrapper.find('[data-testid="summary-add-system-name"]').exists()).toBe(true)

    expect(document.activeElement).toBe(input.element)
    expect(createSpy).not.toHaveBeenCalled()
  })

  it('pressing create with whitespace-only name shows the same validation error and summary and focuses the field', async () => {
    const createSpy = vi.spyOn(onboardingDataSource, 'createMySystem')
    const wrapper = mount(ParticipantSystemsView, {
      props: { participantId: PARTICIPANT_ID },
      attachTo: document.body,
      global: {
        plugins: [i18n],
        stubs: { RouterLink: RouterLinkStub },
      },
    })
    await flushPromises()
    await wrapper.find('[data-testid="add-system-button"]').trigger('click')

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('   ')
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="add-system-name-error"]').text()).toBe('This field is required.')
    expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(true)
    expect(document.activeElement).toBe(wrapper.get('[data-testid="field-add-system-name"]').element)
    expect(createSpy).not.toHaveBeenCalled()
  })

  it('clicking the validation summary jump link focuses the system name field', async () => {
    const wrapper = mount(ParticipantSystemsView, {
      props: { participantId: PARTICIPANT_ID },
      attachTo: document.body,
      global: {
        plugins: [i18n],
        stubs: { RouterLink: RouterLinkStub },
      },
    })
    await flushPromises()
    await wrapper.find('[data-testid="add-system-button"]').trigger('click')

    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    ;(document.activeElement as HTMLElement)?.blur()
    expect(document.activeElement).not.toBe(wrapper.get('[data-testid="field-add-system-name"]').element)

    await wrapper.find('[data-testid="jump-add-system-name"]').trigger('click')
    expect(document.activeElement).toBe(wrapper.get('[data-testid="field-add-system-name"]').element)
  })

  it('clears the inline name error and validation summary once a valid name is typed', async () => {
    const wrapper = await openModal()
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="add-system-name-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(true)

    await wrapper.find('[data-testid="field-add-system-name"]').setValue('A system')
    await flushPromises()

    expect(wrapper.find('[data-testid="add-system-name-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(false)
  })

  it('resets validation errors and inputs when the modal is closed and reopened', async () => {
    const wrapper = await openModal()
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="add-system-name-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(true)

    // Dismiss via cancel button
    await wrapper.find('[data-testid="add-system-cancel"]').trigger('click')
    expect(wrapper.find('[data-testid="add-system-modal"]').exists()).toBe(false)

    // Reopen modal
    await wrapper.find('[data-testid="add-system-button"]').trigger('click')
    expect(wrapper.find('[data-testid="add-system-modal"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="add-system-name-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(false)
    expect((wrapper.get('[data-testid="field-add-system-name"]').element as HTMLInputElement).value).toBe('')

    // Set error again and dismiss via backdrop
    await wrapper.find('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-testid="add-system-name-error"]').exists()).toBe(true)

    await wrapper.find('[data-testid="add-system-modal"]').trigger('click')
    expect(wrapper.find('[data-testid="add-system-modal"]').exists()).toBe(false)

    await wrapper.find('[data-testid="add-system-button"]').trigger('click')
    expect(wrapper.find('[data-testid="add-system-name-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(false)
  })

  it('renders the h1 "Systems" with the lead', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([system()])
    expect(i18n.global.t('participant.profile.systemsPage.lead')).toBe(
      'Registered systems that interact with the Connected Trade Network.',
    )
    const wrapper = await mountSystems(PARTICIPANT_ID)

    expect(wrapper.get('h1').text()).toBe('Systems')
    expect(wrapper.text()).toContain('Registered systems that interact with the Connected Trade Network.')
  })

  it('renders one card per system with its note line, and dims an archived system', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([
      system({ id: 'a', name: 'Live', note: 'Production TMS' }),
      system({ id: 'b', name: 'Old', note: 'Retired WMS', archived: true }),
    ])
    const wrapper = await mountSystems(PARTICIPANT_ID)

    const rows = wrapper.findAll('[data-testid="participant-system-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].get('[data-testid="participant-system-note"]').text()).toBe('Production TMS')
    expect(rows[1].get('[data-testid="participant-system-note"]').text()).toBe('Retired WMS')
    expect(rows[0].classes()).not.toContain('opacity-60')
    expect(rows[1].classes()).toContain('opacity-60')
    expect(wrapper.get('[data-testid="participant-systems-footer-note"]').text()).toBe(
      'Archived systems stay in this list for the record. Their credentials no longer work.',
    )
  })

  it('labels an active system ACTIVE (rendered uppercase) in en-GB', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([system()])
    const wrapper = await mountSystems(PARTICIPANT_ID)

    const chip = wrapper.get('[data-testid="participant-system-status"]')
    expect(chip.text()).toBe('Active')
  })

  it('says "network" and not "dataspace" in the Add system modal body (en-GB)', async () => {
    const wrapper = await openModal()

    const body = wrapper.get('[data-testid="add-system-modal"] p').text()
    expect(body).toContain('network')
    expect(body.toLowerCase()).not.toContain('dataspace')
  })

  it('reads "No systems registered yet" as the empty-state heading', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([])
    const wrapper = await mountSystems(PARTICIPANT_ID)

    expect(wrapper.get('[data-testid="participant-systems-empty"]').text()).toContain('No systems registered yet')
  })

  it('shows the Service unavailable component when the systems load fails', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockRejectedValue(new Error('boom'))
    const wrapper = await mountSystems(PARTICIPANT_ID)

    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
  })


  it('Retry on Service unavailable loads the systems again', async () => {
    const load = vi.spyOn(onboardingDataSource, 'listMySystems').mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountSystems(PARTICIPANT_ID)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()

    expect(load).toHaveBeenCalledTimes(2)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
  })

  it('keeps a failed Add system inline and does not swap the screen for Service unavailable', async () => {
    vi.spyOn(onboardingDataSource, 'createMySystem').mockRejectedValue(new Error('boom'))
    const wrapper = await openModal()
    await wrapper.get('[data-testid="field-add-system-name"]').setValue('A system')
    await wrapper.get('[data-testid="add-system-modal"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="add-system-error"]').exists()).toBe(true)
    expect(wrapper.findComponent(ServiceUnavailable).exists()).toBe(false)
  })

  it('draws Add system as a non-pill button without an icon', async () => {
    const wrapper = await mountSystems(PARTICIPANT_ID)

    const button = wrapper.get('[data-testid="add-system-button"]')
    expect(button.find('svg').exists()).toBe(false)
    expect(button.classes()).toContain('rounded-[9px]')
    expect(button.classes()).not.toContain('rounded-full')
  })

  it('sits the modal buttons in a canvas footer band beside the form body, not inside its padding', async () => {
    const wrapper = await openModal()

    const cancel = wrapper.get('[data-testid="add-system-cancel"]')
    const submit = wrapper.get('[data-testid="add-system-submit"]')
    const footer = cancel.element.parentElement as HTMLElement
    expect(footer.contains(submit.element)).toBe(true)
    expect(footer.classList.contains('bg-canvas')).toBe(true)
    const body = wrapper.get('[data-testid="add-system-form-body"]').element
    expect(body.contains(footer)).toBe(false)
    expect(footer.parentElement).toBe(body.parentElement)
  })

  it('draws Cancel as a bordered secondary button', async () => {
    const wrapper = await openModal()

    const classes = wrapper.get('[data-testid="add-system-cancel"]').classes()
    expect(classes).toContain('border')
    expect(classes).toContain('rounded-[9px]')
  })

  it('puts the optional marker in its own right-aligned element on the Note label', async () => {
    const wrapper = await openModal()

    const label = wrapper.get('label[for="system-note"]')
    expect(label.classes()).toContain('flex')
    expect(label.classes()).toContain('justify-between')
    expect(wrapper.get('[data-testid="add-system-note-optional"]').text()).toBe('(optional)')
    expect(wrapper.get('[data-testid="add-system-note-label"]').text()).toBe('Note / reference')
  })

  it('reads "Noch keine Systeme registriert" as the de-DE empty-state heading', async () => {
    i18n.global.locale.value = 'de-DE'
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([])
    const wrapper = await mountSystems(PARTICIPANT_ID)

    expect(wrapper.get('[data-testid="participant-systems-empty"]').text()).toContain('Noch keine Systeme registriert')
  })
})

describe('ParticipantSystemsView responsive layout', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('pads 20px on mobile, 28px from tablet, and keeps its desktop 40px by 32px at wide', async () => {
    const wrapper = await mountSystems(PARTICIPANT_ID)

    expectLayoutTiers(wrapper.get('[data-testid="participant-systems"]').classes(), {
      mobile: ['px-5', 'py-5'],
      tablet: ['px-7', 'py-7'],
      wide: ['px-10', 'py-8'],
    })
    expectWideSet(wrapper.get('[data-testid="participant-systems"]').classes(), ['px-10', 'py-8'], {
      shadowed: ['px-5', 'py-5', 'px-7', 'py-7'],
    })
  })

  it('stacks each system row on mobile and sets it in a row from tablet', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([
      { id: 'sys-1', name: 'System 1', clientId: 'system-sys-1', keycloakClientId: 'client-1', participantId: PARTICIPANT_ID, archived: false },
    ])

    const wrapper = await mountSystems(PARTICIPANT_ID)

    const row = wrapper.get('[data-testid="participant-system-row"]')
    expectLayoutTiers(row.classes(), {
      mobile: ['flex', 'flex-col', 'items-start', 'gap-3'],
      tablet: ['flex-row', 'items-center', 'gap-4'],
    })
    expectWideSet(
      row.classes(),
      ['flex', 'items-center', 'gap-4', 'rounded-[13px]', 'border', 'border-line', 'bg-surface', 'px-5', 'py-4'],
      { shadowed: ['flex-col', 'items-start', 'gap-3'], defaults: ['flex-row'] },
    )
    expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
  })

  it('stretches the system text block below desktop so a long name truncates inside the card', async () => {
    vi.spyOn(onboardingDataSource, 'listMySystems').mockResolvedValue([
      { id: 'sys-1', name: 'System 1', clientId: 'system-sys-1', keycloakClientId: 'client-1', participantId: PARTICIPANT_ID, archived: false },
    ])

    const wrapper = await mountSystems(PARTICIPANT_ID)

    const classes = wrapper.get('[data-testid="participant-system-text"]').classes()
    expect(classes).toContain('min-w-0')
    expect(classes).toContain('self-stretch')
    expect(classes).toContain('desktop:self-auto')
  })
})
