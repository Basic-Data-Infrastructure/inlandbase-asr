<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import ControlButton from '@/components/ControlButton.vue'
import DocumentTypeTags from '@/components/DocumentTypeTags.vue'
import RequestDetailsSkeleton from '@/components/RequestDetailsSkeleton.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import FilterButton from '@/components/filters/FilterButton.vue'
import FilterChips from '@/components/filters/FilterChips.vue'
import FilterGroup from '@/components/filters/FilterGroup.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import SearchField from '@/components/filters/SearchField.vue'
import type { FilterChip } from '@/components/filters/filterChip'
import type { DocumentKinds } from '@/composables/useDocumentKinds'
import type { Evidence } from '@/data'
import { reviewDocumentMeta } from '@/lib/reviewDocument'
import type { ReviewTone } from '@/lib/reviewTone'
import { foldText } from '@/lib/searchText'

/**
 * The review's Documents panel when documents are sorted by kind (mock design). Every upload says what it is with
 * the same tags the applicant used ("What kind of document is this?"), above its page. Documents without a kind come
 * first, as a queue: only the first is open; picking its kind closes it, puts it in its place and opens the next.
 * A search and a filter (kind, the step it counts for, who uploaded it) keep a long list workable.
 */
const props = defineProps<{
  kinds: DocumentKinds
  /** Who supplied a document and when, as the review's other document rows say it. */
  metaOf: (evidence: Evidence) => string
  /** The documents are still being read: grey placeholder rows rather than "no documents yet", which would not be true. */
  loading?: boolean
  /**
   * Look-up only (a participant's page): the same search, filter and tags, but tags are read, not picked; no upload,
   * no renaming, no step filter (there are no steps), and every card starts closed.
   */
  readonly?: boolean
  /** The documents to list instead of the kinds' own list: a participant keeps every document of its request. */
  documents?: readonly Evidence[]
  /** The document that starts open (the one a participant sent with its answer). */
  openId?: string
  /** The status a card shows instead of the evidence's own (signed terms: "Getekend"). */
  statusOf?: (evidence: Evidence) => { tone: ReviewTone; label: string } | undefined
  /** Said after the status in its mark's tooltip (a participant's page: what the document proves). */
  statusNoteOf?: (evidence: Evidence) => string | undefined
}>()

const emit = defineEmits<{ upload: []; enlarge: [evidence: Evidence] }>()

const { t, locale } = useI18n()

const T = 'details.review.tagging'
const documents = computed(() => props.documents ?? props.kinds.listed.value)
const ownFileName = (evidence: Evidence) =>
  props.kinds.nameOf(evidence) ?? (evidence.details as { fileName?: string } | undefined)?.fileName
const fileNameOf = (evidence: Evidence) => ownFileName(evidence) ?? reviewDocumentMeta(t, locale.value, evidence)
/** The evidence as the enlarged view should name it: with the name the admin gave it here. */
const withName = (evidence: Evidence): Evidence =>
  props.kinds.nameOf(evidence)
    ? { ...evidence, details: { ...(evidence.details as Record<string, unknown> | undefined), fileName: props.kinds.nameOf(evidence) } }
    : evidence
const documentIdOf = (evidence: Evidence) => (evidence.details as { documentId?: string } | undefined)?.documentId
const uploaderOf = (evidence: Evidence): 'applicant' | 'admin' => (evidence.source === 'ByParticipant' ? 'applicant' : 'admin')
const stepName = (step: number) => t(`${T}.stepName.${step}`)

// ---- Search and filter -------------------------------------------------------------------------------------------

const search = ref('')
const menuOpen = ref(false)
const NO_KIND = 'none'
const kindFilter = ref(new Set<string>())
const stepFilter = ref(new Set<string>())
const uploaderFilter = ref(new Set<string>())

function toggleIn(set: Set<string>, value: string, on: boolean): Set<string> {
  const next = new Set(set)
  if (on) next.add(value)
  else next.delete(value)
  return next
}

function matches(evidence: Evidence, skip?: 'kind' | 'step' | 'uploader'): boolean {
  const query = foldText(search.value.trim())
  if (query && !foldText(fileNameOf(evidence)).includes(query)) return false
  const kind = props.kinds.kindOf(evidence) ?? NO_KIND
  if (skip !== 'kind' && kindFilter.value.size > 0 && !kindFilter.value.has(kind)) return false
  const steps = props.kinds.stepsOf(evidence).map(String)
  if (skip !== 'step' && stepFilter.value.size > 0 && !(steps.length ? steps : [NO_KIND]).some((step) => stepFilter.value.has(step))) {
    return false
  }
  if (skip !== 'uploader' && uploaderFilter.value.size > 0 && !uploaderFilter.value.has(uploaderOf(evidence))) return false
  return true
}

