<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import HoverTip from './HoverTip.vue'

/**
 * A value or a check that changed since the assessment it is compared with, in orange: the new value itself (the
 * default slot), or "Changed" beside a check; in red when the check it belongs to now fails (a company struck off), in
 * green when it holds again. What it was, where that came from and when show on hover or focus, wrapping when long. The old
 * value stays as it was; this only shows it. An earlier override of the check joins that text; a value that carries
 * only an override keeps its own colour.
 */
export interface ChangedNoteProps {
  /** The value or outcome before, already worded; left out when only an override shows. */
  readonly previous?: string
  /** Where the value before came from (KvK, GLEIF). */
  readonly source?: string
  /** When the value before was fetched, already worded. */
  readonly date?: string
  /** Bad news (its check fails now), good news (it holds again), or, left out, something to look at. */
  readonly tone?: 'rejected' | 'improved'
  /** Who overrode the check earlier, and why, already worded. */
  readonly override?: string
}

const props = defineProps<ChangedNoteProps>()

const { t } = useI18n()

const line = computed(() =>
  [
    ...(props.previous
      ? [t('assessment.was', { value: props.previous }), t('assessment.source', { source: props.source, date: props.date })]
      : []),
    ...(props.override ? [props.override] : []),
  ].join(' · '),
)

const colour = computed(() => {
  if (!props.previous) return ''
  if (props.tone === 'rejected') return 'text-status-rejected'
  return props.tone === 'improved' ? 'text-status-approved' : 'text-status-review'
})
</script>

<template>
  <span
    data-testid="changed-note"
    tabindex="0"
    class="group/tip relative cursor-help underline decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    :class="colour"
    ><slot>{{ t('assessment.changed') }}</slot
    ><span class="sr-only"> — {{ line }}</span
    ><HoverTip aria-hidden="true"
      ><span class="block w-max max-w-96 text-left wrap-anywhere whitespace-normal"
        >{{ line }}</span
      ></HoverTip
    ></span
  >
</template>
