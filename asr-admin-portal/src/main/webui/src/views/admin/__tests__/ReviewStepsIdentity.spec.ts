import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'

import { computed, defineComponent, h, type PropType } from 'vue'

import ReviewSteps from '@basic-data-infrastructure/admin-portal/views/admin/ReviewSteps.vue'
import ProofDocumentList from '@/components/ProofDocumentList.vue'
import { useDocumentKinds } from '@/composables/useDocumentKinds'
import { IDENTITY_TYPE_ID } from '@/lib/documentTypes'
import { i18n } from '@/i18n'
import { onboardingDataSource, type AdminOnboardingRequest, type Evaluation, type Evidence, type IntakeCountry } from '@/data'
import { resetMockOnboardingData, seedMockReviewScenario, type ReviewScenario } from '@/data/mock'

/**
 * The review as the request page mounts it, with the documents sorted by kind (which only a component's setup can
 * read), and step 0 already done: the identity record tagged as an identity document, every other one with the
 * country's first kind.
 */
const Review = defineComponent({
  props: {
    request: { type: Object as PropType<AdminOnboardingRequest>, required: true },
    evaluation: { type: Object as PropType<Evaluation>, default: undefined },
    documents: { type: Array as PropType<Evidence[]>, required: true },
    registerIdLabel: { type: String, required: true },
  },
  setup(props) {
    const kinds = useDocumentKinds(
      computed(() => props.documents),
      computed(() => (props.request.intakeCountry ?? undefined) as IntakeCountry | undefined),
    )
    for (const evidence of kinds.untagged.value) {
      const identity = evidence.details?.fileName === 'identity-verification-record.pdf'
      kinds.setKind(evidence, identity ? IDENTITY_TYPE_ID : kinds.types.value[0]!.id)
    }
    return () =>
      h(ReviewSteps, {
        request: props.request,
        evaluation: props.evaluation,
        documents: props.documents,
        registerIdLabel: props.registerIdLabel,
        kinds,
        decidable: true,
      })
  },
})

/** Ticks exactly these documents as the evidence in one step's box. */
function tickProof(box: ReturnType<ReturnType<typeof mount>['get']>, ids: string[]) {
  box.findComponent(ProofDocumentList).vm.$emit('update:modelValue', ids)
}

beforeEach(() => {
  resetMockOnboardingData()
  setActivePinia(createPinia())
  i18n.global.locale.value = 'en-GB'
})
afterEach(() => vi.restoreAllMocks())

describe('manual signatory identity', () => {
  it.each([
    ['no-auto-check', 'valid-registered-company'],
  ] as const)('requires a linked identification document before accepting %s', async (scenario: ReviewScenario, companyDecision) => {
    const id = seedMockReviewScenario(scenario)
    await onboardingDataSource.verifyDecision(id, companyDecision, 'Organisation checked')
    const request = (await onboardingDataSource.getOnboardingRequest(id))!
    const documents = request.identifiers?.flatMap((identifier) => identifier.evidences ?? []) ?? []
    const identityDocument = documents.find((document) => document.details?.fileName === 'identity-verification-record.pdf')!
    const record = vi.spyOn(onboardingDataSource, 'recordJudgement')
    const wrapper = mount(Review, {
      props: { request, evaluation: await onboardingDataSource.getEvaluation(id), documents, registerIdLabel: 'Register number' },
      global: { plugins: [createPinia(), i18n, PrimeVue] },
    })
    await flushPromises()
    const identity = wrapper.get('[data-testid="review-step-2"]')
    expect(identity.get('h3').text()).toBe('Signatory identity')
    expect(identity.text()).toContain('Manual document review')
    expect(identity.text()).not.toContain('eHerkenning')
    await identity.get('textarea').setValue('Identity checked against the supporting documents')
    tickProof(identity, [])
    await flushPromises()
    await identity.get('[data-testid="review-accept-identity.signatory-verified"]').trigger('click')
    await flushPromises()
    expect(record).not.toHaveBeenCalled()
    tickProof(identity, [identityDocument.id])
    await flushPromises()
    await identity.get('[data-testid="review-accept-identity.signatory-verified"]').trigger('click')
    await flushPromises()
    expect(record).toHaveBeenCalledWith(id, 'identity.signatory-verified', 'Approved', 'Identity checked against the supporting documents', identityDocument.id)
    const evaluation = await onboardingDataSource.getEvaluation(id)
    expect(evaluation?.attributeRequirements?.find((decision) => decision.id === 'contact-person-identity')?.validationStatus).toBe('Verified')
    wrapper.unmount()
  })
})

