import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

import { routes } from '@/router'
import { i18n } from '@/i18n'
import { ApiError, ConflictError, UpstreamTimeoutError, ValidationError, onboardingDataSource } from '@/data'
import type { OnboardingRequest } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { ctnOnboarding } from '@/data/ctnOnboarding'
import { buildOnboardingRequestFixtures } from '@/data/mock/fixtures'
import { HOUSE_NUMBER_MAX_LENGTH, LEGAL_NAME_MAX_LENGTH } from '@/lib/validationLimits'
import { KNOWN_BLOCKERS, type BlockerField } from '@/lib/submitBlockers'
import { useMyRequestsStore } from '@/stores/myRequests'
import { useAuthStore } from '@/stores/auth'
import {
  allowWizardDraftWrites,
  clearAllWizardDrafts,
  readWizardDraft,
  suspendWizardDraftWrites,
  writeWizardDraft,
} from '@/lib/wizardDraftStorage'
import type { WizardForm } from '../wizardForm'
import { STOCK_PREFIX, expectContentColumn } from '@/__tests__/responsiveContract'
import * as wire from '@/data/mock/wire'

/**
 * The submitted fixture as a request still being filled in: In progress, with no address and no signed terms, so the
 * wizard has those still to do and a test's own answers are the only ones on the form.
 */
function asUnfilledInProgress(request: OnboardingRequest): void {
  request.status = 'InProgress'
  for (const key of ['street', 'houseNumber', 'postalCode', 'city'] as const) request[key] = null
  request.termsAndConditionsSigned = null
}

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

/**
 * The 3-step application wizard (D6), whose address is five discrete fields.
 * These tests pin the interim contract:
 * Step 1 issues the per-country edit PUT with the exact payload shape (five
 * discrete address fields, role/phone dropped), the steps are freely
 * navigable, Step 3's summary is editable and its Submit is a PUT — never a
 * lifecycle transition — that is NOT gated on verification or the meter. The
 * wizard route is now the descriptor's editUrl (`/my-requests/apply`) carrying
 * the request id as `?requestId=`.
 */
const SUBMITTED_ID = '11111111-1111-1111-1111-111111111111'

/** The wizard route: the provider descriptor's editUrl with the id as a query. */
const applyPath = (id: string, extra = '') => `/my-requests/apply?requestId=${id}${extra}`

let router: Router

/**
 * A complete `evidenceDetails`, because the response type requires `type`,
 * `flagged`, `status`, `verifiedAt` and `details` while the wizard reads only
 * `matched` and `assuranceLevel`. Spelling the unread five at every call site
 * would bury the one field each test varies.
 */
function verificationOnFile(
  overrides: Partial<NonNullable<OnboardingRequest['evidenceDetails']>> = {},
): NonNullable<OnboardingRequest['evidenceDetails']> {
  return {
    type: 'EHerkenning',
    matched: false,
    flagged: false,
    // Agrees with the flags, as the backend derives all three from the one evidence.
    status: overrides.matched ? 'Approved' : overrides.flagged ? 'Rejected' : 'Pending',
    assuranceLevel: null,
    verifiedAt: '2026-01-01T00:00:00Z',
    details: {},
    ...overrides,
  }
}

/** Test fixture builder to eliminate duplicated OnboardingRequest literals. */
function buildTestRequest(overrides: Partial<OnboardingRequest> = {}): OnboardingRequest {
  return {
    id: SUBMITTED_ID,
    status: 'InProgress',
    legalName: 'Acme Logistics B.V.',
    applicantName: 'Anneke de Vries',
    street: 'Kade',
    houseNumber: '1',
    postalCode: '3000 AA',
    city: 'Rotterdam',
    // Required on Step 1 since the designer made the phone mandatory (2026-11-23), so a complete request has one.
    representativePhone: '+31 10 123 4567',
    intakeCountry: 'NL',
    identifiers: [kvkIdentifier('68750110')],
    ...overrides,
  } as OnboardingRequest
}

/** A stored German register identifier (an EUID), as the service returns it. */
function euidIdentifier(euid: string): NonNullable<OnboardingRequest['identifiers']>[number] {
  return wire.identifier({
    validationStatus: 'Pending',
    id: `euid-${euid}`,
    label: `EUID ${euid}`,
    identifierUri: { scheme: { value: 'urn:bdi:legal-id:euid' }, value: euid },
  })
}

/** A stored Dutch register identifier, as the service returns it. */
function kvkIdentifier(kvkNumber: string): NonNullable<OnboardingRequest['identifiers']>[number] {
  return wire.identifier({
    validationStatus: 'Pending',
    id: `kvk-${kvkNumber}`,
    label: `KvK ${kvkNumber}`,
    identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: kvkNumber },
  })
}

/**
 * Mounts the app at `path`. `attached` puts the component in the real document,
 * which the focus assertions need — jsdom only tracks `document.activeElement`
 * for elements that are actually in the document. `afterMount`, when given, runs
 * synchronously right after `mount()` installs its own fresh Pinia (making it the
 * active one) but before the initial data load settles — the only window in
 * which a test can seed a Pinia store the mounted tree will actually read from,
 * such as the auth store's pre-load user.
 */
async function mountAt(
  path: string,
  attached = false,
  afterMount?: () => void,
): Promise<VueWrapper> {
  router.push(path)
  await router.isReady()
  const wrapper = mount(
    { template: '<router-view />' },
    {
      attachTo: attached ? document.body : undefined,
      global: { plugins: [router, i18n, createPinia(), PrimeVue] },
    },
  )
  afterMount?.()
  await flushPromises()
  return wrapper
}

/** Lets the address field's search run: it waits 150 ms after the last key, under real or fake timers. */
async function waitForAddressSearch(): Promise<void> {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(200)
  else await new Promise((resolve) => setTimeout(resolve, 200))
  await flushPromises()
}

/** Types `query` into the one "Registered address" search field and waits for its list. */
async function searchAddress(wrapper: VueWrapper, query: string): Promise<void> {
  await wrapper.get('[data-testid="field-address"]').setValue(query)
  await waitForAddressSearch()
}

/**
 * Opens the separate street, house number, addition, postcode and city fields. They are hidden behind the one
 * address search field and open only when a search finds nothing, as for an address the list does not know.
 */
/** Searches the address field for `query` and picks the first address it lists, as the applicant clicks it. */
async function pickAddress(wrapper: VueWrapper, query: string): Promise<void> {
  await searchAddress(wrapper, query)
  const option = document.body.querySelector<HTMLElement>('[role="option"]')
  expect(option, `the address search lists nothing for "${query}"`).not.toBeNull()
  option!.click()
  await flushPromises()
}

async function openManualAddress(wrapper: VueWrapper): Promise<void> {
  await searchAddress(wrapper, 'Onvindbare Laan 999')
  expect(wrapper.find('[data-testid="manual-address"]').exists()).toBe(true)
}

/**
 * Acceptance happens from inside the terms modal, not an external
 * checkbox: open it, let the version+PDF load off the mock data source, then
 * accept.
 */
async function acceptTermsFromModal(wrapper: VueWrapper): Promise<void> {
  // jsdom implements neither of these; stub them so the modal's blob URL flow
  // does not fall into the error branch.
  vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-terms'), revokeObjectURL: vi.fn() })
  await wrapper.get('[data-testid="view-terms"]').trigger('click')
  await flushPromises()
  await wrapper.get('[data-testid="terms-accept"]').trigger('click')
}

/**
 * Serves `version` as the current terms and stubs the viewer's blob URL flow,
 * which jsdom does not implement, handing back the spies a test asserts on.
 */
function stubTermsViewer(version = '2.0.0') {
  const pdf = new Blob(['%PDF-mock'], { type: 'application/pdf' })
  const getTerms = vi.spyOn(onboardingDataSource, 'getCurrentTerms').mockResolvedValue({
    id: 'tc-1',
    version,
    locale: 'en',
    isCurrent: true,
    documentId: 'doc-1',
    fileName: `terms_en_${version}.pdf`,
    createdAt: '2026-01-01T00:00:00Z',
  })
  const downloadDocument = vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(pdf)
  const createObjectURL = vi.fn(() => 'blob:mock-terms')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
  return { pdf, getTerms, downloadDocument, createObjectURL, revokeObjectURL }
}

