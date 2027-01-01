<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import NotesTab from './NotesTab.vue'

/**
 * The administrators' notes as a card of their own, with its heading: "Notities, intern, alleen beheerders". Read with
 * the review on the request page, and written while reassessing a participant.
 */
defineProps<{
  requestId: string
  /** Bumped when a note is saved elsewhere on the page: the list reloads. */
  version?: number
  /** The name a document note's tag shows; see NotesTab. */
  documentLabel?: (documentId: string) => string | undefined
}>()

const emit = defineEmits<{ success: [] }>()

const { t } = useI18n()
</script>

<template>
  <section data-testid="notes-card" class="overflow-hidden rounded-card border border-line bg-white">
    <h3 class="flex items-baseline gap-2 px-5 pt-5 text-panel-title font-bold text-ink">
      <span>{{ t('details.review.notes.title') }}</span>
      <small class="text-note font-normal text-ink-muted">{{ t('details.review.notes.subtitle') }}</small>
    </h3>
    <NotesTab :version="version" :request-id="requestId" :document-label="documentLabel" @success="emit('success')" />
  </section>
</template>
