import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import PrimeVue from 'primevue/config'

import ProofDocumentList from '@/components/ProofDocumentList.vue'
import RequestDetailsView from '@basic-data-infrastructure/admin-portal/views/admin/RequestDetailsView.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { useToasts } from '@/composables/useToasts'
import { onboardingDataSource } from '@/data'
import { resetMockOnboardingData, seedMockReviewScenario, type ReviewScenario } from '@/data/mock'

const verifyMockDecision = onboardingDataSource.verifyDecision.bind(onboardingDataSource)

async function mountReview(scenario: ReviewScenario, organisationAccepted = false) {
  const id = seedMockReviewScenario(scenario)
  if (organisationAccepted) await verifyMockDecision(id, 'valid-registered-company', 'Organisation checked')
  const router = createRouter({ history: createMemoryHistory(), routes })
  router.push(`/admin/requests/${id}`)
  await router.isReady()
  const wrapper = mount(RequestDetailsView, {
    props: { requestId: id },
    global: { plugins: [createPinia(), router, i18n, PrimeVue] },
  })
  await flushPromises()
  return wrapper
}

describe('Request details review — register and documents', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    setActivePinia(createPinia())
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("never compares the applicant's name with the register's: no name check and no 'the name matches' line", async () => {
    const wrapper = await mountReview('new')

    const step1 = wrapper.get('[data-testid="review-step-1"]')
    expect(step1.find('[data-testid="review-check-register.name-match"]').exists()).toBe(false)
    expect(step1.text()).not.toContain('Company name matches the register')
    expect(wrapper.get('[data-testid="review-check-register.active"]').text()).not.toContain('The name matches')
  })

  it("lists the applicant's entry with the wizard's own fields, leaving the register's data to its extract", async () => {
    const wrapper = await mountReview('new')

    const entry = wrapper.get('[data-testid="review-applicant-entry"]')
    const labels = entry.findAll('dt').map((label) => label.text())
    expect(labels).toEqual(['Country', 'Trade name', 'Street', 'House number', 'Addition', 'Postcode', 'City', 'Website'])
    expect(entry.text()).not.toContain('KvK number')
  })

  it("heads step 1's register data with the register's own extract, which can be fetched again there", async () => {
    const wrapper = await mountReview('new')

    const head = wrapper.get('[data-testid="review-step-1"] [data-testid="review-register-extract"]')
    expect(head.find('[data-evidence-type="RegisterExtract"]').exists()).toBe(true)
    expect(head.find('[data-testid="review-refetch-register"]').exists()).toBe(true)
  })

  it('shows the numbers the system fetched under the extract, and leaves out an LEI it found none of', async () => {
    const wrapper = await mountReview('partial')

    const box = wrapper.get('[data-testid="review-minor-box"]')
    expect(box.text()).toContain('Fetched from the European business register')
    expect(box.text()).toContain('NLNHR.68750110')
    // An LEI not found is left out, as is the service's own "no conflicts" line.
    expect(box.text()).not.toContain('LEI')
    expect(box.text()).not.toMatch(/conflict/i)
    // The EUID can always be fetched again.
    expect(box.find('[data-testid="review-refetch-euid"]').exists()).toBe(true)
    expect(box.find('[role="tooltip"]').exists()).toBe(false)
  })

  it('leaves out the VAT row on a Dutch request, as nothing fetches a Dutch VAT number', async () => {
    const wrapper = await mountReview('partial')

    expect(wrapper.get('[data-testid="review-minor-box"]').text()).not.toContain('VAT')
  })

  it('lists only uploaded documents in the Documents column', async () => {
    const wrapper = await mountReview('no-auto-check')

    const types = wrapper
      .get('[data-testid="documents-column"]')
      .findAll('[data-testid="review-document"]')
      .map((card) => card.attributes('data-evidence-type'))
    expect(types).toContain('RegisterExtract')
    expect(types).toContain('Mandate')
    // The signed terms are the same text for everyone who signed that version: not evidence, so not listed.
    expect(types).not.toContain('TermsAndConditionsSignature')
  })

  it("adds an administrator's own upload to the Documents column", async () => {
    const wrapper = await mountReview('new')

    await wrapper.get('[data-testid="documents-upload-open"]').trigger('click')
    await flushPromises()
    const input = wrapper.get('[data-testid="document-upload-modal"] [data-testid="field-file"]')
    const file = new File(['%PDF'], 'paspoort.pdf', { type: 'application/pdf' })
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    await wrapper.get('[data-testid="document-upload-submit"]').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="documents-column"]').text()).toContain('paspoort.pdf')
  })


  it('shows no "to review" status on an uploaded document, which accepting its step does not move', async () => {
    const wrapper = await mountReview('no-auto-check')

    const mandate = wrapper
      .get('[data-testid="documents-column"]')
      .findAll('[data-testid="review-document"]')
      .find((card) => card.attributes('data-evidence-type') === 'Mandate')!
    expect(mandate.find('[data-testid="review-document-status"]').exists()).toBe(false)
  })

  it('confirms a decision with a pill at the bottom, as the decision bar sits low on the page', async () => {
    const wrapper = await mountReview('all-good')

    await wrapper.get('[data-testid="action-approve"]').trigger('click')
    await wrapper.get('[data-testid="modal-note"]').setValue('All steps checked.')
    await wrapper.get('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(useToasts().toasts.map((toast) => toast.message)).toContain('Acme Logistics B.V. approved')
  })
})