describe('ApplicationWizardView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    // A draft mirrored by one test must not be restored into the next.
    localStorage.clear()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    vi.restoreAllMocks()

    // Most wizard tests expect an editable request. Force the main fixture into
    // InProgress status so the redirect guard doesn't trigger, and mock edit to succeed.
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockImplementation(async (id) => {
      const requests = buildOnboardingRequestFixtures()
      const request = structuredClone(requests.find((r) => r.id === id))
      if (request && id === SUBMITTED_ID) asUnfilledInProgress(request)
      return request || Promise.reject(new Error(`No onboarding request with id ${id}`))
    })
  })

  afterEach(() => vi.unstubAllGlobals())

  /**
   * The representative name falls back to the authenticated identity only when
   * the stored request's own applicantName is unusable (here: a raw email, the
   * placeholder a pre-fix account could carry) — never from the identity's own
   * raw email or Keycloak's internal `applicant-<uuid>` username either. See
   * `usableIdentityName` in wizardForm.ts.
   */
  describe('representativeName pre-fill from the authenticated identity', () => {
    beforeEach(() => {
      // Force the stored applicantName itself to be unusable, so every test in
      // this block genuinely exercises the identity fallback rather than the
      // request's own name winning by coincidence.
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        buildTestRequest({ applicantName: 'placeholder@applicant.example' }),
      )
    })

    function seedAuthUser(name: string | undefined) {
      const authStore = useAuthStore()
      authStore.user = name === undefined ? null : { name, roles: [] }
      authStore.status = 'authenticated'
    }

    it('seeds representativeName from the authenticated identity name when one is available', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, () => seedAuthUser('Hartmut Benz'))

      const field = wrapper.get('[data-testid="field-representative-name"]')
        .element as HTMLInputElement
      expect(field.value).toBe('Hartmut Benz')
    })

    it('does not seed the applicant email address as the representative name', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, () =>
        seedAuthUser('hartmut.benz@example.com'),
      )

      const field = wrapper.get('[data-testid="field-representative-name"]')
        .element as HTMLInputElement
      expect(field.value).toBe('')
    })

    it('does not seed the internal applicant-<uuid> username as the representative name', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, () =>
        seedAuthUser('applicant-11111111-2222-3333-4444-555555555555'),
      )

      const field = wrapper.get('[data-testid="field-representative-name"]')
        .element as HTMLInputElement
      expect(field.value).toBe('')
    })

    it("pre-fills the request's own applicantName when the backend returns the account's full name", async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        buildTestRequest({ applicantName: 'Robin Retest' }),
      )

      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, () =>
        seedAuthUser('Hartmut Benz'),
      )

      const field = wrapper.get('[data-testid="field-representative-name"]')
        .element as HTMLInputElement
      expect(field.value).toBe('Robin Retest')
    })

    it('leaves the field empty when no usable name exists', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, () => seedAuthUser(undefined))

      const field = wrapper.get('[data-testid="field-representative-name"]')
        .element as HTMLInputElement
      expect(field.value).toBe('')
    })
  })

  it('renders the three step labels and starts on Step 1', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    const tabs = wrapper.findAll('[data-testid="wizard-step-tab"]')
    expect(tabs).toHaveLength(3)
    expect(tabs[0].text()).toContain('Company details')
    expect(tabs[1].text()).toContain('Verification')
    expect(tabs[2].text()).toContain('Complete')
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
  })

  it('enforces progressive navigation via the step rail based on step validity (TDR-CORE-0057)', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    // Step 1 incomplete initially: tabs 2 and 3 are disabled
    const tabs = wrapper.findAll('[data-testid="wizard-step-tab"]')
    expect(tabs[1].attributes('disabled')).toBeDefined()
    expect(tabs[1].attributes('aria-disabled')).toBe('true')
    expect(tabs[2].attributes('disabled')).toBeDefined()
    expect(tabs[2].attributes('aria-disabled')).toBe('true')

    // Complete Step 1
    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Kade')
    await wrapper.get('[data-testid="field-house-number"]').setValue('1')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('3000 AA')
    await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Anneke de Vries')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    // Tab 2 unlocked, Tab 3 still locked (Step 2 not yet verified)
    expect(tabs[1].attributes('disabled')).toBeUndefined()
    expect(tabs[1].attributes('aria-disabled')).toBeUndefined()
    expect(tabs[2].attributes('disabled')).toBeDefined()
    expect(tabs[2].attributes('aria-disabled')).toBe('true')

    // Navigate to Step 2
    await tabs[1].trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)

    // Can freely go back to Step 1
    await tabs[0].trigger('click')
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)

    // And back to Step 2
    await tabs[1].trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
  })

  it('allows free navigation between 1, 2 and 3 once steps 1 and 2 are valid (TDR-CORE-0057)', async () => {
    const completeRequest = buildTestRequest({ evidenceDetails: verificationOnFile({ matched: true }) })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(completeRequest)
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    const tabs = wrapper.findAll('[data-testid="wizard-step-tab"]')
    expect(tabs[0].attributes('disabled')).toBeUndefined()
    expect(tabs[1].attributes('disabled')).toBeUndefined()
    expect(tabs[2].attributes('disabled')).toBeUndefined()

    await tabs[2].trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-complete"]').isVisible()).toBe(true)

    await tabs[1].trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)

    await tabs[0].trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
  })

  it('Step 1 Cancel autosaves with a per-country PUT with the five discrete address fields', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme Renamed B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Kade')
    await wrapper.get('[data-testid="field-house-number"]').setValue('1')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('3000 AA')
    await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Anneke de Vries')
    await wrapper.get('[data-testid="field-representative-role"]').setValue('Director')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    expect(put).toHaveBeenCalledTimes(1)
    const [, edit] = put.mock.calls[0]
    expect(edit.country).toBe('NL')
    const payload = edit.request as Record<string, unknown>
    expect(payload.legalName).toBe('Acme Renamed B.V.')
    expect(payload.applicantName).toBe('Anneke de Vries')
    expect(payload.street).toBe('Kade')
    expect(payload.houseNumber).toBe('1')
    expect(payload.addition).toBeNull()
    expect(payload.postalCode).toBe('3000 AA')
    expect(payload.city).toBe('Rotterdam')
    expect(payload.countryCode).toBeNull()
    // Role and phone are stored — sent through like every other scalar.
    expect(payload.representativeRole).toBe('Director')
    expect(payload.representativePhone).toBe('+31 6 1234 5678')
  })

  it('Step 1 renders a Website input and sends its value when it autosaves, blank collapsing to undefined', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    expect(wrapper.find('[data-testid="field-website"]').exists()).toBe(true)
    await wrapper.get('[data-testid="field-website"]').setValue('https://example.org')

    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    const payload = put.mock.calls[0][1].request as Record<string, unknown>
    expect(payload.website).toBe('https://example.org')
  })

  it('Step 1 autosave omits website when left blank', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    const payload = put.mock.calls[0][1].request as Record<string, unknown>
    expect(payload.website).toBeUndefined()
  })

  it('Step 1 Next names every empty required field and refuses to advance when incomplete (TDR-CORE-0057)', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-legal-name"]').setValue('')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('')
    await wrapper.get('[data-testid="field-house-number"]').setValue('')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('')
    await wrapper.get('[data-testid="field-city"]').setValue('')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('')

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(false)
    // All three are reported at once, not one per attempt — they are waiting on
    // Step 1 when the applicant comes back, and named again by the submit guard.
    expect(wrapper.get('[data-testid="error-legal-name"]').text()).toBe('This field is required.')
    expect(wrapper.get('[data-testid="error-street"]').text()).toBe('This field is required.')
    expect(wrapper.get('[data-testid="error-house-number"]').text()).toBe(
      'This field is required.',
    )
    expect(wrapper.get('[data-testid="error-postal-code"]').text()).toBe('This field is required.')
    expect(wrapper.get('[data-testid="error-city"]').text()).toBe('This field is required.')
    expect(wrapper.get('[data-testid="error-representative-name"]').text()).toBe(
      'This field is required.',
    )
  })

  it('Step 1 marks the register-enforced fields as required, addition optional', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    expect(wrapper.get('[data-testid="field-legal-name"]').attributes('aria-required')).toBe('true')
    await openManualAddress(wrapper)
    expect(wrapper.get('[data-testid="field-street"]').attributes('aria-required')).toBe('true')
    expect(wrapper.get('[data-testid="field-house-number"]').attributes('aria-required')).toBe(
      'true',
    )
    expect(wrapper.get('[data-testid="field-postal-code"]').attributes('aria-required')).toBe(
      'true',
    )
    expect(wrapper.get('[data-testid="field-city"]').attributes('aria-required')).toBe('true')
    expect(
      wrapper.get('[data-testid="field-representative-name"]').attributes('aria-required'),
    ).toBe('true')
    // Addition, role and phone stay optional.
    expect(wrapper.get('[data-testid="field-addition"]').attributes('aria-required')).toBeUndefined()
    expect(
      wrapper.get('[data-testid="field-representative-role"]').attributes('aria-required'),
    ).toBeUndefined()
  })

  it('Step 1 names the still-empty required fields at the fields after interaction, not on entry', async () => {
    // The fixture carries a legalName and a representative but no address and no phone, so the address search
    // field and the phone are exactly the ones still outstanding. Rewritten from the old required summary: the
    // redesigned Step 1 (KvK lookup) shows each message at its own field and has no summary list.
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    const details = wrapper.get('[data-testid="step-your-details"]')

    // Nothing on very first landing: applicants found an immediate red list off-putting.
    expect(details.find('[data-testid^="error-"]').exists()).toBe(false)
    expect(details.find('[data-testid="required-summary"]').exists()).toBe(false)

    // Trigger an interaction (Next) to surface them.
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')

    expect(details.get('[data-testid="error-address"]').text()).toBe('This field is required.')
    expect(details.get('[data-testid="field-address"]').attributes('aria-invalid')).toBe('true')
    expect(details.get('[data-testid="error-representative-phone"]').text()).toBe('This field is required.')
    // Already-filled required fields and the optional ones stay without a message.
    expect(details.find('[data-testid="error-legal-name"]').exists()).toBe(false)
    expect(details.find('[data-testid="error-representative-name"]').exists()).toBe(false)
    expect(details.find('[data-testid="error-addition"]').exists()).toBe(false)
    // Still no summary list: the message sits at the field.
    expect(details.find('[data-testid="required-summary"]').exists()).toBe(false)
  })

  it('Step 1 drops the address message as soon as an address is picked', async () => {
    // Rewritten from the old required summary: the message is at the address field, and picking goes.
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    expect(wrapper.find('[data-testid="error-address"]').exists()).toBe(true)

    await pickAddress(wrapper, '3011AD 40')

    expect(wrapper.find('[data-testid="error-address"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="field-address"]').attributes('aria-invalid')).toBeUndefined()
  })

  it('Step 1 field errors block forward navigation while required fields are outstanding (TDR-CORE-0057)', async () => {
    // Rewritten from the old required summary: the field messages are what Next surfaces now.
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    expect(wrapper.get('[data-testid="step-your-details"]').find('[data-testid^="error-"]').exists()).toBe(false)

    // Surface them, then check they block Next and the step 3 tab.
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    expect(wrapper.get('[data-testid="step-your-details"]').find('[data-testid="error-address"]').exists()).toBe(true)

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(false)

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    expect(wrapper.get('[data-testid="step-complete"]').isVisible()).toBe(false)
  })

  it('a ?step=3 deep link on an incomplete request clamps to Step 1, while a valid request opens Step 3 (TDR-CORE-0057)', async () => {
    const incompleteWrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=3'))
    expect(incompleteWrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
    expect(incompleteWrapper.get('[data-testid="step-complete"]').isVisible()).toBe(false)

    const completeRequest = buildTestRequest({ id: 'complete-1', evidenceDetails: verificationOnFile({ matched: true }) })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(completeRequest)
    const completeWrapper = await mountAt(applyPath('complete-1', '&step=3'))
    expect(completeWrapper.get('[data-testid="step-complete"]').isVisible()).toBe(true)
    expect(completeWrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(false)
  })

  it('Step 1 renders the required message at the field per locale', async () => {
    // Rewritten from the old required-summary heading, which the redesigned Step 1 no longer has.
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    // Surface it.
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    const details = wrapper.get('[data-testid="step-your-details"]')

    const messages = new Map<string, string>()
    for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
      i18n.global.locale.value = locale
      await wrapper.get('[data-testid="wizard-next"]').trigger('click')
      await flushPromises()
      messages.set(locale, details.get('[data-testid="error-address"]').text())
    }

    expect(messages.get('en-GB')).toBe('This field is required.')
    expect(messages.get('nl-NL')).toBe('Dit veld is verplicht.')
    expect(messages.get('de-DE')).toBe('Dieses Feld ist erforderlich.')

    // The wording must stay status-neutral: the wizard is opened for
    // already-submitted requests too, so a "before you can submit" phrasing
    // would be false in exactly the state these tests mount.
    for (const message of messages.values()) {
      expect(message).not.toMatch(/submit|indienen|einreichen/i)
    }
  })

  it('Step 1 clears the required message as soon as the field is filled without needing blur (TDR-CORE-0057)', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('')
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    expect(wrapper.find('[data-testid="error-street"]').exists()).toBe(true)

    await wrapper.get('[data-testid="field-street"]').setValue('Kade')

    expect(wrapper.find('[data-testid="error-street"]').exists()).toBe(false)
  })

  it('Step 1 Next advances once every required field is filled', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Kade')
    await wrapper.get('[data-testid="field-house-number"]').setValue('1')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('3000 AA')
    await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Anneke de Vries')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
  })

  it('shows no errors or error summaries when the form is first presented (TDR-CORE-0057)', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    // Form starts pristine: no required summary, no inline field errors
    expect(wrapper.find('[data-testid="required-summary"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid^="error-"]').exists()).toBe(false)
  })

  it('shows error on an invalid field when it loses focus (TDR-CORE-0057)', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    // Initially pristine, no error
    expect(wrapper.find('[data-testid="error-street"]').exists()).toBe(false)

    // Touch and blur an empty field
    await openManualAddress(wrapper)
    const street = wrapper.get('[data-testid="field-street"]')
    await street.trigger('focus')
    await street.trigger('blur')

    // Error appears for that field only
    expect(wrapper.find('[data-testid="error-street"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="error-street"]').text()).toBe('This field is required.')
    // Other untouched fields remain without error
    expect(wrapper.find('[data-testid="error-city"]').exists()).toBe(false)
  })

  it('auto-saves Step 1 to backend on forward transition to Step 2 (TDR-CORE-0057)', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme Auto-Save B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Havenweg')
    await wrapper.get('[data-testid="field-house-number"]').setValue('42')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('1012 AB')
    await wrapper.get('[data-testid="field-city"]').setValue('Amsterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Jan Jansen')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    // Advancing via Next triggers auto-save
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(put).toHaveBeenCalledTimes(1)
    const [, edit] = put.mock.calls[0]
    expect((edit.request as Record<string, unknown>).legalName).toBe('Acme Auto-Save B.V.')
    expect((edit.request as Record<string, unknown>).street).toBe('Havenweg')
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
  })

  it('guards against concurrent auto-saves when navigating while already saving', async () => {
    let resolveSave: () => void = () => {}
    const savePromise = new Promise<void>((resolve) => {
      resolveSave = resolve
    })
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockImplementation(async () => {
      await savePromise
    })
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme Auto-Save B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Havenweg')
    await wrapper.get('[data-testid="field-house-number"]').setValue('42')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('1012 AB')
    await wrapper.get('[data-testid="field-city"]').setValue('Amsterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Jan Jansen')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    // First click triggers auto-save.
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    // Concurrent clicks while saving is in flight (via Next button and tab)
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    const tabs = wrapper.findAll('[data-testid="wizard-step-tab"]')
    await tabs[1].trigger('click')

    expect(put).toHaveBeenCalledTimes(1)

    // Complete the in-flight save
    resolveSave()
    await flushPromises()

    expect(put).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
  })

  it('aborts forward navigation and remains on Step 1 if auto-save fails (TDR-CORE-0057)', async () => {
    // The seam rejects with an ApiError; an uncoded one shows its own detail (errorMessage's fallback).
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValue(
      new ApiError(500, 'Backend auto-save failure'),
    )
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Kade')
    await wrapper.get('[data-testid="field-house-number"]').setValue('1')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('3000 AA')
    await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Anneke de Vries')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(false)
    expect(wrapper.find('[data-testid="wizard-action-error"]').exists()).toBe(true)
    // The backend's English detail is never shown; an unworded failure reads as the translated generic sentence.
    expect(wrapper.get('[data-testid="wizard-action-error"]').text()).toBe(i18n.global.t('details.actionFailed'))
  })

  it('latches unlock progress so editing fields on Step 3 or returning to Step 1 does not demote the applicant (TDR-CORE-0057)', async () => {
    const completeRequest = buildTestRequest({ id: 'latched-1', evidenceDetails: verificationOnFile({ matched: true }) })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(completeRequest)
    const wrapper = await mountAt(applyPath('latched-1', '&step=3'))
    expect(wrapper.get('[data-testid="step-complete"]').isVisible()).toBe(true)

    // Return to Step 1 via edit details button
    await wrapper.get('[data-testid="summary-edit-details"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)

    // Clear a field on Step 1: previously unlocked tabs 2 and 3 remain unlocked
    const tabs = wrapper.findAll('[data-testid="wizard-step-tab"]')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('')
    await flushPromises()
    expect(tabs[1].attributes('disabled')).toBeUndefined()
    expect(tabs[2].attributes('disabled')).toBeUndefined()

    // Can freely jump back to Step 3
    await tabs[2].trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-complete"]').isVisible()).toBe(true)
  })

  it('names a missing identifier once, not again as the alias-scheme blocker', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    const store = useMyRequestsStore()
    store.currentBlockers = [
      { checkId: 'identifier.present', message: 'Identifier missing' },
      { checkId: 'identifier.alias-scheme', message: 'Valid registration number for the intake country' },
    ]
    await flushPromises()

    const shown = wrapper.findAll('[data-testid="wizard-blocker"]').map((item) => item.attributes('data-check-id'))
    expect(shown).toEqual(['identifier.present'])
  })

  it('disables submit-blocker jump button with aria-disabled when target step is locked', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    const store = useMyRequestsStore()
    // Inject blockers pointing to step 1 (unlocked) and step 3 (locked)
    store.currentBlockers = [
      { checkId: 'address.line1-present', message: 'Address missing' },
      { checkId: 'terms.signed', message: 'Terms must be signed' },
    ]
    await flushPromises()

    const jumpButtons = wrapper.findAll('[data-testid="wizard-blocker-jump"]')
    const termsJump = jumpButtons.find((btn) => btn.text().toLowerCase().includes('terms'))
    expect(termsJump).toBeDefined()
    expect(termsJump!.attributes('disabled')).toBeDefined()
    expect(termsJump!.attributes('aria-disabled')).toBe('true')
  })

  it('onNext focuses identifier input when format check fails', async () => {
    const deRequest = buildTestRequest({
      id: 'de-req-1',
      intakeCountry: 'DE',
      countryCode: 'DE',
      identifiers: [euidIdentifier('DED2601V.HRB12345')],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(deRequest)
    const wrapper = await mountAt(applyPath('de-req-1'), true)

    await wrapper.get('[data-testid="field-legal-name"]').setValue('GmbH Test')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Hauptstr')
    await wrapper.get('[data-testid="field-house-number"]').setValue('10')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('10115')
    await wrapper.get('[data-testid="field-city"]').setValue('Berlin')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Hans Schmidt')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')
    await wrapper.get('[data-testid="field-registerNumber"]').setValue('Invalid-Format-!')

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="error-registerNumber"]').exists()).toBe(true)
    const activeEl = document.activeElement
    expect(activeEl?.getAttribute('data-testid')).toBe('field-registerNumber')
    wrapper.unmount()
  })

  it('onNext focuses addition input when addition exceeds cap', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), true)

    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Kade')
    await wrapper.get('[data-testid="field-house-number"]').setValue('1')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('3000 AA')
    await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Anneke de Vries')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')
    await wrapper.get('[data-testid="field-addition"]').setValue('A'.repeat(HOUSE_NUMBER_MAX_LENGTH + 1))

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="error-addition"]').exists()).toBe(true)
    const activeEl = document.activeElement
    expect(activeEl?.getAttribute('data-testid')).toBe('field-addition')
    wrapper.unmount()
  })

  it('onNext focuses the first empty field in the order the form renders it', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), true)

    // Street renders above the representative's name, so it must win the focus.
    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme B.V.')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('')
    await wrapper.get('[data-testid="field-house-number"]').setValue('1')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('3000 AA')
    await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('')

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="error-street"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="error-representative-name"]').exists()).toBe(true)
    expect(document.activeElement?.getAttribute('data-testid')).toBe('field-street')
    wrapper.unmount()
  })

  it('Step 2 Next stays enabled when unverified, explains itself on press and does not advance', async () => {
    const unverifiedRequest = buildTestRequest({ id: 'unverified-1' })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(unverifiedRequest)
    const wrapper = await mountAt(applyPath('unverified-1', '&step=2'))

    // Step 2 Next is enabled; pressed unverified it explains and the step does not change
    const nextBtn = wrapper.get('[data-testid="step-verification"] [data-testid="wizard-next"]')
    expect(nextBtn.attributes('disabled')).toBeUndefined()
    await nextBtn.trigger('click')
    expect(wrapper.find('[data-testid="wizard-verification-required-hint"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="wizard-step-tab"][data-active="true"]').attributes('data-step')).toBe('2')

    // When verification is on file (e.g. eHerkenning matched)
    const verifiedRequest = buildTestRequest({
      id: 'unverified-1',
      evidenceDetails: verificationOnFile({ matched: true }),
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(verifiedRequest)
    const verifiedWrapper = await mountAt(applyPath('unverified-1', '&step=2'))

    const verifiedNextBtn = verifiedWrapper.get('[data-testid="step-verification"] [data-testid="wizard-next"]')
    expect(verifiedNextBtn.attributes('disabled')).toBeUndefined()
    expect(verifiedWrapper.find('[data-testid="wizard-verification-required-hint"]').exists()).toBe(false)
  })

  it('Step 2 on a BE request uploads a register extract against the KBO number, not the first identifier', async () => {
    const beRequest = buildTestRequest({
      id: 'be-extract-1',
      intakeCountry: 'BE',
      identifiers: [
        wire.identifier({ label: 'BE0899123456', validationStatus: 'Pending', id: 'id-vat', identifierUri: { scheme: { value: 'urn:bdi:legal-id:vat' }, value: 'BE0899123456' } }),
        wire.identifier({ label: 'KBO 0899123456', validationStatus: 'Pending', id: 'id-kbo', identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0899123456' } }),
      ],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(beRequest)
    const upload = vi
      .spyOn(onboardingDataSource, 'uploadEvidenceDocument')
      .mockResolvedValue(wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-x', type: 'RegisterExtractDocument' }))
    const wrapper = await mountAt(applyPath('be-extract-1', '&step=2'))
    const file = new File(['pdf'], 'uittreksel.pdf', { type: 'application/pdf' })

    const card = wrapper.get('[data-testid="register-extract-upload"]')
    const input = card.get('[data-testid="register-extract-file"]')
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    await card.get('[data-testid="register-extract-submit"]').trigger('click')
    await flushPromises()

    expect(upload).toHaveBeenCalledWith('be-extract-1', 'id-kbo', file, 'register-extract')
  })

  it.each(['NL', 'DE'])('Step 2 on a %s request offers no register-extract upload', async (country) => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({
        id: `no-extract-${country}`,
        intakeCountry: country,
        identifiers: [
          wire.identifier({ label: 'KBO 0899123456', validationStatus: 'Pending', id: 'id-kbo', identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0899123456' } }),
        ],
      }),
    )
    const wrapper = await mountAt(applyPath(`no-extract-${country}`, '&step=2'))

    expect(wrapper.find('[data-testid="step-verification"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="register-extract-upload"]').exists()).toBe(false)
  })

  it('Step 2 stays locked after only a register extract is uploaded', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({
        id: 'be-extract-2',
        intakeCountry: 'BE',
        identifiers: [
          wire.identifier({
            label: 'KBO 0899123456',
            validationStatus: 'Pending',
            id: 'id-kbo',
            identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0899123456' },
            evidences: [wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-x', type: 'RegisterExtractDocument', validationStatus: 'Pending' })],
          }),
        ],
      }),
    )
    const wrapper = await mountAt(applyPath('be-extract-2', '&step=2'))

    const nextBtn = wrapper.get('[data-testid="step-verification"] [data-testid="wizard-next"]')
    await nextBtn.trigger('click')
    expect(wrapper.get('[data-testid="wizard-step-tab"][data-step="3"]').attributes('disabled')).toBeDefined()
  })

  it('Step 1 Cancel stays permissive with the required fields empty — a Draft may be incomplete', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('')
    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    expect(put).toHaveBeenCalledTimes(1)
  })

  it('Step 1 legalName has a hard length cap', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    expect(wrapper.get('[data-testid="field-legal-name"]').attributes('maxlength')).toBe(
      String(LEGAL_NAME_MAX_LENGTH),
    )
  })

  it('Step 1 rejects an over-cap legalName with an inline message and refuses both Save and Next (TDR-CORE-0057)', async () => {
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-legal-name"]').setValue('A'.repeat(LEGAL_NAME_MAX_LENGTH + 1))
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('Kade')
    await wrapper.get('[data-testid="field-house-number"]').setValue('1')
    await wrapper.get('[data-testid="field-postal-code"]').setValue('3011 AB')
    await wrapper.get('[data-testid="field-city"]').setValue('Rotterdam')
    await wrapper.get('[data-testid="field-representative-name"]').setValue('Anneke de Vries')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    // Next refuses — stays on Step 1 and leaves the message behind.
    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(false)
    expect(wrapper.get('[data-testid="error-legal-name"]').text()).toContain(
      String(LEGAL_NAME_MAX_LENGTH),
    )

    // Save still refuses: that PUT would only bounce as a 400.
    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    expect(put).not.toHaveBeenCalled()
  })

  it('Step 1 renders the over-cap legalName message per locale', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    await wrapper.get('[data-testid="field-legal-name"]').setValue('A'.repeat(LEGAL_NAME_MAX_LENGTH + 1))

    // The message string is resolved at validation time, not re-derived reactively, so re-run the
    // check (Next) after each locale switch — same as a user re-visiting the field would.
    const messages = new Map<string, string>()
    for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
      i18n.global.locale.value = locale
      await wrapper.get('[data-testid="wizard-next"]').trigger('click')
      messages.set(locale, wrapper.get('[data-testid="error-legal-name"]').text())
    }

    expect(messages.get('en-GB')).toContain('at most')
    expect(messages.get('nl-NL')).toContain('maximaal')
    expect(messages.get('de-DE')).toContain('höchstens')
  })

  it('carries no "cannot store this yet" note anywhere in the wizard', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    expect(wrapper.find('[data-testid="representative-storage-note"]').exists()).toBe(false)
    expect(
      wrapper.get('[data-testid="field-representative-role"]').attributes('title'),
    ).toBeUndefined()
    expect(
      wrapper.get('[data-testid="field-representative-phone"]').attributes('title'),
    ).toBeUndefined()
    expect(wrapper.text()).not.toContain("can't store")
  })

  it('Step 1 round-trips the stored representative role and phone', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.get('[data-testid="field-representative-role"]').setValue('Director')
    await wrapper.get('[data-testid="field-representative-phone"]').setValue('+31 6 1234 5678')

    expect(
      (wrapper.get('[data-testid="field-representative-role"]').element as HTMLInputElement).value,
    ).toBe('Director')
    expect(
      (wrapper.get('[data-testid="field-representative-phone"]').element as HTMLInputElement)
        .value,
    ).toBe('+31 6 1234 5678')
  })

  it('redirects to the status page when the request is already submitted (NeedsReview)', async () => {
    // 22222222 is NeedsReview in the mock fixtures; it should trigger the redirect.
    const NEEDS_REVIEW_ID = '22222222-2222-2222-2222-222222222222'
    const wrapper = await mountAt(applyPath(NEEDS_REVIEW_ID))

    expect(router.currentRoute.value.name).toBe('my-request-details')
    expect(router.currentRoute.value.params.id).toBe(NEEDS_REVIEW_ID)
    expect(wrapper.find('[data-testid="application-wizard"]').exists()).toBe(false)
  })

  it('still redirects when the store already holds a non-editable request at mount', async () => {
    // The store keeps `current` on a same-id load: the NeedsReview request loaded by the
    // details view is still there when the wizard mounts, so the immediate watch sees it
    // in setup and redirects.
    const NEEDS_REVIEW_ID = '22222222-2222-2222-2222-222222222222'
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useMyRequestsStore()
    await store.loadOne(NEEDS_REVIEW_ID)
    router.push(applyPath(NEEDS_REVIEW_ID))
    await router.isReady()
    mount({ template: '<router-view />' }, { global: { plugins: [router, i18n, pinia, PrimeVue] } })
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('my-request-details')
  })

  it('opens the wizard for an editable request although the store holds a different non-editable one', async () => {
    const NEEDS_REVIEW_ID = '22222222-2222-2222-2222-222222222222'
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useMyRequestsStore()
    await store.loadOne(NEEDS_REVIEW_ID)
    const staleName = store.current!.legalName!
    router.push(applyPath(SUBMITTED_ID))
    await router.isReady()
    const wrapper = mount(
      { template: '<router-view />' },
      { global: { plugins: [router, i18n, pinia, PrimeVue] } },
    )
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('my-request-apply')
    expect(router.currentRoute.value.query.requestId).toBe(SUBMITTED_ID)
    expect(wrapper.find('[data-testid="application-wizard"]').exists()).toBe(true)
    // The form is seeded from the editable request, not the stale one.
    expect(store.current!.id).toBe(SUBMITTED_ID)
    const seeded = (wrapper.get('[data-testid="field-legal-name"]').element as HTMLInputElement).value
    expect(seeded).toBe(store.current!.legalName ?? '')
    expect(seeded).not.toBe(staleName)
  })

  it('keeps the register identifier read-only while the request is SentBack (past Draft)', async () => {
    const SENT_BACK_ID = '33333333-3333-3333-3333-333333333333'
    const wrapper = await mountAt(applyPath(SENT_BACK_ID))

    // SentBack: the one Registry identifier field shows the stored identifier
    // and renders no input of any kind — it never thaws after submit.
    const field = wrapper.get('[data-testid="field-registry-id"]')
    expect(field.attributes('data-editable')).toBe('false')
    expect(field.get('[data-testid="registry-id-readonly"]').text()).not.toBe('—')
    expect(field.findAll('input, select, [role="combobox"]')).toHaveLength(0)
    expect(wrapper.find('[data-testid="field-kvkNumber"]').exists()).toBe(false)
  })

  describe('the Registry identifier field while the request is editable', () => {
    function editableRequest(overrides: Partial<OnboardingRequest>): OnboardingRequest {
      return buildTestRequest({ id: 'draft-1', status: 'Created', ...overrides })
    }

    it.each<{ country: string; request: Partial<OnboardingRequest>; expected: Record<string, string> }>([
      {
        country: 'NL',
        request: { intakeCountry: 'NL', identifiers: [kvkIdentifier('11112222')] },
        expected: { kvkNumber: '11112222' },
      },
      {
        country: 'BE',
        request: {
          intakeCountry: 'BE',
          postalCode: '1000',
          identifiers: [
            wire.identifier({
              validationStatus: 'Pending',
              id: 'kbo-1',
              label: 'KBO 0724456772',
              identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0724456772' },
            }),
          ],
        },
        expected: { enterpriseNumber: '0724456772' },
      },
      {
        country: 'DE',
        request: {
          intakeCountry: 'DE',
          postalCode: '10115',
          identifiers: [euidIdentifier('DED2601V.HRB12345')],
        },
        expected: { registerType: 'HRB', registerNumber: '12345' },
      },
    ])(
      '$country: is one field, pre-filled with the stored identifier, with no separate change block',
      async ({ request, expected }) => {
        vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
          editableRequest(request),
        )
        const wrapper = await mountAt(applyPath('draft-1'))

        expect(wrapper.find('[data-testid="identifier-edit"]').exists()).toBe(false)
        expect(wrapper.text()).not.toContain('leave blank to keep')
        const field = wrapper.get('[data-testid="field-registry-id"]')
        expect(field.attributes('data-editable')).toBe('true')
        expect(field.find('[data-testid="registry-id-readonly"]').exists()).toBe(false)
        for (const [name, value] of Object.entries(expected)) {
          // A text part is an input; a part with a fixed list (Germany's register type) is the dropdown, whose
          // test id sits on the combobox that shows the chosen option.
          const part = field.get(`[data-testid="field-${name}"]`)
          const shown = part.element instanceof HTMLInputElement ? part.element.value : part.text()
          expect(shown).toBe(value)
        }
      },
    )

    it('DE: names the stored court again, read back from the EUID court code', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        editableRequest({
          intakeCountry: 'DE',
          postalCode: '10115',
          identifiers: [euidIdentifier('DED2601V.HRB12345')],
        }),
      )
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
      const wrapper = await mountAt(applyPath('draft-1'))

      const court = wrapper.get('[data-testid="field-registerCourt"]')
      expect(court.text()).toContain('Amtsgericht München')
      // The test id and required-ness sit on the Select's combobox — the element
      // that takes focus and is announced — not on its non-focusable root div.
      expect(court.attributes('role')).toBe('combobox')
      expect(court.attributes('aria-required')).toBe('true')

      // Changing only the number sends the whole triple, the court by name.
      await wrapper.get('[data-testid="field-registerNumber"]').setValue('67890')
      await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
      await flushPromises()

      const [, edit] = put.mock.calls[0]
      expect(edit.request).toMatchObject({
        registerCourt: 'München',
        registerType: 'HRB',
        registerNumber: '67890',
      })
    })

    it('sends a changed identifier on the per-country PUT', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        editableRequest({ identifiers: [kvkIdentifier('11112222')] }),
      )
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
      const wrapper = await mountAt(applyPath('draft-1'))

      await wrapper.get('[data-testid="field-kvkNumber"]').setValue('87654321')
      await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
      await flushPromises()

      expect(put).toHaveBeenCalledTimes(1)
      const [, edit] = put.mock.calls[0]
      expect(edit.country).toBe('NL')
      expect((edit.request as Record<string, unknown>).kvkNumber).toBe('87654321')
    })

    it('does not resend an unchanged identifier, which the server would re-mint', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        editableRequest({ identifiers: [kvkIdentifier('11112222')] }),
      )
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
      const wrapper = await mountAt(applyPath('draft-1'))

      await wrapper.get('[data-testid="field-legal-name"]').setValue('Nieuwe Vaart B.V.')
      await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
      await flushPromises()

      const [, edit] = put.mock.calls[0]
      expect(edit.request).not.toHaveProperty('kvkNumber')
    })

    it('fills an untouched empty field when a stored identifier first appears', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        editableRequest({ identifiers: [] }),
      )
      const wrapper = await mountAt(applyPath('draft-1'))
      const store = useMyRequestsStore()

      store.current = { ...store.current!, identifiers: [kvkIdentifier('11112222')] }
      await flushPromises()

      const input = wrapper.get('[data-testid="field-kvkNumber"]').element as HTMLInputElement
      expect(input.value).toBe('11112222')
    })

    it('keeps a field the applicant cleared empty when the stored identifier changes', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        editableRequest({ identifiers: [kvkIdentifier('11112222')] }),
      )
      const wrapper = await mountAt(applyPath('draft-1'))
      const store = useMyRequestsStore()

      await wrapper.get('[data-testid="field-kvkNumber"]').setValue('')
      store.current = { ...store.current!, identifiers: [kvkIdentifier('33334444')] }
      await flushPromises()

      const input = wrapper.get('[data-testid="field-kvkNumber"]').element as HTMLInputElement
      expect(input.value).toBe('')
    })

    it('Step 1 Next refuses to advance while the identifier carries a national-format error (TDR-CORE-0057)', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        editableRequest({ identifiers: [kvkIdentifier('11112222')] }),
      )
      const wrapper = await mountAt(applyPath('draft-1'))

      // A KvK number is 8 digits; this is not.
      const kvk = wrapper.get('[data-testid="field-kvkNumber"]')
      await kvk.setValue('123')
      await kvk.trigger('blur')
      expect(wrapper.get('[data-testid="error-kvkNumber"]').text()).not.toBe('')

      await wrapper.get('[data-testid="wizard-next"]').trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
      expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(false)
    })

    it.each<{ country: string; request: Partial<OnboardingRequest>; cleared: string }>([
      {
        country: 'NL',
        request: { identifiers: [kvkIdentifier('11112222')] },
        cleared: 'kvkNumber',
      },
      {
        country: 'DE',
        request: {
          intakeCountry: 'DE',
          postalCode: '10115',
          identifiers: [euidIdentifier('DED2601V.HRB12345')],
        },
        cleared: 'registerNumber',
      },
    ])(
      '$country: an emptied identifier is a required-field error and Submit sends nothing',
      async ({ request, cleared }) => {
        vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
          editableRequest({
            ...request,
            evidenceDetails: verificationOnFile({ matched: true }),
          }),
        )
        const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
        const submit = vi
          .spyOn(onboardingDataSource, 'submitMyOnboardingRequest')
          .mockResolvedValue()
        const wrapper = await mountAt(applyPath('draft-1', '&step=3'))
        await acceptTermsFromModal(wrapper)

        // Back to Step 1, clear the identifier, return to Step 3.
        await wrapper.get('[data-testid="summary-edit-details"]').trigger('click')
        await flushPromises()
        await wrapper.get(`[data-testid="field-${cleared}"]`).setValue('')
        await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
        await flushPromises()
        // Leaving Step 1 saves the draft, but never an emptied identifier.
        for (const [, edit] of put.mock.calls) expect(edit.request).not.toHaveProperty(cleared)
        put.mockClear()

        await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
        await flushPromises()

        expect(put).not.toHaveBeenCalled()
        expect(submit).not.toHaveBeenCalled()
        expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
        expect(wrapper.get(`[data-testid="error-${cleared}"]`).text()).toBe(
          i18n.global.t('applicant.apply.yourDetails.requiredError'),
        )
        // The field itself is marked invalid, so the applicant sees it at the field (the required summary is gone).
        expect(wrapper.get(`[data-testid="field-${cleared}"]`).attributes('aria-invalid')).toBe('true')
      },
    )
  })

  it('Step 1 step-rail tab disables navigation away from an incomplete form (TDR-CORE-0057)', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    // registeredAddress starts blank for this fixture, so Step 1 is incomplete.

    const tabs = wrapper.findAll('[data-testid="wizard-step-tab"]')
    expect(tabs[1].attributes('disabled')).toBeDefined()
    expect(tabs[2].attributes('disabled')).toBeDefined()

    await tabs[2].trigger('click')

    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-testid="step-complete"]').isVisible()).toBe(false)
  })

  it('drops the eHerkenning path in Step 2 for a German onboarding (document upload only)', async () => {
    const german: OnboardingRequest = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: 'de-1',
      status: 'InProgress',
      legalName: 'Rheinhandel GmbH',
      applicantName: 'Klaus Bauer',
      applicantEmail: 'klaus@rheinhandel.example',
      intakeCountry: 'DE',
      identifiers: [
        wire.identifier({
          id: 'id-de-1',
          label: 'HRB 12345',
          identifierUri: { scheme: { value: 'urn:xoev:hrb' }, value: 'HRB12345' },
          primary: true,
          validationStatus: 'Pending',
        }),
      ],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(german)
    const wrapper = await mountAt(applyPath('de-1'))

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[1].trigger('click')
    expect(wrapper.find('[data-testid="eherkenning-start"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="evidence-file"]').exists()).toBe(true)
  })

  it('renders the real Step 2 verification screen with both paths', async () => {
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[1].trigger('click')
    // The interim placeholder is gone; the eHerkenning and document-upload
    // controls are present.
    expect(wrapper.find('[data-testid="step-verification-placeholder"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="eherkenning-start"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="evidence-file"]').exists()).toBe(true)
  })

  it('does not claim a document is on file when the identifier only carries enrichment evidence', async () => {
    // Registry enrichment attaches RegisterExtract/KvkCheck evidence to the very
    // identifier the upload would target. Reading those as "document uploaded"
    // told every enriched applicant a document already existed.
    const enriched: OnboardingRequest = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: 'nl-enriched',
      status: 'Created',
      legalName: 'Acme B.V.',
      intakeCountry: 'NL',
      identifiers: [
        wire.identifier({
          validationStatus: 'Pending',
          identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '90012345' },
          id: 'id-nl-1',
          label: 'KvK 90012345',
          evidences: [
            wire.evidence({ validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-extract', type: 'RegisterExtract' }),
            wire.evidence({ validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-kvk', type: 'KvkCheck' }),
          ],
        }),
      ],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(enriched)
    const wrapper = await mountAt(applyPath('nl-enriched'))

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[1].trigger('click')
    expect(wrapper.find('[data-testid="evidence-uploaded"]').exists()).toBe(false)
    // Nor may it unlock Step 3: enrichment evidence is not a verification on file.
    expect(
      wrapper
        .findAll('[data-testid="wizard-step-tab"]')[2]
        .attributes('aria-disabled'),
    ).toBe('true')
  })

  it('Step 2 upload posts the chosen document as evidence on the identifier', async () => {
    const upload = vi
      .spyOn(onboardingDataSource, 'uploadEvidenceDocument')
      .mockResolvedValue(wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'Mandate' }))
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[1].trigger('click')
    const file = new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })
    const input = wrapper.get('[data-testid="evidence-file"]')
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    await wrapper.get('[data-testid="evidence-upload"]').trigger('click')
    await flushPromises()

    expect(upload).toHaveBeenCalledTimes(1)
    const [, identifierId, posted] = upload.mock.calls[0]
    expect(identifierId).toBeTruthy()
    expect(posted).toBe(file)
  })

  it('does not trust stepup=matched in the address: no matched banner and Step 3 stays locked', async () => {
    // The address parameter is user-editable, so only the loaded request may say the verification matched.
    const unverifiedRequest: OnboardingRequest = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: SUBMITTED_ID,
      status: 'InProgress',
      legalName: 'Acme Logistics B.V.',
      applicantName: 'Anneke de Vries',
      representativePhone: '+31 10 123 4567',
      street: 'Kade',
      houseNumber: '1',
      postalCode: '3000 AA',
      city: 'Rotterdam',
      intakeCountry: 'NL',
      identifiers: [kvkIdentifier('68750110')],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(unverifiedRequest)
    const wrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=2&stepup=matched'))

    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
    expect(wrapper.find('[data-testid="stepup-matched"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="wizard-step-tab"]')[2].attributes('aria-disabled')).toBe('true')
    await wrapper.get('[data-testid="step-verification"] [data-testid="wizard-next"]').trigger('click')
    expect(wrapper.get('[data-testid="wizard-verification-required-hint"]').text()).toContain(
      'Complete verification above to continue.',
    )
  })

  it('opens on Step 2 and renders the matched outcome once the request carries the matched evidence (TDR-CORE-0057)', async () => {
    // After a real step-up the BFF 302s back with the outcome, and the request now carries the matched evidence.
    const matchedRequest = buildTestRequest({
      intakeCountry: 'NL',
      evidenceDetails: verificationOnFile({ matched: true }),
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(matchedRequest)
    const wrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=2&stepup=matched'))

    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
    expect(wrapper.find('[data-testid="stepup-matched"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="wizard-step-tab"]')[2].attributes('aria-disabled')).not.toBe('true')
  })

  it('Step 3 does not read KvK number confirmed for stepup=matched alone', async () => {
    const unverifiedRequest = buildTestRequest({
      id: 'unverified-summary-1',
      intakeCountry: 'NL',
      identifiers: [kvkIdentifier('68750110')],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(unverifiedRequest)
    const wrapper = await mountAt(applyPath('unverified-summary-1', '&step=3&stepup=matched'))
    await flushPromises()

    expect(wrapper.find('[data-testid="summary-verification-none"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('KvK number confirmed')
  })

  it('Step 3 shows a read-only summary and a terms control; on a SentBack request its Submit saves then resubmits', async () => {
    const SENT_BACK_ID = '33333333-3333-3333-3333-333333333333'
    const sentBackWithVerification = buildTestRequest({
      id: SENT_BACK_ID,
      status: 'SentBack',
      legalName: '港口物流 Harbourside NV',
      intakeCountry: 'BE',
      countryCode: 'BE',
      street: 'Havenlaan',
      houseNumber: '12',
      postalCode: '2030',
      city: 'Antwerpen',
      applicantName: 'Marie Dubois',
      representativePhone: '+31 10 123 4567',
      evidenceDetails: verificationOnFile({ matched: true }),
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(sentBackWithVerification)
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    const submitTransition = vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest')
    const resubmit = vi.spyOn(onboardingDataSource, 'resubmitMyOnboardingRequest').mockResolvedValue()
    const wrapper = await mountAt(applyPath(SENT_BACK_ID))

    // Step 3 summary displays read-only fields
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="summary-legal-name"]').text()).toBe('港口物流 Harbourside NV')
    expect(wrapper.find('[data-testid="summary-organisation"] input').exists()).toBe(false)

    // Edit details navigates back to Step 1
    await wrapper.get('[data-testid="summary-edit-details"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)

    await wrapper.get('[data-testid="field-legal-name"]').setValue('Acme Reviewed B.V.')

    // Return to Step 3
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="summary-legal-name"]').text()).toBe('Acme Reviewed B.V.')

    const submit = wrapper.get('[data-testid="wizard-submit"]')
    expect(submit.attributes('disabled')).toBeUndefined()

    await acceptTermsFromModal(wrapper)
    expect(submit.attributes('disabled')).toBeUndefined()
    await submit.trigger('click')
    await flushPromises()

    expect(put).toHaveBeenCalledTimes(3)
    // A SentBack request is resubmitted, never submitted as a first-time Draft.
    expect(submitTransition).not.toHaveBeenCalled()
    expect(resubmit).toHaveBeenCalledTimes(1)
    expect(resubmit).toHaveBeenCalledWith(SENT_BACK_ID)
    const edit = put.mock.calls.at(-1)![1]
    const payload = edit.request as Record<string, unknown>
    expect(payload.legalName).toBe('Acme Reviewed B.V.')
    expect(payload.signedTermsAndConditions).toBe(true)
  })

  it('Step 3 displays Step 1 and Step 2 fields as read-only with edit links back to earlier steps', async () => {
    const verifiedRequest = buildTestRequest({
      id: 'verified-summary-1',
      legalName: 'Acme Logistics B.V.',
      applicantName: 'Anneke de Vries',
      representativePhone: '+31 10 123 4567',
      street: 'Kade',
      houseNumber: '1',
      addition: 'A',
      postalCode: '3000 AA',
      city: 'Rotterdam',
      intakeCountry: 'NL',
      evidenceDetails: verificationOnFile({ matched: true, assuranceLevel: 'EH3' }),
      identifiers: [
        {
          ...kvkIdentifier('68750110'),
          evidences: [wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'doc-1', type: 'Mandate', details: { fileName: 'extract.pdf' } })],
        },
      ],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(verifiedRequest)
    const wrapper = await mountAt(applyPath('verified-summary-1', '&step=3'))
    await flushPromises()

    // Step 1 fields are read-only with no input elements
    expect(wrapper.get('[data-testid="summary-legal-name"]').text()).toBe('Acme Logistics B.V.')
    expect(wrapper.get('[data-testid="summary-address-value"]').text()).toContain('Kade 1 A, 3000 AA Rotterdam')
    expect(wrapper.get('[data-testid="summary-representative-name"]').text()).toBe('Anneke de Vries')
    expect(wrapper.find('[data-testid="step-complete"] input').exists()).toBe(false)

    // Step 2 verification details are read-only
    expect(wrapper.get('[data-testid="summary-verification-eherkenning"]').text()).toContain('KvK number confirmed')
    expect(wrapper.get('[data-testid="summary-verification-eherkenning"]').text()).toContain('EH3')
    expect(wrapper.get('[data-testid="summary-verification-documents"]').text()).toContain('extract.pdf')

    // The one Change link goes back to Step 1
    await wrapper.get('[data-testid="summary-edit-details"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
  })

  it('Step 3 is one "Summary of your details" card with every row and a single Change your details link (COMP-1390)', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({
        id: 'summary-card-1',
        website: 'https://acme.example',
        representativeRole: 'Director',
        representativePhone: '+31 6 1234 5678',
        evidenceDetails: verificationOnFile({ matched: true, assuranceLevel: 'EH3' }),
      }),
    )
    const wrapper = await mountAt(applyPath('summary-card-1', '&step=3'), false, () => {
      const authStore = useAuthStore()
      authStore.user = { name: 'Owner', email: 'owner@example.org', roles: [] }
      authStore.status = 'authenticated'
    })
    await flushPromises()

    const step = wrapper.get('[data-testid="step-complete"]')
    expect(step.findAll('[data-testid="summary-card"]')).toHaveLength(1)
    expect(step.get('[data-testid="summary-card"] h2').text()).toBe('Summary of your details')
    const rows = step.get('[data-testid="summary-card"]').text()
    for (const label of ['Website', 'Role in the organisation', 'Contact email', 'Phone number']) {
      expect(rows).toContain(label)
    }
    expect(rows).toContain('https://acme.example')
    expect(rows).toContain('Director')
    expect(rows).toContain('owner@example.org')
    expect(rows).toContain('+31 6 1234 5678')
    expect(step.findAll('[data-testid="summary-card"] > dl > div')).toHaveLength(10)

    const changes = step.findAll('[data-testid="summary-edit-details"]')
    expect(changes).toHaveLength(1)
    expect(changes[0].text()).toBe('Change your details')
    expect(step.find('[data-testid="summary-edit-verification"]').exists()).toBe(false)
  })

  it('Step 3 the terms modal shows the current version and its PDF body, and Accept lives inside it', async () => {
    const { pdf, getTerms, downloadDocument, createObjectURL, revokeObjectURL } = stubTermsViewer()
    const open = vi.spyOn(window, 'open')

    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')

    // Not accepted yet: the status row invites review, no accept control outside the modal.
    expect(wrapper.get('[data-testid="terms-status"]').text()).toContain('not yet accepted')
    expect(wrapper.find('[data-testid="terms-accept"]').exists()).toBe(false)

    await wrapper.get('[data-testid="view-terms"]').trigger('click')
    await flushPromises()

    // Once eagerly on mount (to resolve whether Submit needs gating at all — a
    // fix for the case where no current version exists to accept), once more
    // from the explicit "view terms" click.
    expect(getTerms).toHaveBeenCalledTimes(2)
    expect(downloadDocument).toHaveBeenCalledWith('doc-1')
    expect(createObjectURL).toHaveBeenCalledWith(pdf)
    // The reader stays inside the wizard — no new tab.
    expect(open).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="terms-frame"]').attributes('src')).toBe('blob:mock-terms')
    expect(wrapper.get('[data-testid="terms-version"]').text()).toContain('2.0.0')
    expect(wrapper.find('[data-testid="view-terms-error"]').exists()).toBe(false)
    // COMP-788: the modal title carries the named `text-modal-title` token,
    // not the arbitrary `text-[17px]` literal swept off this file.
    expect(wrapper.get('[data-testid="terms-modal"] h2').classes()).toContain('text-modal-title')

    // The same blob is offered as a download.
    const download = wrapper.get('[data-testid="terms-download"]')
    expect(download.attributes('href')).toBe('blob:mock-terms')
    expect(download.attributes('download')).toBe('terms-and-conditions.pdf')

    // Accept lives inside the modal; clicking it records acceptance and closes.
    await wrapper.get('[data-testid="terms-accept"]').trigger('click')
    expect(wrapper.find('[data-testid="terms-modal"]').exists()).toBe(false)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-terms')
    expect(wrapper.get('[data-testid="terms-status"]').text()).toContain('2.0.0')
  })

  /** A stored terms & conditions answer whose one signature evidence carries `details`. */
  function signedTerms(details: Record<string, unknown>): OnboardingRequest['termsAndConditionsSigned'] {
    return {
      id: 'tc-signed-1',
      validationStatus: 'Pending',
      evidences: [
        wire.evidence({
          id: 'tc-signature-1',
          type: 'TermsAndConditionsSignature',
          validationStatus: 'Pending',
          source: 'ByParticipant',
          details,
          createdAt: '2026-01-01T00:00:00Z',
        }),
      ],
    }
  }

  it('Step 3 names the signed version of an acceptance saved on an earlier visit', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({ status: 'SentBack', termsAndConditionsSigned: signedTerms({ version: '2.0.0' }) }),
    )
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')

    // Never opened the terms viewer this visit: the version comes from the stored signature.
    expect(wrapper.find('[data-testid="terms-modal"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="terms-status"] > span').text()).toBe('Terms & conditions accepted (version 2.0.0).')
  })

  it('Step 3 leaves the version out when the stored signature names none, never an empty "(version )"', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({ status: 'SentBack', termsAndConditionsSigned: signedTerms({}) }),
    )
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')

    expect(wrapper.get('[data-testid="terms-status"] > span').text()).toBe('Terms & conditions accepted.')
  })

  /** Signed 2.0.0 on an earlier visit, with 3.0.0 current now, and Step 3 open with the terms viewer showing 3.0.0. */
  async function viewNewerTermsThanSigned(): Promise<VueWrapper> {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({ status: 'SentBack', termsAndConditionsSigned: signedTerms({ version: '2.0.0' }) }),
    )
    stubTermsViewer('3.0.0')
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await wrapper.get('[data-testid="view-terms"]').trigger('click')
    await flushPromises()
    return wrapper
  }

  it('Step 3 keeps naming the signed version after viewing a newer one without accepting it', async () => {
    const wrapper = await viewNewerTermsThanSigned()

    await wrapper.get('[data-testid="terms-modal-close"]').trigger('click')

    expect(wrapper.get('[data-testid="terms-status"] > span').text()).toBe('Terms & conditions accepted (version 2.0.0).')
  })

  it('Step 3 names the newer version once it is accepted over a stored signature', async () => {
    const wrapper = await viewNewerTermsThanSigned()

    await wrapper.get('[data-testid="terms-accept"]').trigger('click')

    expect(wrapper.get('[data-testid="terms-status"] > span').text()).toBe('Terms & conditions accepted (version 3.0.0).')
  })

  it('Step 3 the terms modal closes on Escape without accepting', async () => {
    const { revokeObjectURL } = stubTermsViewer()

    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')

    await wrapper.get('[data-testid="view-terms"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="terms-modal"]').trigger('keydown.esc')

    expect(wrapper.find('[data-testid="terms-modal"]').exists()).toBe(false)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-terms')
    // Escape is a dismissal, not an accept.
    expect(wrapper.get('[data-testid="terms-status"]').text()).toContain('not yet accepted')
  })

  it('Step 3 View terms & conditions surfaces an error when no PDF can be opened', async () => {
    vi.spyOn(onboardingDataSource, 'getCurrentTerms').mockRejectedValue(
      new Error('no current version'),
    )

    const wrapper = await mountAt(applyPath(SUBMITTED_ID))
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')

    await wrapper.get('[data-testid="view-terms"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="terms-modal"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="view-terms-error"]').text()).toContain(
      'could not be opened',
    )
  })

  it('Step 3 Submit on a Draft saves the final edits then transitions Draft->Submitted', async () => {
    // Register lands the request in Draft, and the wizard's final Submit must
    // move it Draft->Submitted rather than just PUT and leave it in Draft.
    const draft: OnboardingRequest = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: 'draft-1',
      status: 'Created',
      legalName: 'Nieuwe Vaart B.V.',
      applicantName: 'Sanne Jansen',
      applicantEmail: 'sanne@nieuwevaart.example',
      intakeCountry: 'NL',
      identifiers: [kvkIdentifier('11112222')],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draft)
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    const submitTransition = vi
      .spyOn(onboardingDataSource, 'submitMyOnboardingRequest')
      .mockResolvedValue()
    const wrapper = await mountAt(applyPath('draft-1'))

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await acceptTermsFromModal(wrapper)
    await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
    await flushPromises()

    expect(put).toHaveBeenCalledTimes(1)
    expect(submitTransition).toHaveBeenCalledWith('draft-1')
    // Save before submit: never queue the stale, pre-edit draft.
    expect(put.mock.invocationCallOrder[0]).toBeLessThan(
      submitTransition.mock.invocationCallOrder[0],
    )
    expect(router.currentRoute.value.path).toBe('/my-requests')
  })

  it('returns to the applications list after a successful Submit', async () => {
    // NeedsReview is not editable, so the save-then-submit
    // path needs a Created/InProgress subject — same shape as the other
    // Step-3 submit tests above.
    const created: OnboardingRequest = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: 'created-1',
      status: 'Created',
      legalName: 'Nieuwe Vaart B.V.',
      applicantName: 'Sanne Jansen',
      applicantEmail: 'sanne@nieuwevaart.example',
      intakeCountry: 'NL',
      identifiers: [kvkIdentifier('11112222')],
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(created)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockResolvedValue()
    const wrapper = await mountAt(applyPath('created-1'))

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await acceptTermsFromModal(wrapper)
    await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/my-requests')
  })

  it('stays on the wizard when Submit fails so the error is visible', async () => {
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValueOnce(
      new Error('boom'),
    )
    const wrapper = await mountAt(applyPath(SUBMITTED_ID))

    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await acceptTermsFromModal(wrapper)
    await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/my-requests/apply')
  })

  /**
   * A minimal Draft the submit-blocker tests submit against. A real UUID, not a readable slug: the
   * banner assertions below claim the request id never reaches the screen, and only a UUID-shaped id proves that
   * against the sentence the register used to answer with.
   */
  const DRAFT_ID = '0f4b8c2e-6d31-4a77-9b0e-5c1d2e3f4a5b'
  const draftRequest: OnboardingRequest = wire.onboardingRequest({
    createdAt: '2026-07-01T09:00:00Z',
    id: DRAFT_ID,
    status: 'Created',
    legalName: 'Blocked Onboarding B.V.',
    applicantName: 'Iris Ingezonden',
    applicantEmail: 'iris@blocked.example',
    representativePhone: '+31 10 123 4567',
    street: 'Kade',
    houseNumber: '1',
    postalCode: '3000 AA',
    city: 'Rotterdam',
    intakeCountry: 'NL',
    identifiers: [kvkIdentifier('11112222')],
    evidenceDetails: verificationOnFile({ matched: true }),
  })

  async function submitDraftAt3(wrapper: VueWrapper) {
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await acceptTermsFromModal(wrapper)
    await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
    await flushPromises()
  }

  it('renders each named submit blocker as its own list item, no UUID visible', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Submit is blocked by unmet onboarding requirements', [
        {
          checkId: 'address.line1-present',
          messageKey: 'onboarding.evaluation.address.line1-present',
          message: 'A registered office address line is required.',
        },
        {
          checkId: 'identifier.present',
          messageKey: 'onboarding.evaluation.identifier.present',
          message: 'A register identifier is required.',
        },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    const items = wrapper.findAll('[data-testid="wizard-blocker"]')
    expect(items).toHaveLength(2)
    expect(items[0].text()).toContain('The registered office address is required.')
    expect(items[1].text()).toContain('A register identifier is required.')
    const banner = wrapper.get('[data-testid="wizard-action-error"]').text()
    expect(banner).not.toContain(DRAFT_ID)
    expect(banner).not.toContain(
      'has an unmet submit-blocking requirement and cannot be submitted for review',
    )
  })

  it('renders three simultaneous blockers as three distinct list items, never merged', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Submit is blocked by unmet onboarding requirements', [
        {
          checkId: 'address.line1-present',
          messageKey: 'onboarding.evaluation.address.line1-present',
          message: 'A registered office address line is required.',
        },
        {
          checkId: 'identifier.present',
          messageKey: 'onboarding.evaluation.identifier.present',
          message: 'A register identifier is required.',
        },
        {
          checkId: 'terms.signed',
          messageKey: 'onboarding.evaluation.terms.signed',
          message: 'The consortium terms must be signed.',
        },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    const items = wrapper.findAll('[data-testid="wizard-blocker"]')
    expect(items).toHaveLength(3)
    expect(items.map((item) => item.attributes('data-check-id'))).toEqual([
      'address.line1-present',
      'identifier.present',
      'terms.signed',
    ])
  })

  it('words a blocker the wizard has no sentence for from the catalog, not the backend English', async () => {
    i18n.global.locale.value = 'nl-NL'
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Submit is blocked by unmet onboarding requirements', [
        {
          checkId: 'register.entry-present',
          messageKey: 'onboarding.evaluation.register.entry-present',
          message: 'Company entry is present in the business register',
        },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    const items = wrapper.findAll('[data-testid="wizard-blocker"]')
    expect(items).toHaveLength(1)
    expect(items[0].text()).toContain('Bedrijf staat ingeschreven in het handelsregister')
    expect(items[0].text()).not.toContain('Company entry is present')
    i18n.global.locale.value = 'en-GB'
  })

  it('renders a Save rejected on field constraints (400) as the same named list, not "Validation failed"', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValueOnce(
      new ValidationError('Validation failed', [
        {
          checkId: 'legalName',
          messageKey: 'onboarding.validation.legalName.notBlank',
          message: 'must not be blank',
        },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    const items = wrapper.findAll('[data-testid="wizard-blocker"]')
    expect(items).toHaveLength(1)
    // The register's own "must not be blank" is replaced by a sentence naming the field.
    expect(items[0].text()).toContain('The legal organisation name is required.')
    expect(items[0].text()).not.toContain('must not be blank')
  })

  it('renders a website refused on Save (400) as a translated sentence in every locale', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValueOnce(
      new ValidationError('Validation failed', [
        {
          checkId: 'website',
          messageKey: 'onboarding.validation.website.url',
          message: 'must be a web address such as www.example.com or https://example.com',
        },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    const sentences = new Map<string, string>()
    for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
      i18n.global.locale.value = locale
      await flushPromises()
      const items = wrapper.findAll('[data-testid="wizard-blocker"]')
      expect(items).toHaveLength(1)
      sentences.set(locale, items[0].text())
    }
    i18n.global.locale.value = 'en-GB'

    expect(sentences.get('en-GB')).toContain(
      'Enter a web address, such as www.example.com or https://example.com.',
    )
    expect(sentences.get('nl-NL')).toContain(
      'Vul een webadres in, zoals www.voorbeeld.nl of https://voorbeeld.nl.',
    )
    expect(sentences.get('de-DE')).toContain(
      'Geben Sie eine Webadresse ein, z. B. www.beispiel.de oder https://beispiel.de.',
    )
    for (const sentence of sentences.values()) {
      expect(sentence).not.toContain('http://')
    }
  })

  it('falls back to the server default message for an unrecognised check id', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Submit is blocked by unmet onboarding requirements', [
        { checkId: 'some.future-check', message: 'Something new asr-service added is missing.' },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    const items = wrapper.findAll('[data-testid="wizard-blocker"]')
    expect(items).toHaveLength(1)
    expect(items[0].text()).toContain('Something new asr-service added is missing.')
  })

  it('links the registered-address blocker to Step 1', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('blocked', [
        { checkId: 'address.line1-present', message: 'A registered office address line is required.' },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)
    const blocker = wrapper.get('[data-testid="wizard-blocker"][data-check-id="address.line1-present"]')
    await blocker.get('button').trigger('click')

    expect(wrapper.get('[data-testid="step-your-details"]').isVisible()).toBe(true)
  })

  it.each([
    ['en-GB', 'Verify your organisation with eHerkenning or upload a mandate document.'],
    ['nl-NL', 'Verifieer uw organisatie met eHerkenning of upload een machtigingsdocument.'],
  ] as const)(
    'renders the verification-on-file blocker as the %s sentence and links it to Step 2',
    async (locale, sentence) => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
      vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
      vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
        new ConflictError('Submit is blocked by unmet onboarding requirements', [
          {
            checkId: 'verification.on-file',
            messageKey: 'onboarding.evaluation.verification-on-file',
            message: 'A matched eHerkenning verification or a mandate document is on file',
          },
        ]),
      )
      const wrapper = await mountAt(applyPath(DRAFT_ID))
      i18n.global.locale.value = locale

      await submitDraftAt3(wrapper)

      const blocker = wrapper.get('[data-testid="wizard-blocker"][data-check-id="verification.on-file"]')
      expect(blocker.text()).toContain(sentence)
      expect(blocker.text()).not.toContain('is on file')
      await blocker.get('[data-testid="wizard-blocker-jump"]').trigger('click')
      expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
    },
  )

  describe('a blocker that names a form field goes when that field changes', () => {
    /** Submits from step 3 with the terms unaccepted: Submit is reachable, the server refuses. */
    async function submitRefused(wrapper: VueWrapper) {
      await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
      await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
      await flushPromises()
    }
    const refuseWith = (...blockers: { checkId: string; messageKey?: string; message: string }[]) =>
      vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
        new ConflictError('blocked', blockers),
      )
    const onStep1 = async (wrapper: VueWrapper, testid: string, value: string) => {
      await wrapper.findAll('[data-testid="wizard-step-tab"]')[0].trigger('click')
      await wrapper.get(`[data-testid="${testid}"]`).setValue(value)
      await flushPromises()
    }
    /** How the applicant changes each blockable field; a field added to the catalog needs a driver here. */
    const changeField: Record<BlockerField, (wrapper: VueWrapper) => Promise<void>> = {
      legalName: (wrapper) => onStep1(wrapper, 'field-legal-name', 'Renamed B.V.'),
      representativeName: (wrapper) => onStep1(wrapper, 'field-representative-name', 'Renamed Person'),
      website: (wrapper) => onStep1(wrapper, 'field-website', 'https://renamed.example'),
      // The address is one search field: the applicant changes it by picking another address from its list.
      address: async (wrapper) => {
        await wrapper.findAll('[data-testid="wizard-step-tab"]')[0].trigger('click')
        await pickAddress(wrapper, '3011AD 40')
      },
      identifier: (wrapper) => onStep1(wrapper, 'field-kvkNumber', '22223333'),
      termsAccepted: async (wrapper) => {
        await acceptTermsFromModal(wrapper)
        await flushPromises()
      },
    }
    const shownIds = (wrapper: VueWrapper) =>
      wrapper.findAll('[data-testid="wizard-blocker"]').map((item) => item.attributes('data-check-id'))

    beforeEach(() => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
      vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    })

    it('removes the terms blocker once the terms are accepted', async () => {
      refuseWith({ checkId: 'terms.signed', message: 'The consortium terms must be accepted.' })
      const wrapper = await mountAt(applyPath(DRAFT_ID))
      await submitRefused(wrapper)
      expect(shownIds(wrapper)).toEqual(['terms.signed'])

      await acceptTermsFromModal(wrapper)
      await flushPromises()

      expect(shownIds(wrapper)).toEqual([])
      // The refusal is answered: no generic error banner takes the list's place.
      expect(wrapper.find('[data-testid="wizard-action-error"]').exists()).toBe(false)
    })

    it('keeps the blockers when the form is replaced with the values it already held', async () => {
      // A draft restored as the identity arrives late replaces the whole form object.
      const stamped = { ...draftRequest, updatedAt: '2026-01-01T00:00:00.000Z' }
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(stamped)
      const user = 'late@example.com'
      writeWizardDraft(user, DRAFT_ID, {
        base: stamped.updatedAt,
        form: {
          legalName: 'Blocked Onboarding B.V.',
          street: 'Kade',
          houseNumber: '1',
          addition: '',
          postalCode: '3000 AA',
          city: 'Rotterdam',
          representativeName: 'Iris Ingezonden',
          representativeRole: '',
          representativePhone: '',
          website: '',
          identifier: { kvkNumber: '11112222' },
        },
        termsAccepted: false,
      })
      refuseWith(...fieldBlockers.map(([id]) => ({ checkId: id, messageKey: id, message: 'refused' })))
      const wrapper = await mountAt(applyPath(DRAFT_ID))
      await submitRefused(wrapper)
      const before = shownIds(wrapper)
      expect(before.length).toBeGreaterThan(0)

      const authStore = useAuthStore()
      authStore.user = { name: 'Late Arrival', email: user, roles: [] }
      authStore.status = 'authenticated'
      await flushPromises()

      expect(shownIds(wrapper)).toEqual(before)
    })

    const fieldBlockers = Object.entries(KNOWN_BLOCKERS).filter(([, presentation]) => presentation.field)

    it.each(fieldBlockers)('removes the %s blocker when the field it names changes', async (id, presentation) => {
      refuseWith({ checkId: id, messageKey: id, message: 'refused' })
      const wrapper = await mountAt(applyPath(DRAFT_ID))
      await submitRefused(wrapper)
      expect(shownIds(wrapper)).toEqual([id])

      await changeField[presentation.field!](wrapper)

      expect(shownIds(wrapper)).toEqual([])
      expect(wrapper.find('[data-testid="wizard-action-error"]').exists()).toBe(false)
    })

    it('keeps a blocker that names no field, and one this build does not know, through a change to any field', async () => {
      refuseWith(
        { checkId: 'verification.on-file', message: 'No verification on file.' },
        { checkId: 'some.future-check', message: 'A future check.' },
      )
      const wrapper = await mountAt(applyPath(DRAFT_ID))
      await submitRefused(wrapper)

      for (const change of Object.values(changeField)) await change(wrapper)

      expect(shownIds(wrapper)).toEqual(['verification.on-file', 'some.future-check'])
    })

    it('shows the blocker again when the next submit returns it', async () => {
      refuseWith({ checkId: 'terms.signed', message: 'The consortium terms must be accepted.' })
      refuseWith({ checkId: 'terms.signed', message: 'The consortium terms must be accepted.' })
      const wrapper = await mountAt(applyPath(DRAFT_ID))
      await submitRefused(wrapper)
      await acceptTermsFromModal(wrapper)
      await flushPromises()
      expect(shownIds(wrapper)).toEqual([])

      await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
      await flushPromises()

      expect(shownIds(wrapper)).toEqual(['terms.signed'])
    })
  })

  it('renders a blocker on the currently open step inline, with no jump button', async () => {
    // The applicant is already on Step 3 (terms.signed's own step) when the
    // blocker for it comes back — no navigation is needed to see it, so it
    // renders inline rather than as a jump link (COMP-791).
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('blocked', [
        { checkId: 'terms.signed', message: 'The consortium terms must be accepted.' },
      ]),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    const blocker = wrapper.get('[data-testid="wizard-blocker"][data-check-id="terms.signed"]')
    expect(blocker.find('[data-testid="wizard-blocker-inline"]').exists()).toBe(true)
    expect(blocker.find('[data-testid="wizard-blocker-jump"]').exists()).toBe(false)
  })

  it('Wizard Submit is reachable with terms unaccepted and required fields empty', async () => {
    // COMP-791: dropping the client-side completeness/terms gate means Submit
    // is a plain button whatever the buffer holds — the backend's own
    // blockers are what refuse the press, never a disabled control.
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    const submitTransition = vi
      .spyOn(onboardingDataSource, 'submitMyOnboardingRequest')
      .mockResolvedValue()
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    // Reach Step 3
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await flushPromises()

    // Edit details back to Step 1 and clear required fields
    await wrapper.get('[data-testid="summary-edit-details"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="field-legal-name"]').setValue('')
    await openManualAddress(wrapper)
    await wrapper.get('[data-testid="field-street"]').setValue('')

    // Jump back to Step 3 (tabs remain unlocked via latching)
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await flushPromises()

    const submit = wrapper.get('[data-testid="wizard-submit"]')
    expect(submit.attributes('disabled')).toBeUndefined()
    await submit.trigger('click')
    await flushPromises()

    expect(submitTransition).toHaveBeenCalled()
  })

  it('renders the translated generic sentence, not the backend detail, when a 409 carries no named blockers', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ConflictError('Cannot submit a request in status Submitted'),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    expect(wrapper.find('[data-testid="wizard-blocker"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="wizard-action-error"]').text()).toBe(i18n.global.t('details.actionFailed'))
  })

  it('shows a submit refused by an unreachable backend in Dutch, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    i18n.global.locale.value = 'nl-NL'
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    const shown = wrapper.get('[data-testid="wizard-action-error"]').text()
    expect(shown).toBe(UNREACHABLE_NL)
    expect(shown).not.toContain(UNREACHABLE_DETAIL)
  })

  it('shows a submit that timed out in English, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(draftRequest)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockRejectedValueOnce(
      new UpstreamTimeoutError(TIMEOUT_DETAIL),
    )
    const wrapper = await mountAt(applyPath(DRAFT_ID))

    await submitDraftAt3(wrapper)

    const shown = wrapper.get('[data-testid="wizard-action-error"]').text()
    expect(shown).toBe(TIMEOUT_EN)
    expect(shown).not.toContain(TIMEOUT_DETAIL)
  })

  it('shows a not-found message for a request that is not the caller\'s', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValueOnce(undefined)

    const wrapper = await mountAt(applyPath('does-not-exist'))

    expect(wrapper.find('[data-testid="wizard-not-found"]').exists()).toBe(true)
  })
  /**
   * The wizard is a responsive surface (TDR-CORE-0048) and carries three of the
   * prototype's four mobile variables: `--content` (720px ceiling, dropped on a
   * phone), `--pad` (36px down to 20px) and `--cols2` (paired field rows down
   * to one column). Every collapse rides the app's single `desktop:` token —
   * Tailwind's stock scale is removed, so a stock prefix would paint nothing.
   */
  describe('the wizard screen responsive layout', () => {
    it('gives the content column a 720px ceiling above the breakpoint and none below', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID))

      expectContentColumn(wrapper, 'application-wizard', '[720px]')
    })

    it('stacks every paired field row of Step 1 below the breakpoint', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=1'))
      // Rewritten from the old five-field layout: the separate address fields only exist once a search finds
      // nothing, so open them to see every row the step can show.
      await openManualAddress(wrapper)

      // THREE paired grids, exactly: Organisation, the separate address fields and Your details. A count, not
      // `toBeGreaterThan(0)`, so a grid that lost its classes - or was flattened - cannot hide behind the others.
      const rows = wrapper
        .findAll('[data-testid="step-your-details"] div.grid')
        .filter((row) => row.classes().some((name) => name.startsWith('desktop:grid-cols-')))
      expect(rows).toHaveLength(3)
      for (const row of rows) {
        expect(row.classes()).toContain('grid-cols-1')
      }
      // House number and addition share one cell at every width, by design.
      const numberPair = wrapper.get('[data-testid="field-house-number"]').element.closest('div.grid')
      expect(numberPair?.classList.contains('grid-cols-2')).toBe(true)
      expect(numberPair?.querySelector('[data-testid="field-addition"]')).not.toBeNull()
    })

    it.each([
      ['1', 'wizard-next'],
      ['3', 'wizard-submit'],
    ])('stacks the Step %s action buttons full width below the breakpoint', async (step, action) => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID, `&step=${step}`))

      const button = wrapper.get(`[data-testid="${action}"]`)
      expect(button.classes()).toContain('w-full')
      expect(button.classes()).toContain('desktop:w-auto')
      const row = button.element.parentElement
      expect(row?.className).toContain('flex-col')
      expect(row?.className).toContain('desktop:flex-row')
    })

    it('carries no stock responsive prefix anywhere in the rendered wizard', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID))

      expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
    })
  })

  describe('SentBack: the administrator note and the way back', () => {
    const SENT_BACK_ID = '33333333-3333-3333-3333-333333333333'
    const NOTE = 'Please supply a valid Chamber of Commerce extract.'

    it('shows the callout with the note while step 1, 2 and 3 are each active', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        buildTestRequest({
          id: SENT_BACK_ID,
          status: 'SentBack',
          lastDecisionNote: NOTE,
          evidenceDetails: verificationOnFile({ matched: true }),
        }),
      )
      const wrapper = await mountAt(applyPath(SENT_BACK_ID))

      for (const index of [0, 1, 2]) {
        await wrapper.findAll('[data-testid="wizard-step-tab"]')[index].trigger('click')
        await flushPromises()

        const callouts = wrapper.findAll('[data-testid="changes-requested-callout"]')
        expect(callouts).toHaveLength(1)
        expect(callouts[0].text()).toContain('Note from the register administrator')
        expect(callouts[0].text()).toContain(NOTE)
      }
    })

    it.each(['Created', 'InProgress'] as const)('shows no callout on a %s request', async (status) => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
        buildTestRequest({ status, lastDecisionNote: NOTE }),
      )
      const wrapper = await mountAt(applyPath(SUBMITTED_ID))

      expect(wrapper.find('[data-testid="changes-requested-callout"]').exists()).toBe(false)
    })

    it('replaces the back link with a breadcrumb: My applications, then the organisation name (COMP-1389)', async () => {
      const wrapper = await mountAt(applyPath(SENT_BACK_ID))

      expect(wrapper.find('[data-testid="wizard-back"]').exists()).toBe(false)
      const crumb = wrapper.get('nav[data-testid="wizard-breadcrumb"]')
      const link = crumb.get('[data-testid="wizard-breadcrumb-list"]')
      expect(link.text()).toBe('My applications')
      expect(link.attributes('href')).toBe('/my-requests')
      expect(crumb.get('[data-testid="wizard-breadcrumb-current"]').text()).not.toBe('')
    })

    it('labels the breadcrumb nav with the shared Breadcrumb key', async () => {
      const wrapper = await mountAt(applyPath(SENT_BACK_ID))

      expect(wrapper.get('nav[data-testid="wizard-breadcrumb"]').attributes('aria-label')).toBe('Breadcrumb')
    })
  })

  describe('Step 1 frame and sections (COMP-1389)', () => {
    function seedUser() {
      const authStore = useAuthStore()
      authStore.user = { name: 'Owner Person', email: 'owner@example.org', roles: [] }
      authStore.status = 'authenticated'
    }

    it('groups Step 1 into Organisation and Your details and shows the signed-in address read-only', async () => {
      // Rewritten from the old layout: the contact section is now headed "Your details" with a line under it,
      // and a build without a register lookup asks the organisation documents at the bottom.
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      const details = wrapper.get('[data-testid="step-your-details"]')
      expect(details.findAll('h2').map((heading) => heading.text())).toEqual([
        'Organisation',
        'Your details',
        'Upload documents',
      ])
      expect(details.text()).toContain('This is the person submitting the request.')
      const email = details.get('[data-testid="field-contact-email"]')
      expect(email.text()).toBe('owner@example.org')
      expect(email.element.tagName).not.toBe('INPUT')
      expect(details.find('input[type="email"]').exists()).toBe(false)
    })

    it('uses the drop labels', async () => {
      // Rewritten from the old layout: one "Registered address" search field replaces the five address fields
      // (no Postcode label until the separate fields open), and only the role is optional now; the phone is required.
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      const labels = wrapper
        .get('[data-testid="step-your-details"]')
        .findAll('label, [data-testid="field-registry-id"] > span')
        .map((label) => label.text())
        .join('|')
      for (const expected of [
        'Registered name',
        'KvK number',
        'Registered address',
        'Website(optional)',
        'Full name',
        'Role(optional)',
        'Phone number',
      ]) {
        expect(labels).toContain(expected)
      }
      expect(labels).not.toContain('Phone number(optional)')
      expect(labels).not.toContain('Legal organisation name')
      expect(labels).not.toContain('Authorised representative')
      expect(labels).not.toContain('Postal code')
      expect(labels).not.toContain('Postcode')
      expect(labels).not.toContain('Country')
    })

    it('ends with Cancel, Next step and the autosave note, and has no Save button', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      const details = wrapper.get('[data-testid="step-your-details"]')
      expect(details.find('[data-testid="wizard-save"]').exists()).toBe(false)
      expect(details.get('[data-testid="wizard-cancel"]').text()).toBe('Cancel')
      expect(details.get('[data-testid="wizard-next"]').text()).toBe('Next step →')
      expect(details.get('[data-testid="wizard-autosave-note"]').text()).toBe(
        'Your answers are saved automatically, so you can leave and come back at any time.',
      )
    })

    it('Cancel keeps what was entered, saving it before returning to the list', async () => {
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      await openManualAddress(wrapper)
      await wrapper.get('[data-testid="field-street"]').setValue('Kade')
      await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
      await flushPromises()

      expect(put).toHaveBeenCalledTimes(1)
      expect((put.mock.calls[0][1].request as Record<string, unknown>).street).toBe('Kade')
      expect(router.currentRoute.value.path).toBe('/my-requests')
    })

    it('marks the required fields for assistive tech only, and asks no Country (items 62 and 63)', async () => {
      // Rewritten from the old layout: the "(required)" tails and the read-only Country field are gone; the
      // country was chosen at intake. Required fields keep aria-required, optional ones say "(optional)".
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      const details = wrapper.get('[data-testid="step-your-details"]')
      expect(details.find('[data-testid="field-country"]').exists()).toBe(false)
      expect(details.text()).not.toContain('Country')
      expect(details.findAll('[aria-required="true"]').length).toBeGreaterThan(0)
      expect(details.text()).not.toContain('(required)')
      expect(details.text()).toContain('(optional)')
    })
  })

  describe('the wizard frame: step rail, bottom bar and save on leave', () => {
    function seedUser() {
      const authStore = useAuthStore()
      authStore.user = { name: 'Owner Person', email: 'owner@example.org', roles: [] }
      authStore.status = 'authenticated'
    }

    it('draws the step rail as an ordered list of numbered circles joined by connectors', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(buildTestRequest())
      const wrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=2'), false, seedUser)

      const rail = wrapper.get('[data-testid="wizard-step-nav"]')
      expect(rail.element.tagName).toBe('OL')
      const items = rail.findAll(':scope > li')
      expect(items).toHaveLength(3)
      const circles = rail.findAll('[data-testid="wizard-step-circle"]')
      expect(circles.map((circle) => circle.text())).toEqual(['1', '2', '3'])
      for (const circle of circles) expect(circle.classes()).toContain('rounded-full')
      // Step 1 is done and Step 2 active: both filled; Step 3 is not.
      expect(circles[0].classes()).toContain('bg-accent')
      expect(circles[1].classes()).toContain('bg-accent')
      expect(circles[2].classes()).not.toContain('bg-accent')
      const connectors = rail.findAll('[data-testid="wizard-step-connector"]')
      expect(connectors).toHaveLength(2)
      expect(connectors[0].classes()).toContain('bg-accent')
      expect(connectors[1].classes()).not.toContain('bg-accent')
      expect(rail.findAll('[data-testid="wizard-step-tab"]').map((tab) => tab.text())).toEqual([
        '1Company details',
        '2Verification',
        '3Complete',
      ])
    })

    it('keeps the rail and the active step h1 and lead in one card', async () => {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(buildTestRequest())
      const wrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=2'), false, seedUser)

      const card = wrapper.get('[data-testid="wizard-step-card"]')
      expect(card.find('[data-testid="wizard-step-nav"]').exists()).toBe(true)
      const headings = card.findAll('h1')
      expect(headings).toHaveLength(1)
      expect(headings[0].text()).toBe('Verification')
      expect(card.get('[data-testid="wizard-step-lead"]').text()).not.toBe('')
    })

    it('puts Cancel first and Next last in a justify-between row, with the note after it', async () => {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      const bar = wrapper.get('[data-testid="wizard-bottom-bar"]')
      const row = bar.get('[data-testid="wizard-cancel"]').element.parentElement as HTMLElement
      expect(row.classList.contains('justify-between')).toBe(true)
      expect(row.firstElementChild?.getAttribute('data-testid')).toBe('wizard-cancel')
      expect(row.lastElementChild?.getAttribute('data-testid')).toBe('wizard-next')
      expect(row.lastElementChild?.textContent?.trim()).toBe('Next step →')
      const note = row.nextElementSibling as HTMLElement
      expect(note.getAttribute('data-testid')).toBe('wizard-autosave-note')
      expect(note.textContent?.trim()).toBe(
        'Your answers are saved automatically, so you can leave and come back at any time.',
      )
    })

    it('saves the edits before a breadcrumb click leaves the wizard', async () => {
      let routeAtSave = ''
      const put = vi
        .spyOn(ctnOnboarding, 'editMyOnboardingRequest')
        .mockImplementation(async () => {
          routeAtSave = router.currentRoute.value.path
        })
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      await openManualAddress(wrapper)
      await wrapper.get('[data-testid="field-street"]').setValue('Nieuwe Kade')
      await wrapper.get('[data-testid="wizard-breadcrumb-list"]').trigger('click')
      await flushPromises()

      expect(put).toHaveBeenCalledTimes(1)
      expect((put.mock.calls[0][1].request as Record<string, unknown>).street).toBe('Nieuwe Kade')
      expect(routeAtSave).toBe('/my-requests/apply')
      expect(router.currentRoute.value.path).toBe('/my-requests')
    })

    it('keeps the applicant on the wizard with the inline error when the leave-save fails', async () => {
      vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValue(
        new ApiError(500, 'Save failed'),
      )
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      await openManualAddress(wrapper)
      await wrapper.get('[data-testid="field-street"]').setValue('Nieuwe Kade')
      await wrapper.get('[data-testid="wizard-breadcrumb-list"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.path).toBe('/my-requests/apply')
      expect(wrapper.get('[data-testid="wizard-action-error"]').text()).toBe(i18n.global.t('details.actionFailed'))
    })

    it('does not save a second time when Cancel already did', async () => {
      const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest')
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

      await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
      await flushPromises()

      expect(put).toHaveBeenCalledTimes(1)
    })
  })

  describe('SentBack: the rejected items under the note', () => {
    const SENT_BACK_ID = '33333333-3333-3333-3333-333333333333'

    /** The a43-shaped SentBack fixture, reshaped per test. */
    function sentBackFixture(overrides: Partial<OnboardingRequest> = {}): OnboardingRequest {
      const fixture = buildOnboardingRequestFixtures().find((r) => r.id === SENT_BACK_ID)!
      return { ...structuredClone(fixture), ...overrides } as OnboardingRequest
    }

    /** The same request with the rejected mandate answered and verification on file, so step 3 unlocks. */
    function termsRejectedFixture(): OnboardingRequest {
      const fixture = sentBackFixture()
      fixture.identifiers![0].evidences = []
      return {
        ...fixture,
        evidenceDetails: verificationOnFile({ matched: true }),
        termsAndConditionsSigned: { id: 'tc-1', validationStatus: 'Rejected' },
      } as OnboardingRequest
    }

    async function mountSentBack(request: OnboardingRequest): Promise<VueWrapper> {
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(request)
      return mountAt(applyPath(SENT_BACK_ID))
    }

    const activeStep = (wrapper: VueWrapper) =>
      wrapper.get('[data-testid="wizard-step-tab"][data-active="true"]').attributes('data-step')

    it('lists a rejected document under the note and opens step 2 from it', async () => {
      const wrapper = await mountSentBack(sentBackFixture())

      const lines = wrapper.findAll('[data-testid="rejected-item"]')
      expect(lines).toHaveLength(1)
      expect(lines[0].text()).toBe('Verification document: upload a replacement')

      await lines[0].trigger('click')
      await flushPromises()

      expect(activeStep(wrapper)).toBe('2')
    })

    it('lists the terms when the answer is Rejected and opens step 3 from it', async () => {
      const wrapper = await mountSentBack(termsRejectedFixture())

      const lines = wrapper.findAll('[data-testid="rejected-item"]')
      expect(lines).toHaveLength(1)
      expect(lines[0].text()).toBe('Terms & conditions: sign again')

      await lines[0].trigger('click')
      await flushPromises()

      expect(activeStep(wrapper)).toBe('3')
    })

    it('lists the terms when only the signature evidence is Rejected', async () => {
      const request = termsRejectedFixture()
      request.termsAndConditionsSigned = {
        id: 'tc-1',
        validationStatus: 'Verified',
        evidences: [wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'sig-1', type: 'TermsAndConditionsSignature', validationStatus: 'Rejected' })],
      }
      const wrapper = await mountSentBack(request)

      expect(wrapper.findAll('[data-testid="rejected-item"]')).toHaveLength(1)
    })

    it('marks the terms "Sign again" on step 3 until the applicant signs again', async () => {
      const wrapper = await mountSentBack(termsRejectedFixture())
      await wrapper.get('[data-testid="rejected-item"]').trigger('click')
      await flushPromises()

      const marker = wrapper.get('[data-testid="terms-sign-again"]')
      expect(marker.text()).toBe('Sign again')
      expect(wrapper.get('[data-testid="terms-status"]').text()).toContain('not yet accepted')

      await acceptTermsFromModal(wrapper)
      await flushPromises()

      expect(wrapper.find('[data-testid="terms-sign-again"]').exists()).toBe(false)
    })

    it('opens step 2 with the verify-first sentence from the terms line when no verification is on file, and unlocks step 3 once it is', async () => {
      const unverified = termsRejectedFixture()
      unverified.evidenceDetails = null
      const wrapper = await mountSentBack(unverified)

      await wrapper.get('[data-testid="rejected-item"]').trigger('click')
      await flushPromises()

      expect(activeStep(wrapper)).toBe('2')
      expect(wrapper.get('[data-testid="verify-first-note"]').text()).toContain('Verify your organisation first')
      const stepThreeTab = wrapper.get('[data-testid="wizard-step-tab"][data-step="3"]')
      expect(stepThreeTab.attributes('disabled')).toBeDefined()

      // Step 3 stays out of reach: pressing Next on the unverified step does not advance.
      await wrapper.get('[data-testid="step-verification"] [data-testid="wizard-next"]').trigger('click')
      expect(activeStep(wrapper)).toBe('2')

      // Verification then lands (the upload reloads the request): Step 3 unlocks and the note clears.
      vi.spyOn(onboardingDataSource, 'uploadEvidenceDocument').mockResolvedValue(wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'Mandate' }))
      vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(termsRejectedFixture())
      const file = new File(['pdf'], 'volmacht.pdf', { type: 'application/pdf' })
      const input = wrapper.get('[data-testid="evidence-file"]')
      Object.defineProperty(input.element, 'files', { value: [file] })
      await input.trigger('change')
      await wrapper.get('[data-testid="evidence-upload"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="verify-first-note"]').exists()).toBe(false)
      const unlockedTab = wrapper.get('[data-testid="wizard-step-tab"][data-step="3"]')
      expect(unlockedTab.attributes('disabled')).toBeUndefined()
      await unlockedTab.trigger('click')
      await flushPromises()

      expect(activeStep(wrapper)).toBe('3')
      expect(wrapper.get('[data-testid="terms-sign-again"]').text()).toBe('Sign again')
      expect(wrapper.text()).toContain('Resubmit application')
    })

    it('goes straight to step 3 from the terms line when verification is already on file, with Sign again and Resubmit', async () => {
      const wrapper = await mountSentBack(termsRejectedFixture())

      await wrapper.get('[data-testid="rejected-item"]').trigger('click')
      await flushPromises()

      expect(activeStep(wrapper)).toBe('3')
      expect(wrapper.find('[data-testid="verify-first-note"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="terms-sign-again"]').text()).toBe('Sign again')
      expect(wrapper.text()).toContain('Resubmit application')
    })

    it('shows the note and no list when nothing was rejected', async () => {
      const request = sentBackFixture()
      request.identifiers![0].evidences = []
      const wrapper = await mountSentBack(request)

      expect(wrapper.get('[data-testid="changes-requested-note"]').text()).toContain('Chamber of Commerce')
      expect(wrapper.find('[data-testid="rejected-item"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="changes-requested-callout"] ul').exists()).toBe(false)
    })

    it('shows no Sign again marker when the terms were not rejected', async () => {
      const request = termsRejectedFixture()
      request.termsAndConditionsSigned = { id: 'tc-1', validationStatus: 'Verified', evidences: [] }
      const wrapper = await mountSentBack(request)
      await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="terms-sign-again"]').exists()).toBe(false)
    })

    it('names a rejected document without a stored file name the same in the callout and the Step 2 row', async () => {
      const wrapper = await mountSentBack(sentBackFixture())
      const calloutLine = wrapper.get('[data-testid="rejected-item"]').text()

      await wrapper.findAll('[data-testid="wizard-step-tab"]')[1].trigger('click')
      await flushPromises()
      const rowName = wrapper.get('[data-testid="evidence-document"]').text()

      expect(rowName).not.toBe('')
      expect(calloutLine).toContain(rowName)
    })

    it('shows no Sign again marker when the terms were rejected but no terms are required', async () => {
      vi.spyOn(onboardingDataSource, 'getCurrentTerms').mockRejectedValue(
        new ApiError(404, 'no current terms'),
      )
      const wrapper = await mountSentBack(termsRejectedFixture())
      await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="terms-sign-again"]').exists()).toBe(false)
    })

    it('labels the final button "Resubmit application" on a SentBack request', async () => {
      const request = termsRejectedFixture()
      const wrapper = await mountSentBack(request)

      expect(wrapper.get('[data-testid="wizard-submit"]').text()).toBe('Resubmit application')
    })

    it.each(['Created', 'InProgress'] as const)(
      'labels the final button "Submit application" on a %s request',
      async (status) => {
        vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
          buildTestRequest({ status }),
        )
        const wrapper = await mountAt(applyPath(SUBMITTED_ID))

        expect(wrapper.get('[data-testid="wizard-submit"]').text()).toBe('Submit application')
      },
    )
  })
})