/** How many documents an option would show, the other filters applied. */
const facet = (skip: 'kind' | 'step' | 'uploader', test: (evidence: Evidence) => boolean) =>
  documents.value.filter((evidence) => matches(evidence, skip) && test(evidence)).length

const activeCount = computed(() => kindFilter.value.size + stepFilter.value.size + uploaderFilter.value.size)

const kindOptions = computed(() => [
  ...props.kinds.options.value.map((option) => ({ id: option.id, label: option.label })),
  { id: NO_KIND, label: t(`${T}.noKind`) },
])
const stepOptions = computed(() => [
  ...[1, 2, 3].map((step) => ({ id: String(step), label: `${step} · ${stepName(step)}` })),
  { id: NO_KIND, label: t(`${T}.countsNowhere`) },
])
const uploaderOptions = computed(() => [
  { id: 'applicant', label: t(`${T}.uploaderApplicant`) },
  { id: 'admin', label: t(`${T}.uploaderAdmin`) },
])

const chips = computed<FilterChip[]>(() => {
  const chip = (key: string, name: string, set: Set<string>, labels: { id: string; label: string }[], clear: () => void) =>
    set.size === 0
      ? []
      : [{ key, name, values: labels.filter((option) => set.has(option.id)).map((option) => option.label), remove: clear }]
  return [
    ...chip('kind', t(`${T}.filterKind`), kindFilter.value, kindOptions.value, () => (kindFilter.value = new Set())),
    ...chip('step', t(`${T}.filterStep`), stepFilter.value, stepOptions.value, () => (stepFilter.value = new Set())),
    ...chip('uploader', t(`${T}.filterUploader`), uploaderFilter.value, uploaderOptions.value, () => (uploaderFilter.value = new Set())),
  ]
})

const searchField = ref<InstanceType<typeof SearchField> | null>(null)

function clearAll() {
  search.value = ''
  kindFilter.value = new Set()
  stepFilter.value = new Set()
  uploaderFilter.value = new Set()
}

// ---- The queue -----------------------------------------------------------------------------------------------------

/** Documents without a kind first, in upload order; the others after them, as they came. */
/**
 * The order the cards stand in: those without a kind first, as the list was when it loaded or a document arrived. A
 * pick does not reorder it, so the card just tagged stays where it is, open, under the admin's eye.
 */
const order = ref<string[]>([])
watch(
  () => documents.value.map((evidence) => evidence.id ?? ''),
  (ids) => {
    const known = order.value.filter((id) => ids.includes(id))
    if (known.length === ids.length) return
    const all = documents.value
    order.value = [...all.filter((evidence) => !props.kinds.kindOf(evidence)), ...all.filter((evidence) => !!props.kinds.kindOf(evidence))]
      .map((evidence) => evidence.id ?? '')
  },
  { immediate: true },
)
/**
 * Cards picked while a filter is on: they keep their place in the filtered list (the "without a kind" list loses a
 * card the moment it gets one otherwise), until the filters change.
 */
const kept = reactive(new Set<string>())
watch([search, kindFilter, stepFilter, uploaderFilter], () => kept.clear())

const shown = computed(() =>
  documents.value
    .filter((evidence) => matches(evidence) || kept.has(evidence.id ?? ''))
    .sort((a, b) => order.value.indexOf(a.id ?? '') - order.value.indexOf(b.id ?? '')),
)

/** Which documents are open, by id. Only the first document without a kind starts open. */
const expanded = reactive(new Map<string, boolean>())
const firstUntagged = () => props.kinds.untagged.value[0]
watch(
  () => documents.value.map((evidence) => evidence.id ?? ''),
  (ids) => {
    const fresh = ids.filter((id) => !expanded.has(id))
    for (const id of fresh) expanded.set(id, id === props.openId)
    const next = props.readonly ? undefined : firstUntagged()
    if (fresh.length > 0 && next?.id && ![...expanded.values()].some(Boolean)) expanded.set(next.id, true)
  },
  { immediate: true },
)

/** The kind that asks for a note: a document that is none of the others (say, one PDF that holds them all). */
const OTHER_KIND = 'other'

/**
 * A pick sets the kind and nothing else: the card stays open where it stands, so the admin sees what they did.
 * Picking "Other" opens a modal for a note on what the document is; the note shows as the tag's tooltip. Skipping
 * keeps the pick without a note. A document that leaves "Other" loses its note.
 */
