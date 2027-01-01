import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

import { routes } from '@/router'
import { i18n } from '@/i18n'
import { registerApplicant } from '@/data/publicIntake'
import { onboardingDataSource } from '@/data'
import { reauthenticate } from '@/auth'
import { fullPageNavigate } from '@/lib/navigation'
import { LEGAL_NAME_MAX_LENGTH } from '@/lib/validationLimits'
import { STOCK_PREFIX } from '@/__tests__/responsiveContract'

vi.mock('@/data/publicIntake', () => ({ registerApplicant: vi.fn() }))
vi.mock('@/auth', () => ({
  reauthenticate: vi.fn(),
  fetchCurrentUser: vi.fn().mockResolvedValue('unauthenticated'),
  updateLocale: vi.fn(),
}))
vi.mock('@/lib/navigation', () => ({ fullPageNavigate: vi.fn() }))
const submitMock = vi.mocked(registerApplicant)
const fullPageNavigateMock = vi.mocked(fullPageNavigate)

let router: Router

// Every mountAt() attaches to document.body, so a wrapper that outlives its test keeps
// re-rendering (and its teleported Select overlay with it) into DOM the next beforeEach
// has already removed, which surfaces as an unhandled insertBefore rejection. Unmount
// must run before the body is emptied (beforeEach below), never after a manual wipe: wiping
// first leaves the teleport target gone and breaks the unmount itself.
enableAutoUnmount(afterEach)

/** Mount the real router-view so :country props flow from the route (and the
 *  country selector's router.replace round-trips back into props). */
async function mountAt(path: string): Promise<VueWrapper> {
  router.push(path)
  await router.isReady()
  const wrapper = mount(
    { template: '<router-view />' },
    { attachTo: document.body, global: { plugins: [router, i18n, PrimeVue] } },
  )
  await flushPromises()
  return wrapper
}

async function fillNl(wrapper: VueWrapper) {
  await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistics B.V.')
  await wrapper.find('[data-testid="field-kvkNumber"]').setValue('70145679')
  await wrapper.find('[data-testid="field-applicantEmail"]').setValue('alice@acme.example')
}