describe('manual identity save failures', () => {
  const reason = 'Identity checked against the supporting documents'
  async function pendingIdentity() {
    const id = seedMockReviewScenario('no-auto-check')
    await onboardingDataSource.verifyDecision(id, 'valid-registered-company', 'Organisation checked')
    const request = (await onboardingDataSource.getOnboardingRequest(id))!
    const documents = request.identifiers?.flatMap((identifier) => identifier.evidences ?? []) ?? []
    const document = documents.find((entry) => entry.details?.fileName === 'identity-verification-record.pdf')!
    const wrapper = mount(Review, {
      props: { request, evaluation: await onboardingDataSource.getEvaluation(id), documents, registerIdLabel: 'EUID' },
      global: { plugins: [createPinia(), i18n, PrimeVue] },
    })
    await flushPromises()
    const box = wrapper.get('[data-testid="review-step-2"]')
    tickProof(box, [document.id])
    await box.get('textarea').setValue(reason)
    return { id, document, wrapper, box }
  }

  it('keeps a failed document-link save pending and retries with the entered work', async () => {
    const { id, wrapper, box } = await pendingIdentity()
    const link = vi.spyOn(onboardingDataSource, 'linkReviewDocuments').mockRejectedValueOnce(new Error('Link refused'))
    const record = vi.spyOn(onboardingDataSource, 'recordJudgement')
    await box.get('[data-testid="review-accept-identity.signatory-verified"]').trigger('click')
    await flushPromises()
    expect(record).not.toHaveBeenCalled()
    expect(box.get('[role="alert"]').text()).not.toBe('')
    expect((box.get('textarea').element as HTMLTextAreaElement).value).toBe(reason)
    expect((await onboardingDataSource.getEvaluation(id))?.attributeRequirements?.find((decision) => decision.id === 'contact-person-identity')?.validationStatus).toBe('Pending')
    await box.get('[data-testid="review-accept-identity.signatory-verified"]').trigger('click')
    await flushPromises()
    expect(link).toHaveBeenCalledTimes(2)
    expect(record).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('shows a retryable step box if its judgement saved but verifying the step failed', async () => {
    const { id, document, wrapper, box } = await pendingIdentity()
    const verify = vi.spyOn(onboardingDataSource, 'verifyDecision').mockRejectedValueOnce(new Error('Step refused'))
    await box.get('[data-testid="review-accept-identity.signatory-verified"]').trigger('click')
    await flushPromises()
    await wrapper.setProps({ request: (await onboardingDataSource.getOnboardingRequest(id))!, evaluation: await onboardingDataSource.getEvaluation(id) })
    await flushPromises()
    expect(wrapper.get('[data-testid="review-reason-step-2-error"]').text()).not.toBe('')
    const retry = wrapper.get('[data-testid="review-reason-step-2-text"]')
    await retry.setValue(reason)
    const proof = wrapper.findAllComponents(ProofDocumentList).find((candidate) => candidate.props('testid') === 'review-reason-step-2-evidence')!
    proof.vm.$emit('update:modelValue', [document.id])
    await flushPromises()
    await wrapper.get('[data-testid="review-approve-step-2"]').trigger('click')
    await flushPromises()
    expect(verify).toHaveBeenCalledTimes(2)
    expect((await onboardingDataSource.getEvaluation(id))?.attributeRequirements?.find((decision) => decision.id === 'contact-person-identity')?.validationStatus).toBe('Verified')
    wrapper.unmount()
  })
})
