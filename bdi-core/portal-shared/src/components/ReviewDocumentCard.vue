<script setup lang="ts">
import DocumentPreviewPanel from './DocumentPreviewPanel.vue'
import DocumentTile from './DocumentTile.vue'

import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import EvidenceFieldList from './EvidenceFieldList.vue'
import RenamableName from './RenamableName.vue'
import RequestMarkers from './RequestMarkers.vue'
import TonePill from './TonePill.vue'
import type { Evidence } from '../data'
import { openDocumentPreview, type DocumentPreviewHandle } from '../lib/documentAccess'
import { formatDate, formatFileSize } from '../lib/format'
import { reviewDocumentLabel } from '../lib/reviewDocument'
import { toneLabelKey, type ReviewTone } from '../lib/reviewTone'

/**
 * One document in the review's Documents column. It starts open; closed it is one line: a small drawing of what it is (a page for a
 * stored file, a seal for electronic evidence), its name, who supplied it and when, its status, what else can be done
 * with it, and the toggle. Opened, the page shows under that line with Enlarge for the large view, and the
 * administrator's notes on it below. Electronic evidence has no page to fold away: what it holds is short, so its row
 * is always open and has no toggle or Enlarge.
 */
const props = withDefaults(defineProps<{
  /** A localised title when the context names this document differently. */
  title?: string
  evidence: Evidence
  /** Who supplied it and when, already formatted. */
  meta: string
  /** The stored file behind this document, if there is one; electronic evidence has none. */
  documentId?: string
  /** A file not stored yet (the applicant's ID copy before she sends the request): previewed from her own computer. */
  file?: File
  fileName?: string
  /** Only the card's top line: where the document's own content is already on screen (the register's, in step 1). */
  headOnly?: boolean
  /** The source's own logo (e.g. the KvK's), shown instead of the drawing so the source is recognised at a glance. */
  logo?: string
  /** The status the page reads for it instead of the evidence's own, with its own word (e.g. "Verlopen"). */
  status?: { tone: ReviewTone; label: string }
  /**
   * Starts shut, and electronic evidence folds too: where documents are looked up rather than read one by one (a
   * participant's detail). Opened, it shows the page or the evidence and the notes, as in the review.
   */
  startClosed?: boolean
  /** Opened or closed by the page (a review that opens one document at a time); left out, the card keeps its own. */
  expanded?: boolean
  /** A double-click on the name edits it in place: Enter or leaving the field saves, Escape cancels. */
  renamable?: boolean
  /**
   * The status as a mark at the end of the row (after the buttons, or after the tag), as a list row does, instead of a
   * pill after the meta: where the row's own chips and buttons already sit at the end of the line.
   */
  statusMarker?: boolean
  /** Said after the status word in the status mark's tooltip, on the same line (what the document proves). */
  statusNote?: string
}>(), {
  // Vue reads an absent boolean as false; undefined lets the card fall back to `startClosed`.
  expanded: undefined,
})

const emit = defineEmits<{ enlarge: []; 'update:expanded': [open: boolean]; rename: [name: string] }>()

/** The document's status as a small pill in its tone, so the outcome reads at a glance next to the source's logo. */
const { t, te, locale } = useI18n()

/** A document starts open unless `startClosed`. A stored file can be folded away; electronic evidence folds only when it starts closed. */
/** The meta line's parts; the separator ends a part, so a wrapped line never starts with a dot. */
const metaParts = computed(() => props.meta.split(' · '))
/** A part may still break after a colon ("Company: Name"), so a long uploader never runs under the tag. */
const partPieces = (part: string, last: boolean) => (last ? part : `${part} ·`).split(/(?<=:) /)

/** A page to show: a stored file, or one not stored yet. */
const hasPage = computed(() => !!props.documentId || !!props.file)
const foldable = computed(() => (hasPage.value || props.startClosed) && !props.headOnly)
const open = ref(props.expanded ?? !props.startClosed)
watch(() => props.expanded, (next) => {
  if (next !== undefined) open.value = next
})
watch(open, (next) => {
  if (next !== props.expanded) emit('update:expanded', next)
})
const panelId = useId()

