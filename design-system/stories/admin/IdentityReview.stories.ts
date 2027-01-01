import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { computed, shallowRef, watch } from 'vue'

import { useDocumentKinds } from '@/composables/useDocumentKinds'
import { onboardingDataSource, type IntakeCountry } from '@/data'
import { resetMockOnboardingData, seedMockReviewScenario, type ReviewScenario } from '@/data/mock'
import { IDENTITY_TYPE_ID } from '@/lib/documentTypes'
import ReviewSteps from '@/views/admin/ReviewSteps.vue'

const meta = { title: 'Admin portal/Review/Manual signatory identity' } satisfies Meta
export default meta
type Story = StoryObj<{ country?: string }>

type Example = { country: string; scenario: ReviewScenario; registerIdLabel: string }

async function loadReview(id: string) {
  const [request, evaluation, activities] = await Promise.all([
    onboardingDataSource.getOnboardingRequest(id),
    onboardingDataSource.getEvaluation(id),
    onboardingDataSource.listActivity(id),
  ])
  return { request, evaluation, activities }
}

function example([first, ...others]: [Example, ...Example[]]): Story {
  const examples = [first, ...others]
  return {
    ...(others.length ? {
      args: { country: first.country },
      argTypes: {
        country: { name: 'Country', options: examples.map(({ country }) => country), control: 'inline-radio' },
      },
    } : {}),
    render: (args) => ({
      components: { ReviewSteps },
      setup: () => {
        const preview = shallowRef<Awaited<ReturnType<typeof loadReview>> & {
          registerIdLabel: string
          refresh: () => Promise<void>
        }>()
        watch(() => args.country, (country, _previous, onCleanup) => {
          const { scenario, registerIdLabel } = examples.find((entry) => entry.country === country) ?? first
          let active = true
          onCleanup(() => { active = false })
          preview.value = undefined
          resetMockOnboardingData()
          const id = seedMockReviewScenario(scenario)
          const refresh = async () => {
            const review = await loadReview(id)
            if (active) preview.value = { ...review, registerIdLabel, refresh }
          }
          return refresh()
        }, { immediate: true })
        const documents = computed(() => preview.value?.request?.identifiers?.flatMap((identifier) => identifier.evidences ?? []) ?? [])
        const kinds = useDocumentKinds(documents, computed(() => (preview.value?.request?.intakeCountry ?? undefined) as IntakeCountry | undefined))
        // Step 0 done: this story has no documents panel to sort them in. The identity record is the ID document.
        watch(() => kinds.untagged.value, (untagged) => {
          for (const evidence of untagged) {
            const identity = evidence.details?.fileName === 'identity-verification-record.pdf'
            kinds.setKind(evidence, identity ? IDENTITY_TYPE_ID : kinds.types.value[0]!.id)
          }
        }, { immediate: true })
        return { preview, documents, kinds }
      },
      template: `<div class="max-w-3xl"><ReviewSteps v-if="preview?.request"
        :request="preview.request" :evaluation="preview.evaluation" :activities="preview.activities"
        :documents="documents" :kinds="kinds"
        decidable :register-id-label="preview.registerIdLabel"
        @changed="preview.refresh" /></div>`,
    }),
  }
}
export const New = example([
  { country: 'Netherlands', scenario: 'manual-id', registerIdLabel: 'KvK-nummer' },
  { country: 'Germany', scenario: 'no-auto-check', registerIdLabel: 'EUID' },
])
export const Accepted = example([
  { country: 'Germany', scenario: 'german-ready', registerIdLabel: 'EUID' },
])
