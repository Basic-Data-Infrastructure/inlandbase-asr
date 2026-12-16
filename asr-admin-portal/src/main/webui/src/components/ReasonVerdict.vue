<script setup lang="ts">
import ControlButton from '@/components/ControlButton.vue'

import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { type DocumentTypeTag } from '@/components/DocumentTypeTags.vue'
import ProofDocumentList, { type DocumentOption } from '@/components/ProofDocumentList.vue'
import { useToasts } from '@/composables/useToasts'
import type { Verdict } from '@/lib/reviewSteps'

/**
 * Accept and Reject with the administrator's own reason, in one box: the field on top, the buttons inside it where a
 * note's "add" button sits. Every manual assessment carries a reason the administrator typed herself, never one the
 * portal writes for her, so neither button writes without one; pressing one on an empty field says so in the page's
 * toast and puts the cursor in the field. Once answered, the box stays where it is, tinted green or red, reads only,
 * and keeps the chosen button pressed. With `reopen`, a click on the pressed Accept takes the acceptance back: the box
 * opens again with the reason and documents it had, so the administrator can change them and answer again.
 *
 * Every answered box reads the same way: the reason, then when (date and time) and who, each on its own line, so a
 * long name wraps on its own rather than squeezing the date. Where the request has documents, the administrator ticks
 * the ones her answer rests on in the list above the box, and the answered box lists them.
 */

const props = defineProps<{
  /** The answer that stands, if any. */
  answer?: Verdict
  /** The reason saved with the standing answer, when the service returns it. */
  savedReason?: string
  /** When the standing answer was given, date and time, already formatted. */
  savedAt?: string
  /** The full name of the administrator who gave the standing answer. */
  savedBy?: string
  /**
   * The request's documents she may tick as the evidence of her answer, the ones whose kind counts for the step
   * (`suggested`) ticked to start with; no list when empty.
   */
  documents?: readonly DocumentOption[]
  /**
   * Accepting needs at least one ticked document: a manual approval rests on evidence, not on a reason alone. Accept
   * stays off while none is ticked. Rejecting needs none.
   */
  documentsRequired?: boolean
  /** The kinds a document can have, to show each evidence document's kind as its tag. */
  kindTags?: readonly DocumentTypeTag[]
  /** The documents linked to the standing answer, by id. */
  linkedDocuments?: readonly string[]
  /** Why the last write failed, said in the box itself so it is in view where the button was pressed. */
  error?: string
  /** Nothing can be answered or changed: the request is decided, the step locked or done, or a write is under way. */
  disabled?: boolean
  /** Accept is not possible yet, though Reject is (step 1 while a check still fails). */
  acceptDisabled?: boolean
  /** Only Accept is offered, under its own label: approving a step whose checks are all good. */
  acceptOnly?: boolean
  acceptLabel?: string
  acceptTestid: string
  rejectTestid: string
  /** The prefix for the field's own test ids. */
  fieldTestid: string
  /** Writes the answer with the documents linked to it; resolves true once it landed. */
  submit: (verdict: Verdict, reason: string, documentIds: readonly string[]) => Promise<boolean>
  /**
   * Takes a standing acceptance back, so the step is open again; resolves true once it landed. Without it an answer is
   * final here (an eHerkenning step, the EUID).
   */
  reopen?: () => Promise<boolean>
}>()

const emit = defineEmits<{
  /** A document's tag was clicked: show that document. */
  open: [documentId: string]
}>()

const { t } = useI18n()

const toasts = useToasts()

const text = ref('')
/** The documents chosen in this visit, before the answer is given. */
const chosen = ref<string[]>([])
const field = ref<HTMLTextAreaElement | null>(null)

/** Answered: the box keeps its place and shape, tinted with the answer, and reads only. */
const fixed = computed(() => !!props.answer)
/**
 * What the field shows once fixed: the saved reason the page read back (a step's and the EUID's from the activity, a
 * judgement's from its row), or else what was typed in this visit, where the service returns none (the signature's).
 */
const shown = computed(() => (fixed.value ? (props.savedReason ?? text.value) : text.value))

/** Every box shows focus the same way, answered or not, so a keyboard user always sees where she is. */
const FOCUS = 'focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft'
const BOX_TONE = {
  accepted: `border-status-approved/40 bg-status-approved-soft ${FOCUS}`,
  rejected: `border-status-rejected/40 bg-status-rejected-soft ${FOCUS}`,
} as const
const OPEN_BOX = `border-line-strong bg-white ${FOCUS}`

/** The documents the answer rests on: the ones ticked or chosen in this visit. */
const linking = computed(() => chosen.value)

/**
 * The documents whose kind counts for the step start ticked, until the administrator ticks or unticks one herself. A
 * document tagged later is suggested too, while she has not touched the list.
 */
const touched = ref(false)
watch(
  () => (props.documents ?? []).filter((document) => document.suggested).map((document) => document.id),
  (suggested) => {
    if (!touched.value && !fixed.value) chosen.value = [...suggested]
  },
  { immediate: true },
)
function tick(ids: string[]) {
  touched.value = true
  chosen.value = ids
}

