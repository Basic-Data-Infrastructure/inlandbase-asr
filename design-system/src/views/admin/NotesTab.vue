<script setup lang="ts">
import ControlButton from '@/components/ControlButton.vue'

import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import RequiredMarker from '@/components/RequiredMarker.vue'
import { requiredMarkerId } from '@/components/requiredMarker'
import { onboardingDataSource, type OnboardingNote } from '@/data'
import { readNoteTag, tagNote } from '@/lib/documentNotes'
import { errorMessage } from '@/lib/errorTranslations'
import { actorLabel } from '@/lib/actorLabel'
import { formatDate } from '@/lib/format'

/**
 * The request-detail screen's Notes tab (COMP-423): free-text admin notes,
 * distinct from the decision's own note (lastDecisionNote) — a note never
 * changes the request's status, and every admin sees every note, not only
 * its author. Loads on mount and re-lists locally after a successful add, so
 * a new note appears without a full page reload.
 */
const props = defineProps<{
  requestId: string
  /**
   * Set: the notes on this one document, by its evidence id, and a new note is tagged with it. Unset: every note on
   * the request, a document note showing its document's name as a tag.
   */
  documentId?: string
  /** The name a document note's tag shows in the request's list; a document it does not know shows no tag. */
  documentLabel?: (documentId: string) => string | undefined
  /** Inside a document's own row: no heading and a two-line field, so the row stays compact. */
  dense?: boolean
  /** Bumped when a note is saved elsewhere on the page: the list reloads, a draft being typed here stays. */
  version?: number
}>()

/** The note textarea's field name: its test id, its element id and its marker's id all derive from it. */
const NOTE_FIELD = 'note-text'

const emit = defineEmits<{
  success: []
}>()

const requests = useOnboardingRequestsStore()
const { t, te, locale } = useI18n()

const notes = ref<OnboardingNote[]>([])
const loaded = ref(false)
const text = ref('')
/** Why the last add failed, as the caught error; the template translates it, so it follows a language switch. */
const error = ref<unknown>(null)
/** Why the last read of the notes failed; kept apart from an add's failure, so a later good read clears only this. */
const loadError = ref<unknown>(null)
const submitting = ref(false)

/**
 * Reads the notes. A refused read is said in the notes' own error line, in the reader's language, rather than letting
 * the failure escape the component, and the list then claims nothing: no "no notes yet", and no list from an earlier
 * read shown as if it were current. The next reload tries again.
 */
async function load() {
  try {
    const all = await onboardingDataSource.listNotes(props.requestId)
    notes.value = props.documentId
      ? all.filter((note) => readNoteTag(note.text ?? '').documentId === props.documentId)
      : all
    loaded.value = true
    loadError.value = null
  } catch (caught) {
    loadError.value = caught
    notes.value = []
    loaded.value = false
  }
}

onMounted(load)
watch(() => props.version, load)

/** "Author · date": the author by name, as a former user or as currently unavailable; never the bare sub or a time of day. */
/** The name of the document a note is about, for its tag in the request's list. */
function tagOf(note: OnboardingNote): string | undefined {
  const { documentId } = readNoteTag(note.text ?? '')
  return documentId ? props.documentLabel?.(documentId) : undefined
}

function noteMeta(note: OnboardingNote): string {
  const date = note.createdAt ? formatDate(note.createdAt, locale.value) : ''
  const author = actorLabel(t, { id: note.authorSub, name: note.authorName, resolution: note.authorResolution })
  return [author, date].filter(Boolean).join(' · ')
}

/**
 * "There is nothing to send", in one place (COMP-826): the marker's visibility,
 * the control's aria-describedby and the submit no-op all read this, so none of
 * them can drift into disagreeing about what counts as empty.
 */
const isBlank = computed(() => text.value.trim() === '')

/** The marker takes the error's place, so it shows only while there is no error: a refused add or a refused read. */
const showsMarker = computed(() => !props.documentId && !error.value && !loadError.value && isBlank.value)

