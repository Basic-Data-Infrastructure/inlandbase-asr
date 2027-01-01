import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import kvkLogo from '@/assets/logos/kvk.svg'
import ControlButton from '@/components/ControlButton.vue'
import DocumentTypeTags from '@/components/DocumentTypeTags.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import { onboardingDataSource, type Evidence } from '@/data'
import { buildOnboardingRequestFixtures } from '@/data/mock/fixtures'
import { applyReviewScenario } from '@/data/mock/reviewScenarios'

/**
 * A document in the request's Documents column: its icon or logo, name, who supplied it and when, its status, and
 * (for a stored file) the page itself in the browser's PDF viewer. A
 * fetched register extract shows as its head only, with the source's logo. Built from the portal's mock data: the
 * German applicant's uploaded extract and mandate, and the Dutch request's fetched KvK extract.
 */
const meta = { title: 'Shared/Details/Review document card' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const GERMAN = '22222222-2222-2222-2222-222222222222'
const DUTCH = '11111111-1111-1111-1111-111111111111'

const documentId = (evidence: Evidence) => (evidence.details as { documentId?: string } | undefined)?.documentId
const fileName = (evidence: Evidence) => (evidence.details as { fileName?: string } | undefined)?.fileName

/** The German applicant's own uploads, as the review shows them: an extract and a mandate, each a readable page. */
function germanUploads(): Evidence[] {
  const now = Date.now()
  const row = buildOnboardingRequestFixtures(now).find((candidate) => candidate.id === GERMAN)
  if (!row) return []
  applyReviewScenario(row, 'no-auto-check', now)
  return row.identifiers?.[0]?.evidences ?? []
}
async function evidencesOf(requestId: string): Promise<Evidence[]> {
  const request = await onboardingDataSource.getOnboardingRequest(requestId)
  return (request?.identifiers ?? []).flatMap((identifier) => identifier.evidences ?? [])
}

/**
 * A stored file, open: its name and size, "Enlarge", and the page itself in the browser's PDF viewer. The same card
 * in the admin review, the participant's request page and the wizard's last step.
 */
export const Open: Story = {
  name: 'Open (the page in the viewer)',
  loaders: [async () => ({ evidences: germanUploads() })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard },
    setup: () => ({ evidence: (loaded.evidences as Evidence[])[0], documentId, fileName }),
    template: `
      <div class="max-w-lg">
        <ReviewDocumentCard
          :evidence="evidence"
          meta="Klaus Bauer · 13 nov 2026"
          :document-id="documentId(evidence)"
          :file-name="fileName(evidence)"
        />
      </div>`,
  }),
}

/**
 * An approved stored file, open, with what can be done to the file itself (revoke it) before "Enlarge". The button
 * goes in the `file-actions` slot; only documents the admin can still revoke get it.
 */
export const OpenWithFileAction: Story = {
  name: 'Open, with a file action (revoke)',
  loaders: [async () => ({ evidences: germanUploads() })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard, ControlButton },
    setup: () => ({ evidence: { ...(loaded.evidences as Evidence[])[0], validationStatus: 'Approved' }, documentId, fileName }),
    template: `
      <div class="max-w-lg">
        <ReviewDocumentCard
          :evidence="evidence"
          meta="Klaus Bauer · 13 nov 2026"
          :document-id="documentId(evidence)"
          :file-name="fileName(evidence)"
        >
          <template #file-actions><ControlButton type="button">Intrekken</ControlButton></template>
        </ReviewDocumentCard>
      </div>`,
  }),
}

/**
 * The register's extract in step 1, in every state the review shows it: what can be done on the row's own line
 * (expire an approved one, fetch again), and the status as a mark after the buttons, its word on hover. "Mislukt" is the extract that never
 * arrived: the same head, with fetching again.
 */