describe('MyRequestsView application card', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    vi.restoreAllMocks()

    // Ensure the card sees an editable request by default so the wizard tests pass.
    vi.spyOn(onboardingDataSource, 'listMyOnboardingRequests').mockImplementation(async () => {
      const requests = buildOnboardingRequestFixtures()
      return requests.map((r) => (r.id === SUBMITTED_ID ? { ...r, status: 'InProgress' } : r))
    })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockImplementation(async (id) => {
      const requests = buildOnboardingRequestFixtures()
      const request = structuredClone(requests.find((r) => r.id === id))
      if (request && id === SUBMITTED_ID) asUnfilledInProgress(request)
      return request || Promise.reject(new Error(`No onboarding request with id ${id}`))
    })
  })

  it('opens the wizard via the descriptor edit route, carrying the request id', async () => {
    const lookup = vi.spyOn(onboardingDataSource, 'lookupEditRoute')
    const wrapper = await mountAt('/my-requests')

    // The continue action is its own button rather than the whole card.
    await wrapper.get('[data-testid="my-application-continue"]').trigger('click')
    await flushPromises()

    // The card consults the per-country descriptor and navigates to its editUrl
    // with the request id as a query — no hardcoded per-country path.
    expect(lookup).toHaveBeenCalledWith('NL')
    expect(router.currentRoute.value.path).toBe('/my-requests/apply')
    expect(router.currentRoute.value.query.requestId).toBe(SUBMITTED_ID)
  })

  /// The list is cached and load() short-circuits once loaded, so a submit
  /// must not drop the applicant back on a card still rendered from the
  /// pre-submit row. An open application is presented by the card, whose action
  /// is derived from that row's status — an editable request offers Continue, a
  /// submitted one only View — so the staleness is visible there rather than as
  /// a status chip. The list seam here deliberately keeps returning the OLD
  /// row: only the wizard's own post-write refresh can flip the action, so a
  /// regression cannot hide behind a second list fetch.
  it('re-renders the application card from the post-submit request, with no extra navigation', async () => {
    const created: OnboardingRequest = wire.onboardingRequest({
      createdAt: '2026-07-01T09:00:00Z',
      id: 'created-1',
      status: 'Created',
      legalName: 'Nieuwe Vaart B.V.',
      applicantName: 'Sanne Jansen',
      representativePhone: '+31 10 123 4567',
      intakeCountry: 'NL',
      identifiers: [kvkIdentifier('11112222')],
    })
    const submitted: OnboardingRequest = {
      ...created,
      status: 'NeedsReview',
      street: 'Kade',
      houseNumber: '1',
      postalCode: '3000 AA',
      city: 'Rotterdam',
      termsAndConditionsSigned: { id: 'tc-1', validationStatus: 'Verified', evidences: [] },
    }
    const list = vi
      .spyOn(onboardingDataSource, 'listMyOnboardingRequests')
      .mockResolvedValue([created])
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest')
      .mockResolvedValueOnce(created)
      .mockResolvedValue(submitted)
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockResolvedValue()

    // The applicant arrives from the list, so it is already cached and loaded.
    const wrapper = await mountAt('/my-requests')
    expect(wrapper.get('[data-testid="my-application-continue"]').text()).toBe('Continue →')
    expect(wrapper.get('[data-testid="my-application-card"]').text()).toContain('Created')

    router.push(applyPath('created-1'))
    await flushPromises()
    await wrapper.findAll('[data-testid="wizard-step-tab"]')[2].trigger('click')
    await acceptTermsFromModal(wrapper)
    await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/my-requests')
    // The request is in review now, so the card offers View rather than
    // Continue and its chip reads the new status. Both could only have come
    // off the refreshed row, since the list seam still returns the pre-submit
    // one.
    expect(wrapper.get('[data-testid="my-application-continue"]').text()).toBe('View →')
    expect(wrapper.get('[data-testid="my-application-card"]').text()).toContain('Needs review')
    expect(list).toHaveBeenCalledOnce()
  })
})