/** The marker's id while the marker is rendered; nothing once it is gone. */
const markerDescribedBy = computed(() =>
  showsMarker.value ? requiredMarkerId(NOTE_FIELD) : undefined,
)

/**
 * An empty textarea leaves the button reachable and makes the press a silent
 * no-op — no request, no message — rather than disabling the control
 * (COMP-793). The quiet RequiredMarker is what tells the reader why nothing
 * happened.
 */
async function submit() {
  if (submitting.value || isBlank.value) return
  const trimmed = text.value.trim()
  submitting.value = true
  error.value = null
  try {
    const note = await requests.addNote(props.requestId, props.documentId ? tagNote(props.documentId, trimmed) : trimmed)
    notes.value = [note, ...notes.value]
    text.value = ''
    emit('success')
  } catch (caught) {
    error.value = caught
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <!-- On a document (its row and its large view) the notes so far come first, then the field. A document note is
       optional, so it shows no "required" marker. -->
  <div :class="documentId ? 'flex flex-col gap-3' : 'flex flex-col gap-4 p-5'">
    <form class="flex flex-col gap-2" :class="documentId ? 'order-last' : ''" @submit.prevent="submit">
      <!-- The label is a real one, only visually hidden: the placeholder already
           carries the same sentence on screen, so naming the control for
           assistive technology must not repeat it visibly (COMP-826). -->
      <label :for="NOTE_FIELD" class="sr-only">{{ t('details.notes.label') }}</label>
      <!-- The test id stays a plain literal while the id/label/marker share the
           NOTE_FIELD constant: the e2e test-id guard (COMP-825) reads a test-id
           bound to a bare identifier as "this file computes its own ids" and then
           admits every testid-shaped literal in the file, class names included. -->
      <!-- The button sits inside the field, bottom right, so a note reads as one small box. -->
      <div
        class="flex flex-col rounded-control border border-line-strong bg-white focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft"
      >
        <textarea
          :id="NOTE_FIELD"
          v-model="text"
          data-testid="note-text"
          :rows="dense ? 2 : 3"
          :aria-required="!documentId"
          :aria-describedby="markerDescribedBy"
          class="resize-none rounded-control bg-transparent px-3 pt-3 text-meta focus:outline-none"
          :placeholder="t('details.notes.placeholder')"
        ></textarea>
        <!-- "Required" is shown as a * behind the card's title; the marker stays for screen readers only, so the field
             still names it through aria-describedby. -->
        <div class="flex items-center justify-between gap-2 p-2">
          <span><RequiredMarker v-if="showsMarker" :field="NOTE_FIELD" class="sr-only" /></span>
          <ControlButton variant="primary" class="whitespace-nowrap"
            type="submit"
            data-testid="note-submit"
            :disabled="submitting"
          >
            {{ t('details.notes.add') }}
          </ControlButton>
        </div>
      </div>
      <p v-if="error || loadError" data-testid="note-error" class="text-note text-status-rejected" role="alert">
        {{ errorMessage(t, te, error ?? loadError) }}
      </p>
    </form>

    <p
      v-if="loaded && notes.length === 0 && !documentId"
      data-testid="notes-empty"
      class="text-[13px] text-ink-secondary"
    >
      {{ t('details.notes.empty') }}
    </p>

    <div
      v-for="note in notes"
      :key="note.id"
      data-testid="note-row"
      class="flex flex-col gap-1 rounded-control border border-line p-3"
    >
      <p class="text-meta whitespace-pre-wrap text-ink">
        <span
          v-if="!documentId && tagOf(note)"
          data-testid="note-document-tag"
          class="mr-1.5 rounded-mark bg-line-soft px-1.5 py-px text-hint font-medium text-ink-secondary"
          >{{ tagOf(note) }}</span
        >{{ readNoteTag(note.text ?? '').body }}
      </p>
      <p data-testid="note-meta" class="font-mono text-[11px] text-ink-faint">
        {{ noteMeta(note) }}
      </p>
    </div>
  </div>
</template>
