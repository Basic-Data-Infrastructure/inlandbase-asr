<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import { formatDate } from '../lib/format'
import MessageBox from './MessageBox.vue'

/**
 * A message from the register administrator, as the applicant or participant reads it: the blue message box, headed
 * "Message from the register administrator" and the day it was sent, with the text under it. The same box wherever
 * they read one: on a request that was sent back, and for a question in a reassessment.
 * What belongs to the message (a list of things to fix) goes in the default slot, under the text; what the reader does
 * about it goes in `action`.
 */
defineProps<{
  message?: string | null
  /** When it was sent (ISO). */
  sentAt?: string | null
  /** The text's own test id. */
  messageTestid?: string
}>()

const { t, locale } = useI18n()
</script>

<template>
  <MessageBox
    tone="sent"
    :label="t('applicant.requestDetails.feedback.title')"
    :meta="sentAt ? formatDate(sentAt, locale) : undefined"
  >
    <div class="flex flex-col gap-2 px-4 pt-2 pb-3 text-body-sm">
      <p v-if="message" :data-testid="messageTestid" class="whitespace-pre-line">{{ message }}</p>
      <slot />
    </div>
    <template v-if="$slots.action" #action><slot name="action" /></template>
  </MessageBox>
</template>
