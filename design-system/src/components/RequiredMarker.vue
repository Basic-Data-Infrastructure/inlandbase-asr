<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { requiredMarkerId } from './requiredMarker'

/**
 * The subtle tier of the two-tier validation model (COMP-789/790): a quiet
 * always-on badge on a required-but-empty field, so the gaps are visible while
 * filling a form — and across wizard steps — without anything shouting.
 *
 * Legible enough that pressing Submit with nothing to send reads as restraint
 * rather than as a broken button; the loud tier is a separate treatment that
 * only a failed press turns on.
 */
const props = defineProps<{
  /**
   * The field's payload property name; the badge's test id and its element id
   * are both `required-<field>`, the latter being what the control it describes
   * points `aria-describedby` at (COMP-826).
   */
  field: string
}>()

const markerId = computed(() => requiredMarkerId(props.field))

const { t } = useI18n()
</script>

<template>
  <span :id="markerId" :data-testid="markerId" class="text-status-rejected">
    <span aria-hidden="true">*</span>
    <span class="sr-only">{{ t('common.form.required') }}</span>
  </span>
</template>