/** The review names a mandate a mandate; the shared vocabulary calls every upload "uploaded document". */
const label = computed(() => props.title ?? reviewDocumentLabel(t, te, props.evidence))


/** The evidence statuses in the review's own vocabulary, so a document reads the same word as its step. */
const TONE_OF_STATUS: Partial<Record<NonNullable<Evidence['validationStatus']>, ReviewTone>> = {
  Approved: 'good',
  Pending: 'toReview',
  Rejected: 'rejected',
  Expired: 'rejected',
}
/**
 * An uploaded document waiting for a verdict shows no status: until it is linked to the check it backs, accepting
 * that check does not move it, so "to review" would stay on it after the reviewer is done.
 */
const tone = computed(() => {
  if (props.status) return props.status.tone
  const status = props.evidence.validationStatus
  if (!status || (status === 'Pending' && props.documentId)) return undefined
  return TONE_OF_STATUS[status]
})

/**
 * With `statusMarker`, the status as a mark at the end of the row instead of a pill after the meta: an expired
 * document its own (a calendar), every other status its tone's round mark, the word (and `statusNote`) as its tooltip.
 */
const mark = computed(() => {
  if (!props.statusMarker || !tone.value) return undefined
  const withNote = (word: string) => (props.statusNote ? `${word} · ${props.statusNote}` : word)
  if (props.evidence.validationStatus === 'Expired') {
    return { tone: undefined, expired: withNote(props.status?.label ?? t('markers.documentExpired')) }
  }
  const own = props.evidence.validationStatus === 'Rejected' ? t('markers.documentRejected') : t(toneLabelKey(tone.value))
  return { tone: { tone: tone.value, label: withNote(props.status?.label ?? own) }, expired: undefined }
})

const card = ref<HTMLElement | null>(null)

/* The page, fetched the first time the row is open (at once, as rows start open) and kept until the row goes away. */
const preview = ref<DocumentPreviewHandle | null>(null)
const loadError = ref(false)

watch(open, async (isOpen) => {
  if (!isOpen || !hasPage.value || preview.value) return
  loadError.value = false
  try {
    const handle = props.file ? localPreview(props.file) : await openDocumentPreview(props.documentId!)
    // The card must be in the page to know which areas around it to keep.
    if (!card.value) await nextTick()
    keepFocusFromViewer()
    preview.value = handle
  } catch {
    loadError.value = true
  }
}, { immediate: true })

onBeforeUnmount(() => preview.value?.revoke())

function localPreview(file: File): DocumentPreviewHandle {
  const url = URL.createObjectURL(file)
  return {
    url,
    isPdf: file.type === 'application/pdf',
    isImage: file.type.startsWith('image/'),
    sizeBytes: file.size,
    revoke: () => URL.revokeObjectURL(url),
  }
}

const frame = ref<HTMLIFrameElement | null>(null)


/** The browser's PDF viewer has a moment to settle as it loads; past it, a scroll or a focus on the frame is the user's. */
const VIEWER_SETTLE_MS = 3000

/** Keys that scroll the page; typing in a field does not count as the administrator moving it. */
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '])

/**
 * The browser's PDF viewer, as it loads, takes focus and scrolls its own page thumbnails into view, and both scroll
 * the page around the frame: a German request (all documents on file) opened halfway down, and a document uploaded
 * while the administrator worked in the review column threw her down the page. For the viewer's first moments, every
 * area around the card stays where it stood unless the administrator moves it herself, and focus goes back.
 */