describe('Request details review — the reason the administrator types', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    setActivePinia(createPinia())
    i18n.global.locale.value = 'en-GB'
    useToasts().toasts.splice(0)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('writes nothing, and says why, when Accept is pressed on an empty reason', async () => {
    const verify = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const wrapper = await mountReview('new')

    await wrapper.get('[data-testid="review-approve-step-1"]').trigger('click')
    await flushPromises()

    expect(verify).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="review-reason-step-1-error"]').text()).toBe('Enter a reason first')
  })

  it("approves step 1 with the administrator's own reason and shows it back in the box, which then reads only", async () => {
    const verify = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const wrapper = await mountReview('new')

    await wrapper.get('[data-testid="review-reason-step-1-text"]').setValue('Register extract matches the request.')
    await wrapper.get('[data-testid="review-approve-step-1"]').trigger('click')
    await flushPromises()

    expect(verify).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'Register extract matches the request.')
    const box = wrapper.get('[data-testid="review-reason-step-1-box"]')
    expect(box.attributes('data-answer')).toBe('accepted')
    const field = wrapper.get<HTMLTextAreaElement>('[data-testid="review-reason-step-1-text"]')
    expect(field.element.value).toBe('Register extract matches the request.')
    expect(field.attributes('readonly')).toBeDefined()
  })

  it("records a check's judgement with the typed reason", async () => {
    const record = vi.spyOn(onboardingDataSource, 'recordJudgement')
    const wrapper = await mountReview('no-auto-check', true)

    await wrapper.get('[data-testid="review-reason-terms.signatory-authorized-text"]').setValue('Mandate does not cover signing.')
    await wrapper.get('[data-testid="review-reject-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(record).toHaveBeenCalledWith(
      expect.any(String),
      'terms.signatory-authorized',
      'Rejected',
      'Mandate does not cover signing.',
      expect.anything(),
    )
    expect(wrapper.get('[data-testid="review-reason-terms.signatory-authorized-box"]').attributes('data-answer')).toBe(
      'rejected',
    )
  })

  it('answers the contact step as a whole, with its own reason, as the service has no checks under it', async () => {
    const verify = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const wrapper = await mountReview('partial')

    expect(wrapper.find('[data-testid="review-accept-verification.on-file"]').exists()).toBe(false)
    await wrapper.get('[data-testid="review-reason-step-2-text"]').setValue('eHerkenning identifies the contact person.')
    await wrapper.get('[data-testid="review-approve-step-2"]').trigger('click')
    await flushPromises()

    expect(verify).toHaveBeenCalledWith(expect.any(String), 'contact-person-identity', 'eHerkenning identifies the contact person.')
    expect(wrapper.get('[data-testid="review-reason-step-2-box"]').attributes('data-answer')).toBe('accepted')
  })

  it("reads the EUID's reason back from the activity after the page loads again", async () => {
    const first = await mountReview('no-auto-check')
    const id = first.props('requestId') as string
    const proof = first.findAllComponents(ProofDocumentList).find((candidate) => candidate.props('testid') === 'review-reason-identifier.euid.verified-evidence')!
    proof.vm.$emit('update:modelValue', [proof.props('documents')[0]!.id])
    await flushPromises()
    await first.get('[data-testid="review-reason-identifier.euid.verified-text"]').setValue('EUID checked in BRIS.')
    await first.get('[data-testid="review-accept-identifier.euid.verified"]').trigger('click')
    await flushPromises()
    first.unmount()

    const router = createRouter({ history: createMemoryHistory(), routes })
    router.push(`/admin/requests/${id}`)
    await router.isReady()
    const again = mount(RequestDetailsView, { props: { requestId: id }, global: { plugins: [createPinia(), router, i18n, PrimeVue] } })
    await flushPromises()

    const field = again.get<HTMLTextAreaElement>('[data-testid="review-reason-identifier.euid.verified-text"]')
    expect(field.element.value).toBe('EUID checked in BRIS.')
  })
})