export const RegisterExtract: Story = {
  name: 'Fetched register extract (head only)',
  loaders: [async () => ({ evidences: (await evidencesOf(DUTCH)).filter((evidence) => evidence.type === 'RegisterExtract') })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard },
    setup: () => ({
      evidence: (loaded.evidences as Evidence[])[0],
      kvkLogo,
      states: [
        { name: 'Goed', meta: 'Automatisch · 17 nov 2026', status: { tone: 'good', label: 'Goed' }, expire: true, refetch: true },
        { name: 'In beoordeling', meta: 'Automatisch · 17 nov 2026', status: { tone: 'toReview', label: 'In beoordeling' }, expire: true, refetch: true },
        { name: 'Verlopen', meta: 'Automatisch · 17 nov 2026', status: { tone: 'rejected', label: 'Verlopen' }, refetch: true, expired: true },
        { name: 'Uitgeschreven', meta: 'Automatisch · 17 nov 2026', status: { tone: 'rejected', label: 'Uitgeschreven' }, refetch: true },
        { name: 'Mislukt (never arrived)', meta: 'Ophalen mislukt · 17 nov 2026', status: { tone: 'rejected', label: 'Mislukt' }, refetch: true },
      ],
    }),
    template: `
      <div class="flex max-w-xl flex-col gap-6">
        <section v-for="state in states" :key="state.name" class="flex flex-col gap-2">
          <h3 class="text-label font-semibold text-ink-secondary">{{ state.name }}</h3>
          <div class="rounded-card bg-canvas p-3">
            <ReviewDocumentCard :evidence="state.expired ? { ...evidence, validationStatus: 'Expired' } : evidence" title="Registeruittreksel" :meta="state.meta" :logo="kvkLogo" :status="state.status" head-only status-marker>
              <template #actions>
                <button v-if="state.expire" type="button" class="h-8 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink">Intrekken</button>
                <button v-if="state.refetch" type="button" class="h-8 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink"><span aria-hidden="true">↻</span> Opnieuw ophalen</button>
              </template>
            </ReviewDocumentCard>
          </div>
        </section>
      </div>`,
  }),
}

/** On a participant's detail the documents are looked up, not read one by one: every row starts shut, electronic evidence too. */
export const StartClosed: Story = {
  name: 'Starts closed (participant detail)',
  loaders: [async () => ({ evidences: germanUploads() })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard },
    setup: () => ({ evidences: loaded.evidences as Evidence[], documentId, fileName }),
    template: `
      <div class="flex max-w-lg flex-col gap-3">
        <ReviewDocumentCard
          v-for="evidence in evidences"
          :key="evidence.id"
          :evidence="evidence"
          :meta="'Klaus Bauer · 13 nov 2026'"
          :document-id="documentId(evidence)"
          :file-name="fileName(evidence)"
          start-closed
        >
          <template #actions><span class="text-note text-ink-secondary">Proves: signing authority</span></template>
        </ReviewDocumentCard>
      </div>`,
  }),
}

export const ElectronicEvidence: Story = {
  name: 'Electronic evidence and terms',
  render: () => ({
    components: { ReviewDocumentCard },
    template: `<div class="flex max-w-xl flex-col gap-5"><ReviewDocumentCard title="Uploaded mandate" :evidence="{type:'Mandate',validationStatus:'Approved'}" meta="Shared on 23 July 2026" start-closed /><ReviewDocumentCard title="Terms of participation" :evidence="{type:'TermsAndConditionsSignature',validationStatus:'Approved'}" meta="Accepted on 23 July 2026" :status="{tone:'good',label:'Accepted'}" head-only /><ReviewDocumentCard title="Electronic evidence" :evidence="{type:'Mandate',validationStatus:'Pending',details:{}}" meta="No stored file" /></div>`,
  }),
}

const KINDS = [
  { id: 'register-extract', label: 'Handelsregisterauszug', tone: 'sky' as const },
  { id: 'mandate', label: 'Vollmacht', tone: 'plum' as const },
  { id: 'other', label: 'Anders', tone: 'slate' as const },
]

/**
 * Sorted by kind: the kind tags above the page, no heading, the kind as a tag while the row is shut, and a
 * document without a kind outlined in red.
 */