/** The pressed Accept is a button again while the acceptance can be taken back. */
const reopenable = computed(() => fixed.value && props.answer === 'accepted' && !!props.reopen)

async function reopenAnswer() {
  // The box opens with what it said, so the administrator changes it rather than starting over.
  text.value = props.savedReason ?? text.value
  if (props.linkedDocuments?.length) chosen.value = [...props.linkedDocuments]
  touched.value = true
  await props.reopen?.()
}

/** The step needs evidence and none is ticked: Accept waits for one. */
const needsProof = computed(() => !!props.documentsRequired && linking.value.length === 0)

function blocked(which: Verdict): boolean {
  if (fixed.value) return !(which === 'accepted' && reopenable.value)
  if (props.disabled) return true
  return which === 'accepted' && (!!props.acceptDisabled || needsProof.value)
}

async function press(which: Verdict) {
  if (reopenable.value) {
    if (which === 'accepted') await reopenAnswer()
    return
  }
  const reason = text.value.trim()
  if (!reason) {
    toasts.push(t('details.review.reason.required'), 'error')
    field.value?.focus()
    return
  }
  await props.submit(which, reason, linking.value)
}

const titleOf = (id: string) => props.documents?.find((document) => document.id === id)?.title ?? ''
/** The linked documents an answered box lists: the saved ones, else what was chosen in this visit. */
const shownLinked = computed(() =>
  (props.linkedDocuments?.length ? props.linkedDocuments : chosen.value)
    .map((id) => ({ id, title: titleOf(id) }))
    .filter((document) => document.title !== ''),
)
</script>

<template>
  <div class="flex flex-col gap-2">
  <!-- Every document of the request, the ones this answer rests on ticked; a click on a tag shows it. -->
  <ProofDocumentList
    v-if="documents && documents.length > 0"
    :model-value="fixed ? shownLinked.map((document) => document.id) : chosen"
    :documents="documents"
    :kind-tags="kindTags"
    :readonly="fixed"
    :disabled="disabled"
    :testid="`${fieldTestid}-evidence`"
    @update:model-value="tick"
    @open="(id: string) => emit('open', id)"
  />
  <div
    :data-testid="`${fieldTestid}-box`"
    :data-answer="fixed ? answer : undefined"
    class="flex flex-col rounded-control border"
    :class="fixed && answer ? BOX_TONE[answer] : OPEN_BOX"
  >
    <!-- Named by aria-label, not a hidden <label>: the placeholder already says it on screen. -->
    <textarea
      :aria-label="t('details.review.reason.label')"
      ref="field"
      :value="shown"
      :data-testid="`${fieldTestid}-text`"
      rows="2"
      aria-required="true"
      :readonly="fixed"
      :disabled="disabled && !fixed"
      class="resize-none rounded-control bg-transparent px-3 pt-3 text-meta text-ink focus:outline-none disabled:cursor-not-allowed"
      :placeholder="
        fixed
          ? ''
          : t(
              acceptOnly
                ? 'details.review.reason.placeholderStep'
                : documentsRequired
                  ? 'details.review.reason.placeholderDocuments'
                  : 'details.review.reason.placeholder',
            )
      "
      @input="text = ($event.target as HTMLTextAreaElement).value"
    ></textarea>
    <!-- The buttons sit below the text, never beside it: the review column is narrow, and text beside the buttons
         wrapped after a word or two. -->
    <div class="flex items-end gap-2 p-2">
      <!-- When, then who, each on its own line: a long name wraps on its own. -->
      <p
        v-if="fixed && (savedAt || savedBy)"
        :data-testid="`${fieldTestid}-saved`"
        class="flex min-w-0 flex-col pl-1 font-mono text-meta text-ink-muted"
      >
        <span v-if="savedAt" :data-testid="`${fieldTestid}-saved-at`">{{ savedAt }}</span>
        <span v-if="savedBy" :data-testid="`${fieldTestid}-saved-by`" class="wrap-anywhere">{{
          savedBy
        }}</span>
      </p>
      <div class="ml-auto flex shrink-0 items-center gap-2">
        <ControlButton
          v-if="!acceptOnly"
          type="button"
          :data-testid="rejectTestid"
          :aria-pressed="answer === 'rejected'"
          :disabled="blocked('rejected')"
          variant="reject" icon="cross"
          :selected="fixed && answer === 'rejected'"
          @click="press('rejected')"
        >
          {{ t('details.review.action.reject') }}
        </ControlButton>
        <ControlButton
          type="button"
          :data-testid="acceptTestid"
          :aria-pressed="answer === 'accepted'"
          :disabled="blocked('accepted')"
          variant="accept" icon="check"
          :selected="fixed && answer === 'accepted'"
          @click="press('accepted')"
        >
          {{ acceptLabel ?? t('details.review.action.accept') }}
        </ControlButton>
      </div>
    </div>
    <p
      v-if="error"
      :data-testid="`${fieldTestid}-error`"
      role="alert"
      class="px-3 pb-2.5 text-label font-medium text-status-rejected"
    >
      {{ error }}
    </p>
  </div>
  </div>
</template>