function keepFocusFromViewer() {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
  // The card's own scroll areas, at the top too: a page just opened stands at 0, and that is what to keep.
  const kept = new Map<Element, number>()
  for (let element = card.value?.parentElement; element; element = element.parentElement) {
    kept.set(element, element.scrollTop)
  }
  const windowY = window.scrollY

  let userMoved = false
  const onUser = (event: Event) => {
    if (event instanceof KeyboardEvent) {
      const inField = event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable]')
      if (!SCROLL_KEYS.has(event.key) || inField) return
    }
    userMoved = true
  }
  const onScroll = (event: Event) => {
    if (userMoved) return
    const top = kept.get(event.target as Element)
    if (top !== undefined && (event.target as Element).scrollTop !== top) (event.target as Element).scrollTop = top
    else if (event.target === document && window.scrollY !== windowY) window.scrollTo({ top: windowY })
  }
  const onFocusTaken = () =>
    setTimeout(() => {
      if (!frame.value || document.activeElement !== frame.value) return
      if (before && before !== document.body) before.focus({ preventScroll: true })
      else frame.value.blur()
    })

  const userEvents = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
  for (const name of userEvents) window.addEventListener(name, onUser, { capture: true, passive: true })
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  // Focus moving into the frame blurs this window; a window that never had focus gets no blur, so the load counts too.
  window.addEventListener('blur', onFocusTaken, { once: true })
  void nextTick(() => frame.value?.addEventListener('load', onFocusTaken, { once: true }))

  const stop = () => {
    for (const name of userEvents) window.removeEventListener(name, onUser, { capture: true })
    document.removeEventListener('scroll', onScroll, { capture: true })
    window.removeEventListener('blur', onFocusTaken)
    frame.value?.removeEventListener('load', onFocusTaken)
  }
  const timer = setTimeout(stop, VIEWER_SETTLE_MS)
  stopKeeping = () => {
    clearTimeout(timer)
    stop()
  }
}
let stopKeeping: (() => void) | undefined
onBeforeUnmount(() => stopKeeping?.())

const fileLine = computed(() => {
  const name = props.fileName || label.value
  return preview.value ? `${name} · ${formatFileSize(preview.value.sizeBytes, locale.value)}` : name
})
</script>

