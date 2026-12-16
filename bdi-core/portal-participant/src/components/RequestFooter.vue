<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import ControlButton from '@/components/ControlButton.vue'
import HoverTip from '@/components/HoverTip.vue'
import LucideIcon from '@/components/icons/LucideIcon.vue'

/** A way out of the request, asked as a question: not signing, or cancelling. */
export interface RequestFooterAction {
  question: string
  label: string
  testid: string
}

/**
 * The foot of a request, the same on its status page and on every wizard step: one row with the viewer's way out, if
 * any, and a mail button to the register team beside it.
 */
defineProps<{
  contactHref: string
  action?: RequestFooterAction | null
}>()
const emit = defineEmits<{ action: [] }>()
const { t } = useI18n()
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
    <p v-if="action" class="text-body text-ink-secondary">{{ action.question }}</p>
    <div class="ml-auto flex items-center gap-2">
      <ControlButton
        as="a"
        :href="contactHref"
        size="md"
        class="group/tip relative w-10 px-0"
        :aria-label="t('applicant.requestDetails.contactAction')"
        data-testid="footer-contact"
      >
        <LucideIcon name="mail" :size="16" />
        <HoverTip>{{ t('applicant.requestDetails.contactAction') }}</HoverTip>
      </ControlButton>
      <ControlButton v-if="action" variant="reject" size="md" :data-testid="action.testid" @click="emit('action')">
        {{ action.label }}
      </ControlButton>
    </div>
  </div>
</template>
