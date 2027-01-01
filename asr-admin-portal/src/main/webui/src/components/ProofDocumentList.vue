<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import DocumentTypeTags, { type DocumentTypeTag } from '@/components/DocumentTypeTags.vue'
import FilterButton from '@/components/filters/FilterButton.vue'
import HoverTip from '@/components/HoverTip.vue'
import SearchField from '@/components/filters/SearchField.vue'
import ProofDocumentChip from '@/components/ProofDocumentChip.vue'
import { foldText } from '@/lib/searchText'

/** One of the request's documents, as the review offers it as evidence for a step. */
export interface DocumentOption {
  readonly id: string
  /** The file name, or the review's name for the document. */
  readonly title: string
  /** Who supplied it and when. */
  readonly meta: string
  /** What the document is (its kind's id). */
  readonly kind?: string
  /** Its kind counts for the step it is offered on, so it starts ticked as that step's proof (the admin may untick it). */
  readonly suggested?: boolean
}

/**
 * The proof for one review step, as one line of chips ({@link ProofDocumentChip}): each document in its kind's colour
 * and icon, with its full file name and a tick box. A document's kind only suggests the steps it counts for: those
 * start in the line, ticked. When every document fits on the line, they all show and there is no menu. Otherwise the
 * line never wraps: the ticked documents take it first, the unticked suggested ones fill the room left, and whatever
 * does not fit moves into the "+ Document" menu, whose button counts the ticked ones in it ("+ 2 more"). That order is
 * set once, so a tick never moves a chip between the line and the menu. The menu lists the documents the line does
 * not show, as the same chips, the ticked ones on top; hovering its button names the ticked ones in it.
 *
 * Read-only (an answered step), the line shows only the ticked documents, as plain tags that open the document.
 */
const ticked = defineModel<string[]>({ required: true })

const props = defineProps<{
  documents: readonly DocumentOption[]
  /** The kinds a document can have, for each document's tag colour and icon. */
  kindTags?: readonly DocumentTypeTag[]
  readonly?: boolean
  disabled?: boolean
  testid: string
}>()

const emit = defineEmits<{ open: [documentId: string] }>()

const { t } = useI18n()

/** A file name longer than this may be cut off in a read-only tag, so the tag shows it whole as its tooltip. */
const LONG_NAME = 40

const menuOpen = ref(false)
const query = ref('')

/** The documents the step's kinds do not suggest: they join the line only once ticked. */
const others = computed(() => props.documents.filter((document) => !document.suggested))

/** Unsuggested documents ticked before (a reopened answer) are candidates for the line too; ticking one later is not. */
const ownTicked = others.value.filter((document) => ticked.value.includes(document.id)).map((document) => document.id)
/** When not every document fits, the line keeps to these: the suggested ones and the ones ticked before. */
const isCandidate = (document: DocumentOption) => !!document.suggested || ownTicked.includes(document.id)

/** The order the line fills in: the documents ticked when the step opened first. Fixed, so a tick never re-lays it. */
const priority = [
  ...props.documents.filter((document) => ticked.value.includes(document.id)),
  ...props.documents.filter((document) => !ticked.value.includes(document.id)),
].map((document) => document.id)
const rank = (id: string) => {
  const at = priority.indexOf(id)
  return at < 0 ? priority.length : at
}

/**
 * Every document is rendered in the line, in the {@link priority} order, so each can be measured; {@link measure}
 * decides which ones show.
 */
const row = computed(() =>
  props.readonly
    ? props.documents.filter((document) => ticked.value.includes(document.id))
    : [...props.documents].sort((a, b) => rank(a.id) - rank(b.id)),
)

/** A document's tag: its kind's colour and icon, with its file name; grey without a kind (the power of attorney). */
function tagOf(document: DocumentOption): DocumentTypeTag {
  const kind = props.kindTags?.find((tag) => tag.id === document.kind)
  return { id: document.id, label: document.title, tone: kind?.tone ?? 'slate', icon: kind?.icon ?? 'file' }
}

const isTicked = (id: string) => ticked.value.includes(id)