const BASE = '2026-01-01T00:00:00.000Z'

describe('ApplicationWizardView unsaved answers mirrored to localStorage', () => {
  // A wizard left mounted keeps its debounce and page listeners, and would write into the next test's storage.
  enableAutoUnmount(afterEach)

  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    localStorage.clear()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    vi.restoreAllMocks()
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    // Built once: the fixtures stamp updatedAt from the clock, and a draft is only restored against an equal one.
    const fixtures = buildOnboardingRequestFixtures()
    fixtures.forEach((fixture) => (fixture.updatedAt = BASE))
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockImplementation(async (id) => {
      const request = structuredClone(fixtures.find((r) => r.id === id))
      if (request && id === SUBMITTED_ID) asUnfilledInProgress(request)
      return request || Promise.reject(new Error(`No onboarding request with id ${id}`))
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    allowWizardDraftWrites()
  })

  const USER = 'applicant@example.com'
  const seedUser = () => {
    const authStore = useAuthStore()
    authStore.user = { name: 'Anneke de Vries', email: USER, roles: [] }
    authStore.status = 'authenticated'
  }
  const FIELDS = {
    legalName: 'field-legal-name',
    street: 'field-street',
    houseNumber: 'field-house-number',
    postalCode: 'field-postal-code',
    city: 'field-city',
    representativeName: 'field-representative-name',
    addition: 'field-addition',
    website: 'field-website',
    representativeRole: 'field-representative-role',
    representativePhone: 'field-representative-phone',
    kvkNumber: 'field-kvkNumber',
  } as const
  const valueOf = (wrapper: VueWrapper, testid: string) =>
    (wrapper.get(`[data-testid="${testid}"]`).element as HTMLInputElement).value
  /**
   * The address as the one "Registered address" field shows it after a reload: the separate fields are closed
   * again, and the restored street, number, postcode and city read back as one line.
   */
  const addressShown = (wrapper: VueWrapper) => valueOf(wrapper, 'field-address')
  const completeForm = (overrides: Partial<WizardForm> = {}): WizardForm => ({
    legalName: 'Draft B.V.',
    street: 'Typed Kade',
    houseNumber: '9',
    addition: '',
    postalCode: '3000 AA',
    city: 'Utrecht',
    representativeName: 'Typed Name',
    representativeRole: '',
    // Required on Step 1 since the designer made the phone mandatory (2026-11-23), so a complete form has one.
    representativePhone: '+31 6 1234 5678',
    website: '',
    identifier: { kvkNumber: '68750110' },
    ...overrides,
  })
  const seedDraft = (form = completeForm(), id = SUBMITTED_ID, base = BASE) =>
    writeWizardDraft(USER, id, { base, form, termsAccepted: false })
  const draftOf = (id = SUBMITTED_ID, base = BASE) => readWizardDraft(USER, id, base)

  it('does not put unsaved answers back when the page goes away after a sign-out click', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
      await wrapper.get(`[data-testid="${FIELDS.legalName}"]`).setValue('Typed Not Saved B.V.')
      // What the sign-out hook does on a plain click on any /logout link.
      suspendWizardDraftWrites()
      clearAllWizardDrafts()
      window.dispatchEvent(new Event('pagehide'))
      await vi.advanceTimersByTimeAsync(1000)
      wrapper.unmount()
      expect(localStorage.length).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('restores typed Step 1 answers after the wizard is unmounted and mounted again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const first = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
      await first.get(`[data-testid="${FIELDS.legalName}"]`).setValue('Typed Not Saved B.V.')
      await openManualAddress(first)
      await first.get(`[data-testid="${FIELDS.street}"]`).setValue('Typed Kade')
      await vi.advanceTimersByTimeAsync(1000)
      first.unmount()

      const second = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
      expect(valueOf(second, FIELDS.legalName)).toBe('Typed Not Saved B.V.')
      expect(addressShown(second)).toBe('Typed Kade')
    } finally {
      vi.useRealTimers()
    }
  })

  it('mirrors answers still pending in the debounce when the wizard unmounts', async () => {
    const first = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
    await openManualAddress(first)
    await first.get(`[data-testid="${FIELDS.city}"]`).setValue('Typed City')
    first.unmount()

    const second = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
    expect(addressShown(second)).toBe('Typed City')
  })

  it('restores every Step 1 field, the invalid one included, after a save the server refused', async () => {
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValue(
      new ValidationError('Validation failed', [
        { checkId: 'postalCode', messageKey: 'onboarding.validation.postalCode', message: 'invalid' },
      ]),
    )
    const first = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
    await first.get(`[data-testid="${FIELDS.legalName}"]`).setValue('Refused B.V.')
    await openManualAddress(first)
    await first.get(`[data-testid="${FIELDS.street}"]`).setValue('Refused Kade')
    await first.get(`[data-testid="${FIELDS.houseNumber}"]`).setValue('7')
    await first.get(`[data-testid="${FIELDS.postalCode}"]`).setValue('not a postcode')
    await first.get(`[data-testid="${FIELDS.city}"]`).setValue('Refused City')
    await first.get(`[data-testid="${FIELDS.representativeName}"]`).setValue('Refused Name')
    await first.get(`[data-testid="${FIELDS.addition}"]`).setValue('B')
    await first.get(`[data-testid="${FIELDS.website}"]`).setValue('https://refused.example')
    await first.get(`[data-testid="${FIELDS.representativeRole}"]`).setValue('Refused Role')
    await first.get(`[data-testid="${FIELDS.representativePhone}"]`).setValue('+31 6 1234 5678')
    await first.get(`[data-testid="${FIELDS.kvkNumber}"]`).setValue('1234')
    await first.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()
    first.unmount()

    const second = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
    expect(valueOf(second, FIELDS.legalName)).toBe('Refused B.V.')
    // All five address parts, the refused postcode included, back in the one address field.
    expect(addressShown(second)).toBe('Refused Kade 7 B, not a postcode Refused City')
    expect(valueOf(second, FIELDS.representativeName)).toBe('Refused Name')
    expect(valueOf(second, FIELDS.website)).toBe('https://refused.example')
    expect(valueOf(second, FIELDS.representativeRole)).toBe('Refused Role')
    expect(valueOf(second, FIELDS.representativePhone)).toBe('+31 6 1234 5678')
    expect(valueOf(second, FIELDS.kvkNumber)).toBe('1234')
  })

  it('ignores and removes an entry typed against a different server copy', async () => {
    seedDraft(completeForm({ legalName: 'Stale B.V.' }), SUBMITTED_ID, 'an-older-updatedAt')

    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    expect(valueOf(wrapper, FIELDS.legalName)).toBe('Acme Logistics B.V.')
    expect(draftOf(SUBMITTED_ID, 'an-older-updatedAt')).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('removes the entry after a successful Next', async () => {
    seedDraft()
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
    expect(addressShown(wrapper)).toBe('Typed Kade 9, 3000 AA Utrecht')

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()

    expect(ctnOnboarding.editMyOnboardingRequest).toHaveBeenCalled()
    expect(draftOf()).toBeNull()
  })

  it('removes the entry after Cancel saves', async () => {
    seedDraft()
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/my-requests')
    expect(draftOf()).toBeNull()
  })

  it('removes the entry after the route-leave save', async () => {
    seedDraft()
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    await wrapper.get('[data-testid="wizard-breadcrumb-list"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/my-requests')
    expect(draftOf()).toBeNull()
  })

  it('removes the entry after Submit', async () => {
    // updatedAt must equal the seeded base, or the entry is dropped as stale on mount and the spec proves nothing.
    const request = buildTestRequest({ evidenceDetails: verificationOnFile({ matched: true }), updatedAt: BASE })
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(request)
    vi.spyOn(onboardingDataSource, 'submitMyOnboardingRequest').mockResolvedValue()
    seedDraft()
    const wrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=3'), false, seedUser)
    expect(draftOf()?.form.street).toBe('Typed Kade')
    await acceptTermsFromModal(wrapper)

    await wrapper.get('[data-testid="wizard-submit"]').trigger('click')
    await flushPromises()

    expect(onboardingDataSource.submitMyOnboardingRequest).toHaveBeenCalled()
    expect(draftOf()).toBeNull()
  })

  it('keeps the entry when the save fails', async () => {
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockRejectedValue(new ApiError(500, 'Save failed'))
    seedDraft()
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    expect(draftOf()?.form.street).toBe('Typed Kade')
  })

  it('keys entries per request and per user', async () => {
    seedDraft(completeForm({ street: 'Other Request Kade' }), 'another-request')
    writeWizardDraft('someone-else@example.com', SUBMITTED_ID, {
      base: BASE,
      form: completeForm({ street: 'Someone Elses Kade' }),
      termsAccepted: false,
    })

    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    expect(addressShown(wrapper)).toBe('')
    expect(draftOf('another-request')?.form.street).toBe('Other Request Kade')
  })

  it('works as before, with no error shown, when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const put = vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockResolvedValue()
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    await openManualAddress(wrapper)
    await wrapper.get(`[data-testid="${FIELDS.street}"]`).setValue('Typed Kade')
    await wrapper.get('[data-testid="wizard-cancel"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="wizard-action-error"]').exists()).toBe(false)
    expect(put).toHaveBeenCalledTimes(1)
    expect((put.mock.calls[0][1].request as Record<string, unknown>).street).toBe('Typed Kade')
    expect(router.currentRoute.value.path).toBe('/my-requests')
  })
  it('keeps answers typed while a save is in flight, mirrored against the version the save made', async () => {
    let finishPut: () => void = () => {}
    vi.spyOn(ctnOnboarding, 'editMyOnboardingRequest').mockImplementation(
      () => new Promise<void>((resolve) => (finishPut = resolve)),
    )
    seedDraft()
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    await wrapper.get('[data-testid="wizard-next"]').trigger('click')
    await flushPromises()
    await openManualAddress(wrapper)
    await wrapper.get(`[data-testid="${FIELDS.city}"]`).setValue('Typed During Save')
    finishPut()
    await flushPromises()

    expect(draftOf()?.form.city).toBe('Typed During Save')
    wrapper.unmount()
  })

  it('mirrors the request being left when the route switches the wizard to another request', async () => {
    const OTHER_ID = '22222222-2222-2222-2222-222222222222'
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockImplementation(async (id) =>
      buildTestRequest({ id, updatedAt: BASE }),
    )
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    // Well inside the mirror's debounce.
    await openManualAddress(wrapper)
    await wrapper.get(`[data-testid="${FIELDS.city}"]`).setValue('Typed Before Switching')
    await router.push(applyPath(OTHER_ID))
    await flushPromises()

    expect(draftOf(SUBMITTED_ID)?.form.city).toBe('Typed Before Switching')
    expect(draftOf(OTHER_ID)).toBeNull()
    wrapper.unmount()
  })

  it('mirrors nothing for a request without a server updatedAt, having no version to check it against', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({ updatedAt: undefined }),
    )
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)

    await openManualAddress(wrapper)
    await wrapper.get(`[data-testid="${FIELDS.city}"]`).setValue('Typed City')
    wrapper.unmount()

    expect(localStorage.length).toBe(0)
  })

  it('keeps the route step when a restored draft leaves Step 1 invalid but the saved request is complete', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(buildTestRequest({ updatedAt: BASE }))
    seedDraft(completeForm({ legalName: '' }))

    const wrapper = await mountAt(applyPath(SUBMITTED_ID, '&step=2'), false, seedUser)

    expect(wrapper.get('[data-testid="step-verification"]').isVisible()).toBe(true)
    expect(valueOf(wrapper, FIELDS.legalName)).toBe('')
  })

  it('mirrors nothing for a request only opened, though the stored court is named once its options load', async () => {
    vi.spyOn(onboardingDataSource, 'getMyOnboardingRequest').mockResolvedValue(
      buildTestRequest({
        intakeCountry: 'DE',
        postalCode: '10115',
        identifiers: [euidIdentifier('DED2601V.HRB12345')],
        updatedAt: BASE,
      }),
    )
    const wrapper = await mountAt(applyPath(SUBMITTED_ID), false, seedUser)
    expect(wrapper.get('[data-testid="field-registerCourt"]').text()).toContain('Amtsgericht München')

    wrapper.unmount()

    expect(localStorage.length).toBe(0)
  })
})
