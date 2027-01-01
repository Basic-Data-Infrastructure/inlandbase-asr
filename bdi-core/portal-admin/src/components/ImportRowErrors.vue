<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { ImportRowError } from '@/data'
import { rowErrorText } from '@/lib/importRowErrorText'

/**
 * The rows a bulk import rejected, nothing persisted: one line per row error under a count of the rows, the same in
 * the upload panel and in the import pill's log. The errors come from the upload's 400 or from a
 * `bulkImport.rowsRejected` task's outcome; both are shaped alike before they get here.
 */
const props = defineProps<{ errors: readonly ImportRowError[] }>()

const { t, te } = useI18n()

const failedRowCount = computed(() => new Set(props.errors.map((error) => error.row)).size)
</script>

<template>
  <div data-testid="import-errors" class="overflow-hidden rounded-card border border-status-rejected/25 bg-status-rejected-soft">
    <div class="flex items-center gap-2.75 px-4 py-3.25">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" class="shrink-0 stroke-status-rejected" stroke-width="2.2" aria-hidden="true">
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <path d="M12 9v4" stroke-linecap="round" />
        <circle cx="12" cy="17" r="1.25" class="fill-status-rejected" stroke="none" />
      </svg>
      <span data-testid="import-errors-title" class="text-meta font-semibold text-status-rejected">{{
        t('bulk.errorsTitle', { count: failedRowCount }, failedRowCount)
      }}</span>
    </div>
    <div
      v-for="(error, index) in errors"
      :key="`${index}-${error.row}-${error.column}`"
      data-testid="import-error-item"
      class="flex items-baseline gap-3 border-t border-status-rejected/20 px-4 py-3"
    >
      <span class="w-14.5 shrink-0 font-mono text-hint font-semibold text-status-rejected">{{
        t('bulk.row', { row: error.row })
      }}</span>
      <span class="min-w-0 flex-1 text-label text-ink">
        <!-- The backend's constraint messages are bare ("must not be blank"), so two blank columns in one row
             read identically unless the column carrying the violation is named alongside the message. -->
        <span v-if="error.column" data-testid="import-error-column" class="font-semibold text-status-rejected"
          >{{ error.column }}: </span
        >{{ rowErrorText(error, t, te) }}
      </span>
    </div>
    <div class="bg-status-rejected-soft px-4 py-2.75 text-note text-status-rejected">
      {{ t('bulk.errorsFootnote') }}
    </div>
  </div>
</template>
