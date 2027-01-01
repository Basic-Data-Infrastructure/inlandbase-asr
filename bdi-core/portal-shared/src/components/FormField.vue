<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/**
 * One form field: the label, "(optional)" on the right when the field may stay
 * empty, the control in the default slot, then the error and the hint under it.
 *
 * Required fields carry no mark: most fields are required, so only the few that
 * are not say so. The control's look, including its red error state, is
 * `FIELD_CONTROL` from `@/lib/formField`; set `aria-invalid="true"` on the
 * control whenever `error` is shown.
 */
withDefaults(
  defineProps<{
    label: string
    optional?: boolean
    /** The message under the control; nothing renders while it is empty. */
    error?: string | null
    /** The error's element id, for the control's `aria-describedby`. */
    errorId?: string
    errorTestid?: string
    hint?: string
    /** The hint's tone: `positive` for a value checked with a register, `warning` for one still to be checked. */
    hintTone?: 'muted' | 'positive' | 'warning'
    /** `div` when the slot holds more than one control, so one label does not wrap two inputs. */
    tag?: 'label' | 'div'
  }>(),
  { optional: false, error: null, errorId: undefined, errorTestid: undefined, hint: undefined, hintTone: 'muted', tag: 'label' },
)

const { t } = useI18n()

const HINT_TONE_CLASSES = {
  muted: 'text-ink-muted',
  positive: 'text-status-approved',
  warning: 'text-status-review',
} as const
</script>

<template>
  <component :is="tag" class="flex min-w-0 flex-col gap-1.5 text-label font-medium text-ink">
    <span class="flex items-baseline justify-between gap-2">
      <span>{{ label }}</span>
      <span v-if="optional" class="font-normal text-ink-muted">{{ t('common.form.optional') }}</span>
    </span>
    <slot />
    <span v-if="error" :id="errorId" :data-testid="errorTestid" class="text-hint font-medium text-status-rejected">
      {{ error }}
    </span>
    <span v-if="hint" class="text-hint font-normal" :class="HINT_TONE_CLASSES[hintTone]">
      {{ hint }}
    </span>
  </component>
</template>
