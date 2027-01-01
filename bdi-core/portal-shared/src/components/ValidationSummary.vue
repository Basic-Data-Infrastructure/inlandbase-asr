<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { focusFieldControl, type FieldProblem } from '../lib/requiredFieldValidation'

/**
 * The loud tier's summary (COMP-789/790): one block naming every field that
 * still needs attention, in the form's own render order. A form shows it only
 * after a Submit press has failed — passing an empty list renders nothing — so
 * an applicant who has not yet tried is never confronted with it.
 *
 * Each entry is navigable, not just readable (COMP-805): activating it moves
 * focus to the control it names, so reaching the field costs one keystroke
 * instead of a hunt back up the form.
 */
defineProps<{ problems: readonly FieldProblem[] }>()

const { t } = useI18n()

function message(problem: FieldProblem): string {
  return t(problem.message.key, problem.message.params ?? {})
}

/** The summary's own root, the anchor from which its form is found. */
const summaryEl = ref<HTMLElement | null>(null)

/**
 * Sends the applicant to the named field. The controls are the consuming form's,
 * never the summary's children, so the search starts at the form this summary is
 * rendered inside: two forms on one page can legitimately name the same field,
 * and a document-wide lookup would send the applicant to the other one's
 * control. The document is the fallback whenever that scope has nothing to
 * offer — no ancestor form, or an ancestor form that does not render the named
 * control — so a summary placed beside the fields it names still reaches them.
 *
 * Addressed by test id, which is how `focusFirstProblem` already reaches a
 * control, so the two agree by construction.
 */
function jumpTo(problem: FieldProblem): void {
  const ownForm = summaryEl.value?.closest('form')
  if (ownForm && focusFieldControl(ownForm, problem.name)) return
  focusFieldControl(document, problem.name)
}
</script>

<template>
  <div
    v-if="problems.length > 0"
    ref="summaryEl"
    data-testid="validation-summary"
    role="alert"
    class="rounded-control border border-status-rejected/30 bg-status-rejected-soft px-[13px] py-[10px] text-[13px] text-status-rejected"
  >
    <p class="font-semibold">{{ t('common.errors.summaryTitle') }}</p>
    <ul class="mt-1 flex list-disc flex-col gap-[2px] pl-4">
      <li v-for="problem in problems" :key="problem.name" :data-testid="`summary-${problem.name}`">
        <button
          type="button"
          :data-testid="`jump-${problem.name}`"
          class="cursor-pointer text-left underline decoration-dotted underline-offset-2"
          @click="jumpTo(problem)"
        >
          {{ t(problem.labelKey) }} — {{ message(problem) }}
        </button>
      </li>
    </ul>
  </div>
</template>