function setTicked(id: string, on: boolean) {
  ticked.value = on ? [...ticked.value.filter((other) => other !== id), id] : ticked.value.filter((other) => other !== id)
}

/**
 * The menu's order: the ticked documents first, then the rest, each in the request's order. It is fixed when the menu
 * opens, so a tick inside it never makes a chip jump.
 */
const menuOrder = ref<string[]>([])
watch(menuOpen, (open) => {
  if (!open) return
  query.value = ''
  menuOrder.value = [
    ...props.documents.filter((document) => isTicked(document.id)),
    ...props.documents.filter((document) => !isTicked(document.id)),
  ].map((document) => document.id)
})
const menuItems = computed(() => {
  const needle = foldText(query.value.trim())
  return menuOrder.value
    .map((id) => props.documents.find((document) => document.id === id))
    .filter((document): document is DocumentOption => !!document && inMenu(document))
    .filter((document) => !needle || foldText(document.title).includes(needle))
})

/**
 * Which of the line's chips fit on it. When every document fits, they all show and the menu button goes; otherwise
 * the candidates fill the line next to the button and the rest wait in its menu. Every chip stays rendered, the ones
 * that do not show taken out of the flow and hidden, so each can be measured again when the line's width changes.
 */
const rowRef = ref<HTMLElement | null>(null)
const lineRef = ref<HTMLElement | null>(null)
const addRef = ref<HTMLElement | null>(null)
const fitting = ref<ReadonlySet<string> | null>(null)
/** Every document fits on the line: no menu button. */
const allFit = ref(false)
/** The gap between chips, `gap-1.5`. */
const GAP = 6

let buttonRoom = 0

function measure() {
  const list = rowRef.value
  if (!list || props.readonly) return
  const all = [...list.querySelectorAll<HTMLElement>('[data-proof-tag]')]
  const width = lineRef.value?.clientWidth ?? 0
  const total = all.reduce((sum, chip) => sum + chip.offsetWidth, 0) + GAP * Math.max(all.length - 1, 0)
  allFit.value = all.length > 0 && total <= width
  if (allFit.value) {
    fitting.value = new Set(all.map((chip) => chip.dataset.proofTag ?? ''))
    return
  }
  const chips = all
    .filter((chip) => chip.dataset.candidate === 'true')
    .sort((a, b) => rank(a.dataset.proofTag ?? '') - rank(b.dataset.proofTag ?? ''))
  // The line leaves room for the widest label the button has had ("+ Document" or "+ 2 more"), so a label that
  // changes with the line never makes it give a chip back and forth.
  buttonRoom = Math.max(buttonRoom, addRef.value?.offsetWidth ?? 0)
  const room = width - buttonRoom - GAP
  let used = 0
  const fit = new Set<string>()
  // A chip too long for what is left gives its place to a shorter one after it, so the line stays full.
  for (const chip of chips) {
    const next = used + (fit.size > 0 ? GAP : 0) + chip.offsetWidth
    if (next > room) continue
    used = next
    fit.add(chip.dataset.proofTag ?? '')
  }
  fitting.value = fit
}

let observer: ResizeObserver | undefined
onMounted(() => {
  // Where there is no ResizeObserver (a test's DOM), the line is measured once, without width changes.
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => measure())
    if (lineRef.value) observer.observe(lineRef.value)
  }
  measure()
})
onBeforeUnmount(() => observer?.disconnect())
watch(
  () => [props.documents.length, props.readonly],
  () => nextTick(measure),
)

const shows = (id: string) => props.readonly || !fitting.value || fitting.value.has(id)
/** The documents the line does not show: the menu's. */
const inMenu = (document: DocumentOption) => !shows(document.id)
const tickedInMenu = computed(() => props.documents.filter((document) => inMenu(document) && isTicked(document.id)))
/** The button counts the ticked documents in the menu ("+ 2 more"); with none, it offers to add one. */
const buttonLabel = computed(() =>
  tickedInMenu.value.length > 0
    ? t('details.review.proof.more', { count: tickedInMenu.value.length })
    : t('details.review.proof.add'),
)
// The label's width changes the room left for the line. While the menu is open the line stays as it is, so a tick
// there never moves a chip; it is measured again once the menu closes.
watch([buttonLabel, menuOpen], () => {
  if (!menuOpen.value) nextTick(measure)
})

