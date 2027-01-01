<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import type { Evidence } from '../data'
import EvidenceFieldList from './EvidenceFieldList.vue'
import { evidenceProvenanceLine, evidenceTypeLabel } from '../lib/evidenceVocabulary'
import { formatDateTime } from '../lib/format'

/**
 * Inspection modal for structured electronic evidence records (e.g. RegisterExtract,
 * KvkCheck, eHerkenning, etc.) without an uploaded binary document (TDR-MARKETPLACE-0074).
 * Renders key/value pairs dynamically from `evidence.details`, headed by the
 * evidence's own reason when it carries one.
 */
const props = defineProps<{
  /** The electronic evidence row being inspected. */
  evidence: Evidence
  /** Replaces the evidence type as the title. The badge and the source are then left out: they are the reviewer's words. */
  heading?: string
}>()

const emit = defineEmits<{ close: [] }>()

const { t, te, locale } = useI18n()

const title = computed(() => props.heading ?? evidenceTypeLabel(t, te, props.evidence.type, 'register'))

const meta = computed(() => {
  if (!props.heading) return evidenceProvenanceLine(t, props.evidence, locale.value)
  return props.evidence.createdAt ? formatDateTime(props.evidence.createdAt, locale.value) : ''
})

function close() {
  emit('close')
}

function onVisibleChange(value: boolean) {
  if (!value) close()
}

let opener: HTMLElement | null = null

onMounted(() => {
  opener = document.activeElement as HTMLElement | null
})

onBeforeUnmount(() => {
  opener?.focus()
})
</script>

<template>
  <Dialog
    :visible="true"
    modal
    dismissable-mask
    :draggable="false"
    :show-header="false"
    data-testid="evidence-details-modal"
    :aria-label="title"
    class="relative flex max-h-(--modal-details-max-h) w-full max-w-modal flex-col rounded-modal bg-white shadow-2xl"
    :pt="{
      mask: { 'data-testid': 'evidence-details-backdrop' },
      content: { class: 'flex h-full min-h-0 flex-1 flex-col p-0' },
    }"
    @update:visible="onVisibleChange"
  >
    <div class="flex items-center gap-3 border-b border-line px-[26px] py-[18px]">
      <span
        v-if="!heading"
        data-testid="evidence-details-type-badge"
        class="flex h-[30px] shrink-0 items-center justify-center rounded-icon bg-accent-soft px-[8px] font-mono text-[10.5px] font-bold uppercase text-accent"
      >
        {{ t('evidenceDetails.badge') }}
      </span>
      <div class="min-w-0 flex-1">
        <h2 class="truncate text-modal-title font-bold tracking-[-0.01em] text-ink">
          {{ title }}
        </h2>
        <p
          data-testid="evidence-details-meta"
          class="truncate text-note text-ink-secondary"
        >
          {{ meta }}
        </p>
      </div>
    </div>

    <div class="flex-1 overflow-y-auto p-6">
      <EvidenceFieldList :evidence="evidence" />
    </div>

    <div
      class="flex shrink-0 items-center justify-start gap-3 rounded-b-modal border-t border-line px-[26px] py-[16px]"
    >
      <button
        type="button"
        autofocus
        data-testid="evidence-details-close"
        class="h-[36px] rounded-control bg-accent px-[16px] text-[13px] font-semibold text-white"
        @click="close"
      >
        {{ t('evidenceDetails.close') }}
      </button>
    </div>
  </Dialog>
</template>
