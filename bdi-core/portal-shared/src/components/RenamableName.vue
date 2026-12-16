<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * A document's name as a heading the administrator can rename in place: a double-click on it (or Enter or Space from
 * the keyboard) turns it into a field, with the name selected up to its extension, so typing replaces the name and
 * keeps ".pdf". Enter or leaving the field saves, Esc cancels; from the keyboard, focus goes back to the name. Not
 * renamable, it is the plain heading. The review's document card and the document preview share it.
 */
const props = withDefaults(
  defineProps<{
    label: string
    renamable?: boolean
    /** The heading level around the name. */
    as?: 'h2' | 'h3'
    /** The heading's text style, which the field takes over while editing. */
    textClass: string
    /** Test ids: `<testid>-name`, `<testid>-rename` (the name as a button) and `<testid>-name-input`. */
    testid: string
  }>(),
  { renamable: false, as: 'h3' },
)

const emit = defineEmits<{ rename: [name: string] }>()

const { t } = useI18n()

const draft = ref<string | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const nameButton = ref<HTMLButtonElement | null>(null)

async function startRename() {
  if (!props.renamable) return
  draft.value = props.label
  await nextTick()
  nameInput.value?.focus()
  // Select the name without its extension, so typing replaces the name and keeps ".pdf".
  const dot = props.label.lastIndexOf('.')
  nameInput.value?.setSelectionRange(0, dot > 0 ? dot : props.label.length)
}

function saveRename() {
  if (draft.value === null) return
  const name = draft.value.trim()
  draft.value = null
  if (name && name !== props.label) emit('rename', name)
}

/** Enter or Esc ends the edit from the keyboard: focus goes back to the name, not to the page. */
async function endRenameByKey(save: boolean) {
  if (save) saveRename()
  else draft.value = null
  await nextTick()
  nameButton.value?.focus()
}
</script>

<template>
  <input
    v-if="draft !== null"
    ref="nameInput"
    v-model="draft"
    :data-testid="`${testid}-name-input`"
    :aria-label="t('details.review.documents.rename')"
    class="-my-px -ml-1.5 rounded-control border border-line-strong bg-white px-1.5"
    :class="textClass"
    @click.stop
    @keydown.enter.prevent="endRenameByKey(true)"
    @keydown.esc.prevent.stop="endRenameByKey(false)"
    @blur="saveRename"
  />
  <!-- Renamable, the name is a button so a keyboard reaches it too: Enter or Space edits it (a keyboard press is a
       click of detail 0), while a single mouse click does nothing. -->
  <component :is="as" v-else :data-testid="`${testid}-name`" :class="[textClass, renamable ? 'self-start' : '']">
    <button
      v-if="renamable"
      ref="nameButton"
      type="button"
      :data-testid="`${testid}-rename`"
      class="-mx-1 cursor-text rounded-control px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      @click.stop="$event.detail === 0 && startRename()"
      @dblclick="startRename"
    >
      {{ label }}<span class="sr-only">, {{ t('details.review.documents.renameAction') }}</span>
    </button>
    <template v-else>{{ label }}</template>
  </component>
</template>