function pick(evidence: Evidence, ids: string[]) {
  // Only a card on screen keeps its place; one picked from elsewhere (the enlarged view from a step) stays filtered.
  if (evidence.id && shown.value.some((card) => card.id === evidence.id)) kept.add(evidence.id)
  props.kinds.setKind(evidence, ids[0])
  if (ids[0] === OTHER_KIND) {
    noteFor.value = evidence
    noteDraft.value = props.kinds.noteOf(evidence) ?? ''
  } else {
    props.kinds.setNote(evidence, '')
  }
}

/** A click in the tag box that hits no tag unpicks the document's kind. */
function clearOnBlank(event: MouseEvent, evidence: Evidence) {
  if (!(event.target instanceof Element) || event.target.closest('button')) return
  if (props.kinds.kindOf(evidence)) pick(evidence, [])
}

/** The document whose "Other" note is being written, or null. */
const noteFor = ref<Evidence | null>(null)
const noteDraft = ref('')
function saveNote() {
  if (noteFor.value) props.kinds.setNote(noteFor.value, noteDraft.value)
  noteFor.value = null
}
const notesOf = (evidence: Evidence) => ({ [OTHER_KIND]: props.kinds.noteOf(evidence) })

function setAll(open: boolean) {
  for (const evidence of shown.value) expanded.set(evidence.id ?? '', open)
}

const panel = ref<HTMLElement | null>(null)