describe('RegisterView (public registration form)', () => {
  beforeEach(() => {
    submitMock.mockReset()
    vi.mocked(reauthenticate).mockReset()
    fullPageNavigateMock.mockReset()
    submitMock.mockResolvedValue({ ok: true, id: 'req-1', applicantUserId: 'sub-1' })
    setActivePinia(createPinia())
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    document.body.innerHTML = ''
  })

  /** The test id of whatever currently holds focus — how "focus the first problem" is observed. */
  function focusedTestId(): string | null | undefined {
    return document.activeElement?.getAttribute('data-testid')
  }

  // COMP-788: the marketing lead, marketing bullets, form title and submit
  // button carry named tokens (`text-body-lg`, `text-body`,
  // `text-modal-title`), not the arbitrary `text-[16px]` / `text-[14.5px]` /
  // `text-[20px]` literals swept off this file.
  it('renders the marketing lead, bullets, form title and submit button with named tokens, not arbitrary literals', async () => {
    const wrapper = await mountAt('/register/nl')

    const lead = wrapper.get('p.text-body-lg')
    expect(lead.classes()).not.toContain('text-[16px]')

    const bullet = wrapper.get('li.text-body')
    expect(bullet.classes()).not.toContain('text-[14.5px]')

    const formTitle = wrapper.get('h2.text-modal-title')
    expect(formTitle.classes()).not.toContain('text-[20px]')

    const submit = wrapper.get('[data-testid="submit"]')
    expect(submit.classes()).toContain('text-body')
    expect(submit.classes()).not.toContain('text-[14.5px]')
  })

  it('offers exactly NL, DE and BE in the country selector — France absent', async () => {
    const wrapper = await mountAt('/register/nl')

    const options = wrapper
      .find('[data-testid="country-select"]')
      .findAll('option')
      .map((o) => o.attributes('value'))
    expect(options).toEqual(['NL', 'DE', 'BE'])
    expect(wrapper.text()).not.toContain('France')
  })

  it('renders a single KvK id field for NL', async () => {
    const wrapper = await mountAt('/register/nl')

    expect(wrapper.find('[data-testid="field-kvkNumber"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-enterpriseNumber"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="field-registerCourt"]').exists()).toBe(false)
  })

  it('renders exactly the three register fields for DE', async () => {
    const wrapper = await mountAt('/register/de')

    expect(wrapper.find('[data-testid="field-registerCourt"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-registerType"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-registerNumber"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-kvkNumber"]').exists()).toBe(false)
  })

  it('switches id-field shape when the country selector changes to BE', async () => {
    const wrapper = await mountAt('/register/nl')

    await wrapper.find('[data-testid="country-select"]').setValue('BE')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/register/be')
    expect(wrapper.find('[data-testid="field-enterpriseNumber"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-kvkNumber"]').exists()).toBe(false)
  })

  it('routes a country switch through the intake descriptor, not a client-built path', async () => {
    const descriptorSpy = vi.spyOn(onboardingDataSource, 'lookupIntakeDescriptor')
    const wrapper = await mountAt('/register/nl')
    descriptorSpy.mockClear()

    await wrapper.find('[data-testid="country-select"]').setValue('DE')
    await flushPromises()

    expect(descriptorSpy).toHaveBeenCalledWith('DE')
    // The switch resolves the descriptor once — the subsequent route-change
    // watch must not re-fetch the same country it just navigated to (COMP-810).
    expect(descriptorSpy).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/register/de')
    expect(wrapper.find('[data-testid="field-registerNumber"]').exists()).toBe(true)
    descriptorSpy.mockRestore()
  })

  // COMP-790: blur-time format validation is unchanged — the button no longer goes dead with it,
  // so what these two pin is the inline message appearing and clearing, not submit enablement.
  it('surfaces a malformed KvK inline on blur and clears it once corrected', async () => {
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    const kvk = wrapper.find('[data-testid="field-kvkNumber"]')
    await kvk.setValue('123')
    await kvk.trigger('blur')

    expect(wrapper.find('[data-testid="error-kvkNumber"]').text()).not.toBe('')
    expect(wrapper.find('[data-testid="submit"]').attributes('disabled')).toBeUndefined()

    await kvk.setValue('68750110')
    await kvk.trigger('blur')

    expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(false)
  })

  it('surfaces a domain-less email inline on blur and clears it once corrected', async () => {
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    const email = wrapper.find('[data-testid="field-applicantEmail"]')
    await email.setValue('alice@acme')
    await email.trigger('blur')

    expect(wrapper.find('[data-testid="error-applicantEmail"]').text()).not.toBe('')
    expect(wrapper.find('[data-testid="submit"]').attributes('disabled')).toBeUndefined()

    await email.setValue('alice@acme.example.com')
    await email.trigger('blur')

    expect(wrapper.find('[data-testid="error-applicantEmail"]').exists()).toBe(false)
  })

  // The blur tier runs registrationFieldSpecs' own formatError. These three pin the exact
  // sentence each rule produces — literals from the en-GB catalogue, not a `not.toBe('')` — so
  // a refactor that reaches the wrong spec is not silent. NL was already covered above; DE and
  // BE were not, and DE is the only country whose id fields include a <select> beside the
  // checked text input.
  it('keeps the blur sentence for a malformed KvK, over the cap and a domain-less email', async () => {
    const wrapper = await mountAt('/register/nl')

    const kvk = wrapper.find('[data-testid="field-kvkNumber"]')
    await kvk.setValue('123')
    await kvk.trigger('blur')
    expect(wrapper.find('[data-testid="error-kvkNumber"]').text()).toBe(
      'The KvK number must be exactly 8 digits.',
    )

    // Shape is the whole NL rule: any eight digits clears the blur tier, including the real
    // pre-2008 dossiernummers that a check digit would reject.
    await kvk.setValue('30179544')
    await kvk.trigger('blur')
    expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(false)

    const legalNameField = wrapper.find('[data-testid="field-legalName"]')
    await legalNameField.setValue('A'.repeat(LEGAL_NAME_MAX_LENGTH + 1))
    await legalNameField.trigger('blur')
    expect(wrapper.find('[data-testid="error-legalName"]').text()).toBe(
      `The organisation name must be at most ${LEGAL_NAME_MAX_LENGTH} characters.`,
    )

    const email = wrapper.find('[data-testid="field-applicantEmail"]')
    await email.setValue('alice@acme')
    await email.trigger('blur')
    expect(wrapper.find('[data-testid="error-applicantEmail"]').text()).toBe(
      'Enter an email address with a domain, e.g. name@organisation.com.',
    )
  })

  it('keeps the blur sentence for a non-numeric German register number', async () => {
    const wrapper = await mountAt('/register/de')

    const registerNumber = wrapper.find('[data-testid="field-registerNumber"]')
    await registerNumber.setValue('HRB-12a')
    await registerNumber.trigger('blur')

    expect(wrapper.find('[data-testid="error-registerNumber"]').text()).toBe(
      'The register number must be digits only.',
    )

    await registerNumber.setValue('12345')
    await registerNumber.trigger('blur')

    expect(wrapper.find('[data-testid="error-registerNumber"]').exists()).toBe(false)
  })

  it('keeps both blur sentences for a Belgian enterprise number — shape then check digits', async () => {
    const wrapper = await mountAt('/register/be')

    const enterpriseNumber = wrapper.find('[data-testid="field-enterpriseNumber"]')
    await enterpriseNumber.setValue('12345')
    await enterpriseNumber.trigger('blur')
    expect(wrapper.find('[data-testid="error-enterpriseNumber"]').text()).toBe(
      'The enterprise number must be 10 digits (dots optional).',
    )

    // Correct 10-digit shape, wrong modulo-97 check digits.
    await enterpriseNumber.setValue('0123456780')
    await enterpriseNumber.trigger('blur')
    expect(wrapper.find('[data-testid="error-enterpriseNumber"]').text()).toBe(
      'Enter a valid enterprise number.',
    )

    // 0077.611.975 satisfies the modulo-97 rule, so the message clears.
    await enterpriseNumber.setValue('0077.611.975')
    await enterpriseNumber.trigger('blur')
    expect(wrapper.find('[data-testid="error-enterpriseNumber"]').exists()).toBe(false)
  })

  it('does not nag about a domain-less email before the field has ever been blurred', async () => {
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    const email = wrapper.find('[data-testid="field-applicantEmail"]')
    await email.setValue('alice@acme')

    expect(wrapper.find('[data-testid="error-applicantEmail"]').exists()).toBe(false)
  })

  it('revalidates a domain-less email on input alone once the error is already showing', async () => {
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    const email = wrapper.find('[data-testid="field-applicantEmail"]')
    await email.setValue('alice@acme')
    await email.trigger('blur')

    expect(wrapper.find('[data-testid="error-applicantEmail"]').text()).not.toBe('')

    // Corrected by typing alone, with NO second blur: the error clears reactively on input.
    await email.setValue('alice@acme.example.com')

    expect(wrapper.find('[data-testid="error-applicantEmail"]').exists()).toBe(false)
  })

  it('blocks the POST with a blank email even though every other field is filled', async () => {
    const wrapper = await mountAt('/register/nl')
    await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistics B.V.')
    await wrapper.find('[data-testid="field-kvkNumber"]').setValue('70145679')
    // applicantEmail left blank on purpose — emailDomainAcceptable('') is true, so this pins that
    // presence is enforced separately, with no redundant includes('@') guard.

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(submitMock).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="error-applicantEmail"]').text()).not.toBe('')
    // The email is the only problem, so it is also the first: focus must land on its control.
    expect(focusedTestId()).toBe('field-applicantEmail')
  })

  it('keeps submit reachable on an untouched form — no terms gate here', async () => {
    const wrapper = await mountAt('/register/nl')

    // Terms & conditions are NOT part of the anonymous intake (they belong to the
    // edit-details wizard), so there is no T&C block and nothing to accept.
    expect(wrapper.find('[data-testid="tc-block"]').exists()).toBe(false)
    // COMP-789: never silently block Submit — an incomplete form gets a reason, not a dead button.
    expect(wrapper.find('[data-testid="submit"]').attributes('disabled')).toBeUndefined()
  })

  it('has a hard length cap and blocks the POST for a longer organisation name', async () => {
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    const legalNameField = wrapper.find('[data-testid="field-legalName"]')
    expect(legalNameField.attributes('maxlength')).toBe(String(LEGAL_NAME_MAX_LENGTH))

    await legalNameField.setValue('A'.repeat(128))
    await legalNameField.trigger('blur')

    expect(wrapper.find('[data-testid="error-legalName"]').text()).not.toBe('')

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(submitMock).not.toHaveBeenCalled()
  })

  // bdi-core/portal-shared/design/DESIGN.md § Form validation — the two-tier treatment. Submit is reachable at all
  // times; the loud tier (field errors, summary, focus) appears only once a press has failed.
  describe('two-tier required-field validation', () => {
    it('marks required-but-empty fields subtly, and says nothing loud before a press', async () => {
      const wrapper = await mountAt('/register/nl')

      expect(wrapper.find('[data-testid="required-legalName"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="required-kvkNumber"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="required-applicantEmail"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="error-legalName"]').exists()).toBe(false)
    })

    // COMP-826 — the same two facts the badge gives a sighted reader, given to
    // assistive technology: the field is required, and the badge says why the
    // press did nothing.
    it('exposes required-ness and points each marked control at its own marker', async () => {
      const wrapper = await mountAt('/register/nl')

      for (const field of ['legalName', 'kvkNumber', 'applicantEmail']) {
        const control = wrapper.find(`[data-testid="field-${field}"]`)
        expect(control.attributes('aria-required')).toBe('true')
        // A native `required` would bring back the browser bubble COMP-793 removed.
        expect(control.attributes('required')).toBeUndefined()

        const describedBy = control.attributes('aria-describedby')
        expect(describedBy).toBe(`required-${field}`)
        expect(wrapper.find(`#${describedBy}`).exists()).toBe(true)
      }
    })

    // DE is the only country whose id fields render the <select> branch, which
    // carries its own copy of the aria wiring. Without a DE mount, deleting
    // either attribute there leaves this suite green.
    it('exposes the same required-ness on the DE select and text branches', async () => {
      const wrapper = await mountAt('/register/de')

      for (const field of ['registerCourt', 'registerType', 'registerNumber']) {
        const control = wrapper.find(`[data-testid="field-${field}"]`)
        expect(control.exists()).toBe(true)
        expect(control.attributes('aria-required')).toBe('true')
        expect(control.attributes('required')).toBeUndefined()

        const describedBy = control.attributes('aria-describedby')
        expect(describedBy).toBe(`required-${field}`)
        expect(wrapper.find(`#${describedBy}`).exists()).toBe(true)
      }

      // registerType is a plain <select>, registerCourt a PrimeVue Select
      // (COMP-810, a filterable dropdown at 116 entries), registerNumber a
      // plain input. All three branches must agree on the aria wiring above,
      // which is the whole point of asserting all three here.
      expect(wrapper.find('[data-testid="field-registerType"]').element.tagName).toBe('SELECT')
      // The Select's test id sits on its combobox, the element that takes focus.
      expect(wrapper.find('[data-testid="field-registerCourt"]').attributes('role')).toBe('combobox')
      expect(wrapper.find('[data-testid="field-registerNumber"]').element.tagName).toBe('INPUT')
    })

    // COMP-805 — the loud tier told a sighted reader which fields are wrong and
    // why; these give assistive technology the same two facts on the control
    // itself, and pin that they go away again when the field is corrected.
    it('marks every escalated field invalid and points it at its own message', async () => {
      const wrapper = await mountAt('/register/nl')

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      for (const field of ['legalName', 'kvkNumber', 'applicantEmail']) {
        const control = wrapper.find(`[data-testid="field-${field}"]`)
        expect(control.attributes('aria-invalid')).toBe('true')
        // The red border keys off that same attribute, so it cannot outlive or miss the message.
        expect(control.classes()).toContain('aria-invalid:border-status-rejected')

        const describedBy = control.attributes('aria-describedby')
        expect(describedBy).toBeDefined()
        // The idref must resolve, and to the very sentence rendered beneath the field.
        expect(wrapper.find(`#${describedBy}`).text()).toBe(
          wrapper.find(`[data-testid="error-${field}"]`).text(),
        )
      }
    })

    // The DE id fields are the only ones rendering the <select> branch, which
    // carries its own copy of the aria wiring; without a DE mount, deleting it
    // there leaves this suite green.
    it('wires the same invalid state on the DE select and text branches', async () => {
      const wrapper = await mountAt('/register/de')

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      for (const field of ['registerCourt', 'registerType', 'registerNumber']) {
        const control = wrapper.find(`[data-testid="field-${field}"]`)
        expect(control.attributes('aria-invalid')).toBe('true')

        const describedBy = control.attributes('aria-describedby')
        expect(wrapper.find(`#${describedBy}`).text()).toBe(
          wrapper.find(`[data-testid="error-${field}"]`).text(),
        )
      }

      expect(wrapper.find('[data-testid="field-registerType"]').element.tagName).toBe('SELECT')
    })

    // COMP-868 — the two tiers share one trim-and-skip-empty policy, so a value
    // that is only whitespace has to read the same way on both paths: nothing on
    // blur (the applicant has not entered anything yet), and `missing` — not
    // malformed — in the summary once a press has failed.
    it('treats a whitespace-only value as not-yet-entered on blur and missing in the summary', async () => {
      const wrapper = await mountAt('/register/nl')

      const kvk = wrapper.find('[data-testid="field-kvkNumber"]')
      await kvk.setValue('   ')
      await kvk.trigger('blur')

      expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(false)

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(submitMock).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="summary-kvkNumber"]').text()).toContain(
        i18n.global.t('common.errors.fieldRequired'),
      )
    })

    // COMP-868 — the accessibility call, pinned so it cannot be undone by
    // accident: an erroring control is described by its error sentence ALONE.
    // The required marker is not also announced, because the badge is not even
    // rendered while a message is showing and "this field is required" adds
    // nothing to a sentence that already says what is wrong.
    it('describes an erroring control by its message alone — exactly one idref', async () => {
      const wrapper = await mountAt('/register/nl')

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      for (const field of ['legalName', 'kvkNumber', 'applicantEmail']) {
        const describedBy = wrapper
          .find(`[data-testid="field-${field}"]`)
          .attributes('aria-describedby')

        expect(describedBy).toBe(`message-${field}`)
        expect(describedBy?.split(' ')).toHaveLength(1)
        expect(wrapper.find(`[data-testid="required-${field}"]`).exists()).toBe(false)
      }
    })

    it('clears one field aria state as it is corrected, leaving the others marked', async () => {
      const wrapper = await mountAt('/register/nl')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      // Corrected by typing alone — no second press, no blur.
      await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistics B.V.')

      const corrected = wrapper.find('[data-testid="field-legalName"]')
      expect(corrected.attributes('aria-invalid')).toBeUndefined()
      expect(corrected.attributes('aria-describedby')).toBeUndefined()

      const stillMissing = wrapper.find('[data-testid="field-kvkNumber"]')
      expect(stillMissing.attributes('aria-invalid')).toBe('true')
      expect(stillMissing.attributes('aria-describedby')).toBeDefined()
    })

    it('marks a field invalid from a blur message alone, before any press', async () => {
      const wrapper = await mountAt('/register/nl')

      const kvk = wrapper.find('[data-testid="field-kvkNumber"]')
      await kvk.setValue('123')
      await kvk.trigger('blur')

      expect(wrapper.find('[data-testid="field-kvkNumber"]').attributes('aria-invalid')).toBe('true')

      await kvk.setValue('68750110')
      await kvk.trigger('blur')

      expect(
        wrapper.find('[data-testid="field-kvkNumber"]').attributes('aria-invalid'),
      ).toBeUndefined()
    })

    it('lands focus on the field an activated summary entry names', async () => {
      const wrapper = await mountAt('/register/nl')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      // Focus starts on the first problem; the entry must be able to move it elsewhere.
      expect(focusedTestId()).toBe('field-legalName')

      await wrapper.find('[data-testid="jump-applicantEmail"]').trigger('click')

      expect(focusedTestId()).toBe('field-applicantEmail')
    })

    it('drops the marker reference once a field is filled, leaving no dangling idref', async () => {
      const wrapper = await mountAt('/register/nl')

      await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistics B.V.')

      const control = wrapper.find('[data-testid="field-legalName"]')
      expect(control.attributes('aria-required')).toBe('true')
      expect(control.attributes('aria-describedby')).toBeUndefined()
    })

    it('drops a field marker as soon as that field is filled', async () => {
      const wrapper = await mountAt('/register/nl')

      await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistics B.V.')

      expect(wrapper.find('[data-testid="required-legalName"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="required-kvkNumber"]').exists()).toBe(true)
    })

    it('answers a press on an untouched form with field errors, a summary and focus, and no POST', async () => {
      const wrapper = await mountAt('/register/nl')

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(submitMock).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="error-legalName"]').text()).not.toBe('')
      expect(wrapper.find('[data-testid="error-kvkNumber"]').text()).not.toBe('')
      expect(wrapper.find('[data-testid="error-applicantEmail"]').text()).not.toBe('')
      expect(wrapper.findAll('[data-testid^="summary-"]')).toHaveLength(3)
      expect(focusedTestId()).toBe('field-legalName')
    })

    it('escalates only the fields still missing after a partial fill', async () => {
      const wrapper = await mountAt('/register/nl')
      await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistics B.V.')
      await wrapper.find('[data-testid="field-applicantEmail"]').setValue('alice@acme.example')

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(submitMock).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="error-legalName"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="error-applicantEmail"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="error-kvkNumber"]').text()).not.toBe('')
      expect(wrapper.findAll('[data-testid^="summary-"]')).toHaveLength(1)
      expect(focusedTestId()).toBe('field-kvkNumber')
    })

    it('escalates an ignored blur-time format message into the same summary as the empty fields', async () => {
      const wrapper = await mountAt('/register/nl')
      const kvk = wrapper.find('[data-testid="field-kvkNumber"]')
      await kvk.setValue('123')
      await kvk.trigger('blur')

      const blurMessage = wrapper.find('[data-testid="error-kvkNumber"]').text()
      expect(blurMessage).not.toBe('')
      expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(false)

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(submitMock).not.toHaveBeenCalled()
      // Unchanged sentence, now in the loud tier and listed alongside the empty required fields.
      expect(wrapper.find('[data-testid="error-kvkNumber"]').text()).toBe(blurMessage)
      expect(wrapper.find('[data-testid="summary-kvkNumber"]').text()).toContain(blurMessage)
      expect(wrapper.findAll('[data-testid^="summary-"]')).toHaveLength(3)
      expect(focusedTestId()).toBe('field-legalName')
    })

    it('clears the loud tier as the applicant fixes the fields it named', async () => {
      const wrapper = await mountAt('/register/nl')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      await fillNl(wrapper)

      expect(wrapper.find('[data-testid="validation-summary"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="error-legalName"]').exists()).toBe(false)
    })

    it('POSTs once the form is valid, with no summary left behind', async () => {
      const wrapper = await mountAt('/register/nl')
      await wrapper.find('form').trigger('submit')
      await flushPromises()
      expect(submitMock).not.toHaveBeenCalled()

      await fillNl(wrapper)
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(submitMock).toHaveBeenCalledOnce()
      expect(fullPageNavigateMock).toHaveBeenCalledWith('/reset-credentials?request-id=req-1&sub=sub-1')
    })

    it('issues no second POST while the first is still in flight', async () => {
      let release: (value: { ok: true; id: string }) => void = () => {}
      submitMock.mockReturnValue(
        new Promise<{ ok: true; id: string }>((resolve) => {
          release = resolve
        }),
      )
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)

      await wrapper.find('form').trigger('submit')
      await wrapper.find('form').trigger('submit')

      expect(submitMock).toHaveBeenCalledOnce()

      release({ ok: true, id: 'req-1' })
      await flushPromises()
    })
  })

  it('POSTs to the country-matched ctn path without an applicantName', async () => {
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(submitMock).toHaveBeenCalledOnce()
    const [country, endpoint, payload] = submitMock.mock.calls[0]
    expect(country).toBe('NL')
    expect(endpoint).toBe('/api/v1/onboarding/ctn-nl')
    expect(endpoint).not.toContain('/start')
    expect(payload).toMatchObject({
      legalName: 'Acme Logistics B.V.',
      kvkNumber: '70145679',
      applicantEmail: 'alice@acme.example',
    })
    expect(payload).not.toHaveProperty('applicantName')
    expect(payload).not.toHaveProperty('role')
    expect(payload).not.toHaveProperty('phone')
  })

  it('leaves the SPA for Keycloak reset-credentials on a successful submit', async () => {
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(fullPageNavigateMock).toHaveBeenCalledWith('/reset-credentials?request-id=req-1&sub=sub-1')
  })

  it('sends a claimed account (no applicant user id) to log in on the new request, not to reset-credentials', async () => {
    submitMock.mockResolvedValue({ ok: true, id: 'req-1' })
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(reauthenticate).toHaveBeenCalledWith('/my-requests/apply?requestId=req-1')
    expect(fullPageNavigateMock).not.toHaveBeenCalled()
  })

  it('opens the new request in the wizard without leaving the portal when the applicant is already signed in', async () => {
    submitMock.mockResolvedValue({ ok: true, id: 'req-1', alreadySignedIn: true })
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('my-request-apply')
    expect(router.currentRoute.value.query).toEqual({ requestId: 'req-1' })
    expect(reauthenticate).not.toHaveBeenCalled()
    expect(fullPageNavigateMock).not.toHaveBeenCalled()
  })

  it('maps a per-field error to its control inline', async () => {
    submitMock.mockResolvedValue({
      ok: false,
      status: 400,
      detail: 'Validation failed',
      fieldErrors: [{ field: 'kvkNumber', message: 'must be 8 digits', key: 'onboarding.validation.kvkNumber.pattern' }],
    })
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="error-kvkNumber"]').text()).toBe(
      i18n.global.t('onboarding.validation.kvkNumber.pattern'),
    )
    expect(wrapper.find('[data-testid="form-error"]').exists()).toBe(false)
    expect(router.currentRoute.value.name).toBe('register')
  })

  it('renders a form-level banner from problem.detail on a 409 duplicate', async () => {
    submitMock.mockResolvedValue({
      ok: false,
      status: 409,
      detail: 'An application for this company number is already in progress.',
      fieldErrors: [],
    })
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    // No problem code: the translated generic sentence, never the backend's English detail.
    expect(wrapper.find('[data-testid="form-error"]').text()).toBe(i18n.global.t('public.register.errorFallback'))
  })

  describe('in nl-NL', () => {
    beforeEach(() => {
      i18n.global.locale.value = 'nl-NL'
    })

    it('words a field violation by its key in Dutch, not the backend message', async () => {
      submitMock.mockResolvedValue({
        ok: false,
        status: 400,
        code: 'validation',
        fieldErrors: [
          { field: 'kvkNumber', message: 'must be 8 digits', key: 'onboarding.validation.kvkNumber.pattern' },
        ],
      })
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[data-testid="error-kvkNumber"]').text()).toBe('moet uit 8 cijfers bestaan')
    })

    it('words a violation with an unknown key as the generic Dutch field sentence', async () => {
      submitMock.mockResolvedValue({
        ok: false,
        status: 400,
        fieldErrors: [{ field: 'kvkNumber', message: 'English only', key: 'onboarding.validation.brandNew' }],
      })
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[data-testid="error-kvkNumber"]').text()).toBe('Dit veld is niet geldig.')
    })

    it('words a raw duplicate-request 409 body in Dutch, through the real publicIntake code derivation', async () => {
      const { submitRegistration: realSubmit } = await vi.importActual<typeof import('@/data/publicIntake')>(
        '@/data/publicIntake',
      )
      const body = {
        type: 'urn:asr:problem:duplicate-request',
        detail: 'An onboarding request for KvK 70145679 is already in progress',
      }
      const stubFetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify(body), { status: 409, headers: { 'Content-Type': 'application/problem+json' } }),
      )
      submitMock.mockImplementation((_country, endpoint, payload) => realSubmit(endpoint, payload, stubFetch as typeof fetch))
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[data-testid="form-error"]').text()).toBe(
        'Er is al een aanvraag voor deze organisatie in behandeling.',
      )
    })

    it('words a duplicate-request 409 in Dutch, not the backend detail', async () => {
      submitMock.mockResolvedValue({
        ok: false,
        status: 409,
        type: 'urn:asr:problem:duplicate-request',
        code: 'duplicate-request',
        detail: 'An onboarding request for KvK 70145679 is already in progress',
        fieldErrors: [],
      })
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[data-testid="form-error"]').text()).toBe(
        'Er is al een aanvraag voor deze organisatie in behandeling.',
      )
    })
  })

  describe('the participant-exists refusal', () => {
    const ACTIVE_PARTICIPANT_EXISTS = 'urn:asr:problem:active-participant-exists'

    function refuseAsActiveParticipant(detail: string) {
      submitMock.mockResolvedValue({
        ok: false,
        status: 409,
        type: ACTIVE_PARTICIPANT_EXISTS,
        detail,
        fieldErrors: [],
      })
    }

    async function submitForm(wrapper: VueWrapper) {
      await wrapper.find('form').trigger('submit')
      await flushPromises()
    }

    it('names the KvK number as entered in a translated sentence, not the backend detail', async () => {
      refuseAsActiveParticipant(
        'A participant already exists for business register identifier 49158372 (urn:asr:problem:active-participant-exists).',
      )
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)
      await wrapper.find('[data-testid="field-kvkNumber"]').setValue('49158372')

      await submitForm(wrapper)

      expect(wrapper.get('[data-testid="form-error"]').text()).toBe(
        'KvK number 49158372 is already registered as a participant.',
      )
    })

    /** The backend's own English detail, carrying exactly the words the applicant must not see. */
    const BACKEND_DETAIL =
      'A participant already exists for business register identifier (Handelsregister) urn:asr:problem:active-participant-exists.'

    /** A court option whose value differs from its label, so rendering the value is detectable. */
    const COURT = { value: 'MUC-01', label: 'Amtsgericht München' }

    function stubCourtOptions() {
      vi.spyOn(onboardingDataSource, 'lookupIntakeDescriptor').mockResolvedValue({
        entryUrl: '/register/de',
        fieldOptions: { registerCourt: [COURT] },
      })
    }

    afterEach(() => {
      vi.mocked(onboardingDataSource.lookupIntakeDescriptor).mockRestore?.()
    })

    async function fillWithKvk(wrapper: VueWrapper) {
      await fillNl(wrapper)
      await wrapper.find('[data-testid="field-kvkNumber"]').setValue('49158372')
    }

    async function fillBe(wrapper: VueWrapper, enterpriseNumber: string) {
      await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistics BV')
      await wrapper.find('[data-testid="field-enterpriseNumber"]').setValue(enterpriseNumber)
      await wrapper.find('[data-testid="field-applicantEmail"]').setValue('alice@acme.example')
    }

    async function fillDe(wrapper: VueWrapper) {
      await wrapper.get('[data-testid="field-registerCourt"]').trigger('click')
      await flushPromises()
      const option = Array.from(document.body.querySelectorAll('li.p-select-option')).find(
        (candidate) => candidate.textContent?.includes(COURT.label),
      )!
      // PrimeVue's Select picks an option on mousedown, not click.
      await new DOMWrapper(option).trigger('mousedown')
      await flushPromises()
      await wrapper.find('[data-testid="field-legalName"]').setValue('Acme Logistik GmbH')
      await wrapper.find('[data-testid="field-registerType"]').setValue('HRB')
      await wrapper.find('[data-testid="field-registerNumber"]').setValue('12345')
      await wrapper.find('[data-testid="field-applicantEmail"]').setValue('alice@acme.example')
    }

    it.each([
      ['nl-NL', 'KvK-nummer 49158372 is al geregistreerd als deelnemer.'],
      ['de-DE', 'KvK-Nummer 49158372 ist bereits als Teilnehmer registriert.'],
    ])('names the KvK number under the %s field label', async (language, expected) => {
      i18n.global.locale.value = language as typeof i18n.global.locale.value
      refuseAsActiveParticipant(BACKEND_DETAIL)
      const wrapper = await mountAt('/register/nl')
      await fillWithKvk(wrapper)

      await submitForm(wrapper)

      expect(wrapper.get('[data-testid="form-error"]').text()).toBe(expected)
    })

    it.each(['0314.595.348', '0314595348'])(
      'names the BE enterprise number exactly as typed (%s)',
      async (enterpriseNumber) => {
        refuseAsActiveParticipant(BACKEND_DETAIL)
        const wrapper = await mountAt('/register/be')
        await fillBe(wrapper, enterpriseNumber)

        await submitForm(wrapper)

        expect(wrapper.get('[data-testid="form-error"]').text()).toBe(
          `Ondernemingsnummer ${enterpriseNumber} is already registered as a participant.`,
        )
      },
    )

    it.each([
      [
        'en-GB',
        'Register number HRB 12345 (Amtsgericht München) is already registered as a participant.',
      ],
      ['nl-NL', 'Registernummer HRB 12345 (Amtsgericht München) is al geregistreerd als deelnemer.'],
      [
        'de-DE',
        'Registernummer HRB 12345 (Amtsgericht München) ist bereits als Teilnehmer registriert.',
      ],
    ])(
      'names the DE register type, number and the court by its display label, not its value (%s)',
      async (language, expected) => {
        i18n.global.locale.value = language as typeof i18n.global.locale.value
        stubCourtOptions()
        refuseAsActiveParticipant(BACKEND_DETAIL)
        const wrapper = await mountAt('/register/de')
        await fillDe(wrapper)

        await submitForm(wrapper)

        const banner = wrapper.get('[data-testid="form-error"]').text()
        expect(banner).toBe(expected)
        expect(banner).not.toContain(COURT.value)
      },
    )

    const MATRIX = (['NL', 'BE', 'DE'] as const).flatMap((country) =>
      (['en-GB', 'nl-NL', 'de-DE'] as const).map((language) => [country, language] as const),
    )

    it.each(MATRIX)(
      'never shows the URN or the backend register wording (%s, %s)',
      async (country, language) => {
        stubCourtOptions()
        i18n.global.locale.value = language
        refuseAsActiveParticipant(BACKEND_DETAIL)
        const wrapper = await mountAt(`/register/${country.toLowerCase()}`)
        if (country === 'NL') await fillWithKvk(wrapper)
        if (country === 'BE') await fillBe(wrapper, '0314.595.348')
        if (country === 'DE') await fillDe(wrapper)

        await submitForm(wrapper)

        const banner = wrapper.get('[data-testid="form-error"]').text().toLowerCase()
        expect(banner).not.toBe('')
        expect(banner).not.toContain('urn:')
        expect(banner).not.toContain('business register identifier')
        expect(banner).not.toContain('handelsregister')
      },
    )

    it.each([
      ['another problem type', 'urn:asr:problem:duplicate-onboarding-request'],
      ['no problem type', undefined],
    ])('shows the translated fallback, not the problem detail, for a 409 with %s', async (_case, type) => {
      submitMock.mockResolvedValue({
        ok: false,
        status: 409,
        type,
        code: type?.slice(type.lastIndexOf(':') + 1),
        detail: 'An application for this company number is already in progress.',
        fieldErrors: [],
      })
      const wrapper = await mountAt('/register/nl')
      await fillWithKvk(wrapper)

      await submitForm(wrapper)

      expect(wrapper.get('[data-testid="form-error"]').text()).toBe(i18n.global.t('public.register.errorFallback'))
    })

    it('submits once and keeps the entered values so the applicant can correct the identifier', async () => {
      refuseAsActiveParticipant(BACKEND_DETAIL)
      const wrapper = await mountAt('/register/nl')
      await fillWithKvk(wrapper)

      await submitForm(wrapper)

      expect(submitMock).toHaveBeenCalledTimes(1)
      const value = (testId: string) =>
        (wrapper.get(`[data-testid="${testId}"]`).element as HTMLInputElement).value
      expect(value('field-kvkNumber')).toBe('49158372')
      expect(value('field-legalName')).toBe('Acme Logistics B.V.')
      expect(value('field-applicantEmail')).toBe('alice@acme.example')
      expect(router.currentRoute.value.name).toBe('register')
    })
  })

  // The public surface's switcher is the real LocaleSelector in the shell
  // header, so this view carries no locale affordance of its own — one home
  // for it, not two that can disagree.
  it('carries no ad-hoc locale buttons of its own', async () => {
    const wrapper = await mountAt('/register/nl')

    expect(wrapper.findAll('[data-testid^="locale-"]')).toHaveLength(0)
  })

  // There is one login entry point, and it resolves its target after the IdP
  // answers, so a hostname-gated door straight into the admin shell would have
  // nothing to do.
  it('offers no localhost-only admin entry', async () => {
    const wrapper = await mountAt('/register/nl')

    expect(wrapper.find('[data-testid="admin-login"]').exists()).toBe(false)
  })

  it('renders the register form in place at the landing `/`, defaulting to NL', async () => {
    const wrapper = await mountAt('/')

    expect(wrapper.find('[data-testid="register-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-kvkNumber"]').exists()).toBe(true)
  })

  // An anonymous visitor's space is unknowable here, so the entry aims at the
  // dispatch route and lets it resolve after the round-trip.
  it('sends the login entry into the code flow at the post-login dispatch route', async () => {
    const wrapper = await mountAt('/')

    await wrapper.find('[data-testid="member-login"]').trigger('click')
    await flushPromises()

    expect(reauthenticate).toHaveBeenCalledWith('/home')
  })

  describe('a server message that names a field goes when that field changes', () => {
    const refuseAsActiveParticipant = () =>
      submitMock.mockResolvedValue({
        ok: false,
        status: 409,
        type: 'urn:asr:problem:active-participant-exists',
        detail: 'A participant already exists.',
        fieldErrors: [],
      })
    const refuseKvk = () =>
      submitMock.mockResolvedValue({
        ok: false,
        status: 400,
        detail: 'Validation failed',
        fieldErrors: [
          { field: 'kvkNumber', message: 'must be 8 digits', key: 'onboarding.validation.kvkNumber.pattern' },
        ],
      })
    const refuseAsDuplicateRequest = () =>
      submitMock.mockResolvedValue({
        ok: false,
        status: 409,
        detail: 'An application for this company number is already in progress.',
        fieldErrors: [],
      })
    async function submit(wrapper: VueWrapper) {
      await wrapper.find('form').trigger('submit')
      await flushPromises()
    }

    it('removes the participant-exists refusal when an identifier field changes, with no blur', async () => {
      refuseAsActiveParticipant()
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)
      await submit(wrapper)
      expect(wrapper.find('[data-testid="form-error"]').exists()).toBe(true)

      await wrapper.find('[data-testid="field-kvkNumber"]').setValue('70145680')
      await flushPromises()

      expect(wrapper.find('[data-testid="form-error"]').exists()).toBe(false)
    })

    it('removes the inline error of an identifier field when that field changes', async () => {
      refuseKvk()
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)
      await submit(wrapper)
      expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(true)

      await wrapper.find('[data-testid="field-kvkNumber"]').setValue('70145680')
      await flushPromises()

      expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(false)
    })

    it('keeps a client format error that still applies while the identifier is retyped, with no blur', async () => {
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)
      const kvk = wrapper.find('[data-testid="field-kvkNumber"]')
      await kvk.setValue('123')
      await kvk.trigger('blur')
      expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(true)

      await kvk.setValue('1234')
      await flushPromises()

      expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(true)
    })

    it('keeps a refusal that names no field through changes to every field', async () => {
      refuseAsDuplicateRequest()
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)
      await submit(wrapper)
      const banner = i18n.global.t('public.register.errorFallback')
      expect(wrapper.find('[data-testid="form-error"]').text()).toBe(banner)

      await wrapper.find('[data-testid="field-legalName"]').setValue('Other B.V.')
      await wrapper.find('[data-testid="field-applicantEmail"]').setValue('bob@acme.example')
      await wrapper.find('[data-testid="field-kvkNumber"]').setValue('70145680')
      await flushPromises()

      expect(wrapper.find('[data-testid="form-error"]').text()).toBe(banner)
    })

    it('shows the participant-exists refusal again on the next submit, and a field error a later submit returns', async () => {
      refuseAsActiveParticipant()
      const wrapper = await mountAt('/register/nl')
      await fillNl(wrapper)
      await submit(wrapper)
      await wrapper.find('[data-testid="field-kvkNumber"]').setValue('70145680')
      await flushPromises()
      expect(wrapper.find('[data-testid="form-error"]').exists()).toBe(false)

      await submit(wrapper)
      expect(wrapper.find('[data-testid="form-error"]').exists()).toBe(true)

      refuseKvk()
      await submit(wrapper)
      expect(wrapper.find('[data-testid="error-kvkNumber"]').exists()).toBe(true)
    })
  })

  it('falls back to a form-level message for an error field with no control', async () => {
    submitMock.mockResolvedValue({
      ok: false,
      status: 400,
      detail: 'Validation failed',
      fieldErrors: [{ field: 'somethingElse', message: 'name is required' }],
    })
    const wrapper = await mountAt('/register/nl')
    await fillNl(wrapper)

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="form-error"]').text()).toBe(i18n.global.t('public.register.errors.fieldInvalid'))
  })

  /**
   * The public register screen is one of the two responsive surfaces
   * (TDR-CORE-0048), and it collapses on the app's single `desktop` breakpoint
   * token. Asserting the absence of a stock prefix matters as much as the
   * presence of the token: with Tailwind's stock scale dropped, a leftover
   * `lg:` or `sm:` compiles to nothing and the screen silently stays collapsed.
   */
  describe('responsive collapse', () => {
    it('splits into two columns only above the desktop breakpoint', async () => {
      const wrapper = await mountAt('/register/nl')

      // By its own handle, not as the screen root's first child: a wrapper
      // element added for spacing would have retargeted this at whatever div
      // happened to be first and reported a collapse failure the layout had not
      // suffered.
      const grid = wrapper.get('[data-testid="register-split"]')
      expect(grid.classes()).toContain('grid-cols-1')
      expect(grid.classes()).toContain('desktop:grid-cols-[1.05fr_0.95fr]')
    })

    it('carries no stock responsive prefix anywhere in the rendered screen', async () => {
      const wrapper = await mountAt('/register/nl')

      expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
    })
  })

  /**
   * The country + identifier fields share ONE grid across all three countries,
   * so a collapse written for Germany's 2x2 would silently re-lay-out the
   * single-field NL and BE rows too. Germany is the only country whose block
   * has enough fields to need it, so the collapse is bound to that path and the
   * other two are pinned against exactly the classes they carry today.
   */
  describe('the German identifier block', () => {
    /**
     * The grid the country selector and the identifier fields share, by its own
     * handle.
     *
     * It used to be reached as the country selector's nearest enclosing `div`,
     * which made every assertion below depend on the nesting between the two: a
     * wrapper element added for spacing, or a field moved one level in, would
     * have retargeted them at whatever `div` happened to be closest and reported
     * a layout failure the layout had not suffered.
     */
    function identifierBlock(wrapper: VueWrapper): string[] {
      return wrapper.get('[data-testid="identifier-grid"]').classes()
    }

    it('collapses to one column below the desktop breakpoint, 2x2 above it', async () => {
      const wrapper = await mountAt('/register/de')

      const classes = identifierBlock(wrapper)
      expect(classes).toContain('grid')
      expect(classes).toContain('grid-cols-1')
      expect(classes).toContain('desktop:grid-cols-2')
      expect(classes).toContain('gap-[14px]')
      expect(classes).not.toContain('grid-cols-2')
    })

    it.each(['nl', 'be'])('leaves the %s block on its unconditional single row', async (path) => {
      const wrapper = await mountAt(`/register/${path}`)

      expect(identifierBlock(wrapper).sort()).toEqual(
        ['gap-[14px]', 'grid', 'grid-cols-2'].sort(),
      )
    })
  })

  describe('the DE register-court dropdown (COMP-810)', () => {
    /** Opens the PrimeVue Select and returns its teleported option `<li>`s. */
    async function openCourtDropdown(wrapper: VueWrapper) {
      await wrapper.get('[data-testid="field-registerCourt"]').trigger('click')
      await flushPromises()
      return Array.from(document.body.querySelectorAll('li.p-select-option'))
    }

    it('renders a filterable Select of the descriptor`s court list, not a plain select', async () => {
      const wrapper = await mountAt('/register/de')

      const control = wrapper.get('[data-testid="field-registerCourt"]')
      expect(control.attributes('role')).toBe('combobox')
      expect(control.element.closest('.p-select')).not.toBeNull()

      const options = await openCourtDropdown(wrapper)
      expect(options.length).toBeGreaterThan(0)
      // Every option label carries the "Amtsgericht" prefix; the payload never does.
      for (const option of options) {
        expect(option.textContent).toContain('Amtsgericht')
      }
      expect(document.body.querySelector('input.p-select-filter')).not.toBeNull()
    })

    it('selecting a court posts the bare value, never the decorated label', async () => {
      const wrapper = await mountAt('/register/de')

      const options = await openCourtDropdown(wrapper)
      const münchen = options.find((option) => option.textContent?.includes('München'))!
      // PrimeVue's Select picks an option on mousedown, not click.
      await new DOMWrapper(münchen).trigger('mousedown')
      await flushPromises()

      await wrapper.find('[data-testid="field-legalName"]').setValue('Nieuwe Handel B.V.')
      await wrapper.find('[data-testid="field-registerType"]').setValue('HRB')
      await wrapper.find('[data-testid="field-registerNumber"]').setValue('12345')
      await wrapper.find('[data-testid="field-applicantEmail"]').setValue('a@b.example')
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(submitMock).toHaveBeenCalled()
      const [, , payload] = submitMock.mock.calls[0]
      expect((payload as Record<string, unknown>).registerCourt).toBe('München')
    })

    it('offers no free-text entry — no custom value can be submitted', async () => {
      const wrapper = await mountAt('/register/de')

      // No native <input> or <select> renders for this field at all — only the
      // PrimeVue Select's own non-editable combobox.
      const control = wrapper.get('[data-testid="field-registerCourt"]')
      const select = control.element.closest('.p-select')!
      expect(select.querySelector('input:not(.p-select-filter)')).toBeNull()
      expect(select.querySelector('select')).toBeNull()
      expect(control.element.tagName).not.toBe('INPUT')
    })

    it('treats an unselected court as required-but-empty: subtle before a press, loud after', async () => {
      const wrapper = await mountAt('/register/de')

      expect(wrapper.find('[data-testid="required-registerCourt"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="error-registerCourt"]').exists()).toBe(false)

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[data-testid="error-registerCourt"]').text()).not.toBe('')
      expect(wrapper.get('[data-testid="validation-summary"]').text()).toContain('Register court')
    })

    it('lands focus on register court after a failed submit and on summary link click', async () => {
      const wrapper = await mountAt('/register/de')

      await wrapper.find('[data-testid="field-legalName"]').setValue('Acme GmbH')
      await wrapper.find('[data-testid="field-registerType"]').setValue('HRB')
      await wrapper.find('[data-testid="field-registerNumber"]').setValue('12345')
      await wrapper.find('[data-testid="field-applicantEmail"]').setValue('contact@acme.de')

      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(wrapper.find('[data-testid="error-registerCourt"]').text()).not.toBe('')
      expect(wrapper.findAll('[data-testid^="summary-"]')).toHaveLength(1)
      expect(focusedTestId()).toBe('field-registerCourt')

      // Focus is still on the court from the submit; move it to the summary link,
      // as a keyboard user would, so the click has something to prove.
      const jump = wrapper.get('[data-testid="jump-registerCourt"]')
      ;(jump.element as HTMLElement).focus()
      expect(focusedTestId()).toBe('jump-registerCourt')
      await jump.trigger('click')
      expect(focusedTestId()).toBe('field-registerCourt')
    })

    it('populates the list on landing directly at /register/de, with no country switch', async () => {
      const wrapper = await mountAt('/register/de')

      const options = await openCourtDropdown(wrapper)
      expect(options.length).toBeGreaterThan(0)
    })

    it('stays usable and says so when the descriptor call fails, never an empty-looking list', async () => {
      vi.spyOn(onboardingDataSource, 'lookupIntakeDescriptor').mockRejectedValueOnce(
        new Error('network down'),
      )
      const wrapper = await mountAt('/register/de')

      expect(wrapper.get('[data-testid="register-court-options-error"]').text()).not.toBe('')
      // The Select itself still renders — the form stays usable — it merely has
      // nothing to offer, which the error text right beside it explains.
      expect(wrapper.find('[data-testid="field-registerCourt"]').exists()).toBe(true)
    })

    it.each(['nl', 'be'])(
      'leaves %s visually and behaviourally unchanged — no register-court dropdown at all',
      async (path) => {
        const wrapper = await mountAt(`/register/${path}`)

        expect(wrapper.find('[data-testid="field-registerCourt"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="register-court-options-error"]').exists()).toBe(false)
      },
    )
  })

  it('shows the contact email placeholder from the nl catalog', async () => {
    i18n.global.locale.value = 'nl-NL'
    const wrapper = await mountAt('/register/nl')

    expect(wrapper.get('[data-testid="field-applicantEmail"]').attributes('placeholder')).toBe('naam@organisatie.nl')
  })
})
