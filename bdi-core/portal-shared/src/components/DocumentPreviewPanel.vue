<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import ControlButton from './ControlButton.vue'

defineProps<{ fileName: string; title: string; enlarge?: boolean }>()
defineEmits<{ enlarge: [] }>()
const { t } = useI18n()
</script>

<template>
  <div class="flex flex-col gap-3 rounded-row bg-white p-3">
    <div class="flex items-center gap-3">
      <p class="min-w-0 flex-1 truncate text-meta text-ink-muted">{{ fileName }}</p>
      <!-- What can be done with the file itself (expire it), before "Enlarge". -->
      <slot name="actions" />
      <ControlButton v-if="enlarge" icon="enlarge" type="button"
        data-testid="review-document-enlarge"
        :aria-label="t('details.review.documents.previewLabel', { name: title })"
        @click="$emit('enlarge')">
        {{ t('details.review.documents.enlarge') }}
      </ControlButton>
    </div>
    <slot />
  </div>
</template>