<template>
  <article
    ref="card"
    data-testid="review-document"
    :data-evidence-type="evidence.type"
    :data-evidence-id="evidence.id"
    class="@container/doc flex flex-col"
    :class="[evidence.supersededAt ? 'opacity-70' : '', headOnly ? '' : 'rounded-card bg-canvas']"
  >
    <div class="flex flex-wrap items-center gap-3" :class="headOnly ? '' : 'p-3'">
      <!-- The drawing and the name open the row too; the toggle at the end is the one control a keyboard reaches. -->
      <div
        class="flex min-w-48 flex-1 items-center gap-3 @max-[33rem]/doc:min-w-32"
        :class="foldable ? 'cursor-pointer' : ''"
        @click="foldable && (open = !open)"
      >
        <!-- A drawing, not a render of the file: it says what kind of document this is at a glance. -->
        <DocumentTile
          testid="review-document-icon"
          :logo="logo"
          :kind="hasPage ? 'file' : 'electronic'"
        />

        <div class="flex min-w-0 flex-1 flex-col">
          <RenamableName
            :label="label"
            :renamable="renamable"
            text-class="text-body font-semibold text-ink"
            testid="review-document"
            @rename="(name: string) => emit('rename', name)"
          />
          <!-- When the line must wrap, it wraps between the parts, so the name and the date each stay whole if they fit a line. -->
          <!-- The status follows the meta on its line, so it reads as part of what is said about the document. -->
          <p v-if="meta" data-testid="review-document-meta" class="text-meta text-ink-muted">
            <template v-for="(part, i) in metaParts" :key="i"
              ><template v-for="(piece, j) in partPieces(part, i === metaParts.length - 1)" :key="j"
                ><span class="inline-block max-w-full">{{ piece }}</span>{{ ' ' }}</template
              ></template
            ><span v-if="tone && !statusMarker" data-testid="review-document-status" class="ml-1 inline-flex align-middle"
              ><TonePill :tone="tone" :label="status?.label"
            /></span>
          </p>
          <!-- The predecessor a Replace superseded is kept, so the admin still sees what was overwritten and when. -->
          <p v-if="evidence.supersededAt" data-testid="evidence-superseded" class="text-meta text-ink-muted">
            {{ t('details.evidenceReplaced', { date: formatDate(evidence.supersededAt, locale) }) }}
          </p>
          <!-- Without a meta line the status takes a line of its own. -->
          <p v-if="tone && !statusMarker && !meta" data-testid="review-document-status" class="mt-1 flex">
            <TonePill :tone="tone" :label="status?.label" />
          </p>
        </div>
      </div>

      <!-- What the document is, as its kind's tag: at the end of the row, next to the toggle, open or shut, so it never
           moves when the card opens. -->
      <div v-if="$slots.badge" data-testid="review-document-badge" class="flex shrink-0 items-center gap-1.5">
        <slot name="badge" />
      </div>

      <!-- A card that folds keeps its status mark right after the tag, on the name's line, however narrow it is. -->
      <RequestMarkers v-if="mark && (foldable || !$slots.actions)" chip :overdue="false" :tone="mark.tone" :expired="mark.expired" />

      <!-- What else can be done with this document (fetch again, expire), on the row's own line. In a narrow card it
           drops under the name, so the toggle keeps its place at the end of the first line. The status mark comes before
           the buttons, centred with them, so the buttons end the line and line up with the cards' buttons below. -->
      <div
        v-if="$slots.actions"
        class="flex shrink-0 flex-wrap items-center justify-end gap-2 empty:hidden @max-md/doc:order-last @max-md/doc:basis-full @max-md/doc:justify-start @max-md/doc:pl-13"
      >
        <RequestMarkers v-if="mark && !foldable" chip :overdue="false" :tone="mark.tone" :expired="mark.expired" />
        <slot name="actions" />
      </div>

      <button
        v-if="foldable"
        type="button"
        data-testid="review-document-toggle"
        :aria-expanded="open"
        :aria-controls="panelId"
        :aria-label="t(open ? 'details.review.documents.hide' : 'details.review.documents.show', { name: label })"
        class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink-secondary hover:bg-line-soft"
        @click="open = !open"
      >
        <svg
          class="h-4 w-4 transition-transform"
          :class="open ? 'rotate-180' : ''"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    </div>

    <!-- The panel folds open and shut (a height animation, none for who asks for reduced motion). It stays in the page
         while shut, out of reach (`inert`), so the page it already loaded is there at once when it opens again. -->
    <div v-if="!headOnly" class="fold" :data-open="open">
    <div
      :id="foldable ? panelId : undefined"
      data-testid="review-document-panel"
      :data-open="open"
      :inert="!open"
      class="min-h-0 overflow-hidden"
    >
    <div class="flex flex-col gap-3 px-3 pb-3">
      <!-- What the document is, above its page: the first thing to answer about it. -->
      <slot name="tags" />
      <DocumentPreviewPanel
        :file-name="hasPage ? fileLine : t('details.review.documents.noPage')"
        :title="label"
        :enlarge="hasPage"
        @enlarge="emit('enlarge')"
      >
        <template v-if="$slots['file-actions']" #actions><slot name="file-actions" /></template>
        <template v-if="hasPage">
          <p v-if="loadError" data-testid="review-document-error" class="text-meta text-danger">
            {{ t('documentPreview.loadError') }}
          </p>
          <iframe
            v-else-if="preview?.isPdf"
            :src="`${preview.url}#view=Fit`"
            ref="frame"
            data-testid="review-document-frame"
            :title="t('details.review.documents.previewLabel', { name: label })"
            class="aspect-a4 w-full rounded-mark"
          ></iframe>
          <!-- A screenshot (of a video call, say) shows as itself, as wide as a page. -->
          <img
            v-else-if="preview?.isImage"
            :src="preview.url"
            data-testid="review-document-image"
            :alt="t('details.review.documents.previewLabel', { name: label })"
            class="w-full rounded-mark border border-line-soft"
          />
          <p v-else-if="preview" class="text-meta text-ink-muted">{{ t('documentPreview.notPreviewable') }}</p>
        </template>
        <EvidenceFieldList v-else :evidence="evidence" />
      </DocumentPreviewPanel>

      <slot name="notes" />
    </div>
    </div>
    </div>
  </article>
</template>

<style scoped>
/* Animating to the panel's own height: the grid row goes from 0fr to 1fr, which a transition can follow. */
.fold {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 200ms ease-out;
}
.fold[data-open='true'] {
  grid-template-rows: 1fr;
}
@media (prefers-reduced-motion: reduce) {
  .fold {
    transition: none;
  }
}
</style>