export const WithKind: Story = {
  name: 'With its kind (sorting documents)',
  loaders: [async () => ({ evidences: germanUploads() })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard, DocumentTypeTags },
    setup: () => ({ evidences: loaded.evidences as Evidence[], documentId, fileName, KINDS, picked: ['register-extract'], none: [] }),
    template: `
      <div class="flex max-w-lg flex-col gap-3">
        <ReviewDocumentCard
          :evidence="evidences[1]"
          meta="Klaus Bauer · 13 nov 2026"
          :document-id="documentId(evidences[1])"
          :file-name="fileName(evidences[1])"
          :title="fileName(evidences[1])"
          class="ring-1 ring-status-rejected/40"
        >
          <template #tags>
            <div class="rounded-card bg-white p-3">
              <DocumentTypeTags v-model="none" :options="KINDS" invalid aria-label="Wat voor document is dit?" />
            </div>
          </template>
        </ReviewDocumentCard>
        <ReviewDocumentCard
          :evidence="evidences[0]"
          meta="Klaus Bauer · 13 nov 2026"
          :document-id="documentId(evidences[0])"
          :file-name="fileName(evidences[0])"
          :title="fileName(evidences[0])"
          :expanded="false"
        >
          <template #badge><DocumentTypeTags :model-value="picked" :options="KINDS" readonly aria-label="Soort" /></template>
          <template #tags>
            <div class="rounded-card bg-white p-3">
              <DocumentTypeTags v-model="picked" :options="KINDS" aria-label="Wat voor document is dit?" />
            </div>
          </template>
        </ReviewDocumentCard>
      </div>`,
  }),
}

/**
 * Rejected and expired, while sorting: the document stays in the list with its kind, and a mark after the tag says
 * it no longer counts. Hover or focus the mark for its word.
 */
export const RejectedAndExpired: Story = {
  name: 'Rejected and expired (sorting documents)',
  loaders: [async () => ({ evidences: germanUploads() })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard, DocumentTypeTags },
    setup: () => {
      const [extract, mandate] = loaded.evidences as Evidence[]
      return {
        expired: { ...extract!, validationStatus: 'Expired' } as Evidence,
        rejected: { ...mandate!, validationStatus: 'Rejected' } as Evidence,
        documentId,
        fileName,
        KINDS,
      }
    },
    template: `
      <div class="flex max-w-lg flex-col gap-3 pt-10">
        <ReviewDocumentCard v-for="(evidence, i) in [rejected, expired]" :key="i"
          :evidence="evidence"
          meta="Klaus Bauer · 13 nov 2026"
          :document-id="documentId(evidence)"
          :file-name="fileName(evidence)"
          :title="fileName(evidence)"
          :expanded="false"
          status-marker
        >
          <template #badge>
            <DocumentTypeTags :model-value="[i === 0 ? 'mandate' : 'register-extract']" :options="KINDS" readonly aria-label="Soort" />
          </template>
        </ReviewDocumentCard>
      </div>`,
  }),
}

/**
 * Read-only: what the applicant sees on her request page and in the wizard's last step. Each document shows its one
 * tag next to the toggle, open or shut; nothing can be changed.
 */
export const ReadOnly: Story = {
  name: 'Read-only (applicant request page)',
  loaders: [async () => ({ evidences: germanUploads() })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard, DocumentTypeTags },
    setup: () => ({ evidences: loaded.evidences as Evidence[], documentId, fileName, KINDS, extract: ['register-extract'], other: ['other'] }),
    template: `
      <div class="flex max-w-lg flex-col gap-2 rounded-card bg-white p-6">
        <ReviewDocumentCard
          v-for="(evidence, index) in evidences.slice(0, 2)"
          :key="evidence.id"
          :evidence="evidence"
          meta="Klaus Bauer · 13 nov 2026"
          :document-id="documentId(evidence)"
          :file-name="fileName(evidence)"
          :title="fileName(evidence)"
          start-closed
        >
          <template #badge><DocumentTypeTags :model-value="index === 0 ? other : extract" :options="KINDS" readonly aria-label="Soort" /></template>
        </ReviewDocumentCard>
      </div>`,
  }),
}

/** Renamable: a double-click on the name edits it in place. Enter or leaving the field saves, Escape cancels. */
export const Renamable: Story = {
  name: 'Renamable (double-click the name)',
  loaders: [async () => ({ evidences: germanUploads() })],
  render: (_args, { loaded }) => ({
    components: { ReviewDocumentCard },
    setup: () => {
      const evidence = (loaded.evidences as Evidence[])[0]
      const name = ref(evidence ? fileName(evidence) : undefined)
      return { evidence, name, documentId }
    },
    template: `
      <div class="flex max-w-lg flex-col gap-3">
        <ReviewDocumentCard
          v-if="evidence"
          :evidence="evidence"
          meta="Klaus Bauer · 13 nov 2026"
          :document-id="documentId(evidence)"
          :file-name="name"
          :title="name"
          :expanded="false"
          renamable
          @rename="(next) => (name = next)"
        />
      </div>`,
  }),
}