/** Step 0's "show in the panel": only the documents without a kind, the first one open, the panel in view. */
function showUntagged() {
  clearAll()
  kindFilter.value = new Set([NO_KIND])
  const next = firstUntagged()
  if (next?.id) expanded.set(next.id, true)
  panel.value?.scrollIntoView({
    block: 'start',
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

defineExpose({ showUntagged, pick })

</script>

<template>
  <section ref="panel" data-testid="documents-card" class="scroll-mt-6 rounded-card border border-line bg-white">
    <div class="flex min-h-13 items-center justify-between gap-3 px-5 pt-5">
      <h2 data-testid="documents-card-header" class="flex items-center gap-2 text-panel-title font-bold text-ink">
        {{ t('details.review.documents.title') }}
        <span class="rounded-pill bg-canvas px-2 py-0.5 text-hint font-semibold text-ink-secondary">{{ documents.length }}</span>
      </h2>
      <ControlButton v-if="!readonly" icon="upload" type="button" data-testid="documents-upload-open" @click="emit('upload')">
        {{ t('details.review.documents.upload') }}
      </ControlButton>
    </div>

    <div class="flex flex-col gap-3 p-5 pt-4">
      <RequestDetailsSkeleton v-if="loading" part="documents" />
      <div
        v-else-if="documents.length === 0"
        data-testid="documents-empty"
        class="rounded-card border-2 border-dashed border-line px-6 py-10 text-center text-body-sm font-semibold text-ink"
      >
        {{ t('details.noDocuments') }}
      </div>
      <template v-else>
      <div class="flex items-center gap-2">
        <SearchField
          ref="searchField"
          v-model="search"
          class="min-w-0 flex-1"
          :placeholder="t(`${T}.searchPlaceholder`)"
          :label="t(`${T}.searchLabel`)"
          input-testid="documents-search"
        />
        <FilterButton
          v-model:open="menuOpen"
          :label="t(`${T}.filter`)"
          :count="activeCount"
          align="end"
          data-testid="documents-filter"
        >
          <FilterGroup :title="t(`${T}.filterKind`)">
            <FilterOption
              v-for="option in kindOptions"
              :key="option.id"
              :checked="kindFilter.has(option.id)"
              :count="facet('kind', (evidence) => (kinds.kindOf(evidence) ?? NO_KIND) === option.id)"
              @change="kindFilter = toggleIn(kindFilter, option.id, $event)"
            >
              {{ option.label }}
            </FilterOption>
          </FilterGroup>
          <FilterGroup v-if="!readonly" :title="t(`${T}.filterStep`)">
            <FilterOption
              v-for="option in stepOptions"
              :key="option.id"
              :checked="stepFilter.has(option.id)"
              :count="
                facet('step', (evidence) =>
                  option.id === NO_KIND
                    ? kinds.stepsOf(evidence).length === 0
                    : kinds.stepsOf(evidence).map(String).includes(option.id),
                )
              "
              @change="stepFilter = toggleIn(stepFilter, option.id, $event)"
            >
              {{ option.label }}
            </FilterOption>
          </FilterGroup>
          <FilterGroup :title="t(`${T}.filterUploader`)">
            <FilterOption
              v-for="option in uploaderOptions"
              :key="option.id"
              :checked="uploaderFilter.has(option.id)"
              :count="facet('uploader', (evidence) => uploaderOf(evidence) === option.id)"
              @change="uploaderFilter = toggleIn(uploaderFilter, option.id, $event)"
            >
              {{ option.label }}
            </FilterOption>
          </FilterGroup>
        </FilterButton>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <FilterChips
          class="min-w-0 flex-1"
          :result-text="t(`${T}.result`, { shown: shown.length, total: documents.length })"
          :chips="chips"
          :clearable="chips.length > 0 || search.trim() !== ''"
          @clear-all="(clearAll(), searchField?.focus())"
        />
        <p class="flex shrink-0 items-center gap-1 text-note text-ink-secondary">
          <button type="button" data-testid="documents-open-all" class="cursor-pointer hover:text-ink hover:underline" @click="setAll(true)">
            {{ t(`${T}.openAll`) }}
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" data-testid="documents-close-all" class="cursor-pointer hover:text-ink hover:underline" @click="setAll(false)">
            {{ t(`${T}.closeAll`) }}
          </button>
        </p>
      </div>

      <ReviewDocumentCard
        v-for="evidence in shown"
        :key="evidence.id"
        :evidence="evidence"
        :title="readonly ? ownFileName(evidence) : fileNameOf(evidence)"
        :meta="metaOf(evidence)"
        :document-id="documentIdOf(evidence)"
        :file-name="readonly ? ownFileName(evidence) : fileNameOf(evidence)"
        :status="statusOf?.(evidence)"
        :status-note="statusNoteOf?.(evidence)"
        :expanded="expanded.get(evidence.id ?? '') ?? false"
        :class="readonly || kinds.kindOf(evidence) ? '' : 'ring-1 ring-status-rejected/40'"
        @update:expanded="(open: boolean) => expanded.set(evidence.id ?? '', open)"
        :renamable="!readonly"
        status-marker
        @rename="(name: string) => kinds.rename(evidence, name)"
        @enlarge="emit('enlarge', withName(evidence))"
      >
        <template #badge>
          <DocumentTypeTags
            v-if="kinds.kindOf(evidence)"
            :model-value="[kinds.kindOf(evidence) ?? '']"
            :options="kinds.options.value"
            :notes="notesOf(evidence)"
            readonly
            icon-when-narrow
            :aria-label="t(`${T}.filterKind`)"
          />
          <span
            v-else-if="!readonly"
            data-testid="review-document-no-kind"
            class="inline-flex h-7 items-center rounded-pill border border-dashed border-status-rejected/60 bg-white px-2.5 text-label font-semibold text-status-rejected"
            >{{ t(`${T}.noKind`) }}</span
          >
        </template>
        <template v-if="$slots.actions" #actions>
          <slot name="actions" :evidence="evidence" />
        </template>
        <template v-if="!readonly" #tags>
          <!-- A click on the white space around the tags takes the picked one off, as a click on the tag itself does. -->
          <div data-testid="review-document-kind" class="rounded-card bg-white p-3" @click="clearOnBlank($event, evidence)">
            <DocumentTypeTags
              :model-value="kinds.kindOf(evidence) ? [kinds.kindOf(evidence) ?? ''] : []"
              :options="kinds.options.value"
              :invalid="!kinds.kindOf(evidence)"
              :notes="notesOf(evidence)"
              :aria-label="t(`${T}.typeLabel`)"
              testid="review-document-kind"
              @update:model-value="(ids: string[]) => pick(evidence, ids)"
            />
          </div>
        </template>
        <template v-if="$slots['file-actions']" #file-actions>
          <slot name="file-actions" :evidence="evidence" />
        </template>
        <template v-if="$slots.notes" #notes>
          <slot name="notes" :evidence="evidence" />
        </template>
      </ReviewDocumentCard>
      <p v-if="shown.length === 0" class="py-6 text-center text-body-sm text-ink-secondary">{{ t(`${T}.noMatch`) }}</p>
      </template>
    <ConfirmModal
      v-model="noteDraft"
      :visible="noteFor !== null"
      action="note"
      :title="t(`${T}.otherNote.title`)"
      :description="t(`${T}.otherNote.description`)"
      :note-label="t(`${T}.otherNote.label`)"
      :confirm-label="t(`${T}.otherNote.save`)"
      :cancel-label="t(`${T}.otherNote.skip`)"
      test-id="document-note-modal"
      @cancel="noteFor = null"
      @confirm="saveNote"
    />
    </div>
  </section>
</template>