</script>

<template>
  <section v-if="row.length > 0 || (!readonly && documents.length > 0)" :data-testid="testid" class="flex flex-col gap-1.5">
    <h4 class="text-label font-semibold text-ink-secondary">
      {{ t('details.review.proof.heading') }}
      <span v-if="!readonly" :data-testid="`${testid}-count`" class="font-normal text-ink-muted">
        · {{ t('details.review.proof.count', { picked: ticked.length, total: documents.length }) }}
      </span>
    </h4>
    <div ref="lineRef" class="relative flex min-w-0 items-center gap-1.5">
      <ul ref="rowRef" class="flex min-w-0 items-center gap-1.5" :class="readonly ? 'flex-wrap' : 'flex-nowrap'">
        <li
          v-for="document in row"
          :key="document.id"
          :data-proof-tag="document.id"
          :data-candidate="isCandidate(document)"
          :data-testid="`${testid}-row`"
          :data-ticked="isTicked(document.id)"
          :aria-hidden="shows(document.id) ? undefined : 'true'"
          class="shrink-0"
          :class="shows(document.id) ? '' : 'invisible absolute left-0'"
        >
          <DocumentTypeTags
            v-if="readonly"
            :model-value="[document.id]"
            :options="[tagOf(document)]"
            readonly
            openable
            :aria-label="document.title"
            :notes="document.title.length > LONG_NAME ? { [document.id]: document.title } : undefined"
            @open="emit('open', document.id)"
          />
          <ProofDocumentChip
            v-else
            :tag="tagOf(document)"
            :ticked="isTicked(document.id)"
            :disabled="disabled"
            :testid="testid"
            @tick="(on: boolean) => setTicked(document.id, on)"
            @open="emit('open', document.id)"
          />
        </li>
      </ul>
      <!-- With every document on the line the button is not needed; it stays measurable, out of sight. -->
      <div
        v-if="!readonly"
        ref="addRef"
        class="group/tip shrink-0"
        :class="allFit ? 'invisible absolute right-0' : 'relative'"
        :aria-hidden="allFit ? 'true' : undefined"
      >
        <FilterButton
          v-model:open="menuOpen"
          variant="add"
          align="end"
          :label="buttonLabel"
          :disabled="disabled"
          :data-testid="`${testid}-add`"
        >
          <div class="flex w-max min-w-full flex-col gap-1.5">
            <SearchField
              v-model="query"
              :input-testid="`${testid}-search`"
              :placeholder="t('details.review.tagging.searchPlaceholder')"
              :label="t('details.review.tagging.searchPlaceholder')"
            />
            <ul class="flex max-h-80 flex-col items-start gap-1.5 overflow-y-auto pt-1">
              <li v-for="document in menuItems" :key="document.id" :data-testid="`${testid}-menu-item`">
                <ProofDocumentChip
                  :tag="tagOf(document)"
                  :ticked="isTicked(document.id)"
                  :disabled="disabled"
                  :testid="`${testid}-menu`"
                  @tick="(on: boolean) => setTicked(document.id, on)"
                  @open="emit('open', document.id)"
                />
              </li>
              <li v-if="menuItems.length === 0" class="px-1 py-1.5 text-body-sm text-ink-muted">
                {{ t('filters.optionSearch.noMatch') }}
              </li>
            </ul>
          </div>
        </FilterButton>
        <!-- Kept mounted while the menu is open (only hidden), so it knows its place again the moment the menu closes. -->
        <HoverTip v-if="tickedInMenu.length > 0" :show="menuOpen ? '' : undefined" :data-testid="`${testid}-add-tip`">
          <span v-for="document in tickedInMenu" :key="document.id" class="block">{{ document.title }}</span>
        </HoverTip>
      </div>
    </div>
  </section>
</template>
