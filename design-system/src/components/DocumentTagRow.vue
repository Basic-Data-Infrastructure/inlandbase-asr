<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import DocumentTypeTags, { type DocumentTypeTag } from './DocumentTypeTags.vue'
import HoverTip from './HoverTip.vue'

/**
 * One uploaded document that a participant says the type of: its name, "What kind of document is this?" with the type
 * tags, and the view and delete buttons. The application wizard lists every upload this way, and so does the answer to
 * a question from the register administrator.
 */
const picked = defineModel<string[]>({ required: true })

withDefaults(
  defineProps<{
    name: string
    options: readonly DocumentTypeTag[]
    /** Next or Send was pressed: a row without a tag says so. */
    attempted?: boolean
    /** The administrator rejected this document: the row is amber. */
    flagged?: boolean
    viewable?: boolean
    /** Why the document gets a type, behind an info mark next to the question; without it, no mark. */
    why?: string
    /** `li` in a list. */
    as?: 'li' | 'div'
  }>(),
  { as: 'div', viewable: true },
)

const emit = defineEmits<{ view: []; remove: [] }>()

const { t } = useI18n()
</script>

<template>
  <component
    :is="as"
    :data-untagged="picked.length === 0"
    class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-control border p-3"
    :class="flagged ? 'border-status-review/40 bg-status-review-soft' : 'border-line bg-canvas'"
  >
    <div class="flex min-w-0 items-center gap-2">
      <span data-testid="evidence-document" class="min-w-0 truncate text-body font-semibold text-ink" :title="name">
        {{ name }}
      </span>
    </div>
    <!-- View the file before sending it, and take it out again: the same two buttons as a chosen file in the
         drop card. In the middle of the row; on a phone next to the name, so the tags get the full width. -->
    <div class="flex shrink-0 items-center gap-2 desktop:row-span-2">
      <button
        v-if="viewable"
        type="button"
        data-testid="evidence-view"
        class="grid size-(--control-h) cursor-pointer place-items-center rounded-control border border-line bg-white text-ink hover:bg-canvas"
        :aria-label="t('applicant.apply.verification.document.tagging.view', { fileName: name })"
        :title="t('applicant.apply.verification.document.tagging.view', { fileName: name })"
        @click="emit('view')"
      >
        <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
        </svg>
      </button>
      <button
        type="button"
        data-testid="evidence-remove"
        class="grid size-(--control-h) cursor-pointer place-items-center rounded-control border border-line bg-white text-ink hover:border-status-rejected/40 hover:bg-status-rejected-soft hover:text-status-rejected"
        :aria-label="t('applicant.apply.verification.document.tagging.remove', { fileName: name })"
        :title="t('applicant.apply.verification.document.tagging.remove', { fileName: name })"
        @click="emit('remove')"
      >
        <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
        </svg>
      </button>
    </div>

    <!-- What the document is: one click per type; what it proves follows from the types. -->
    <div class="col-span-2 mt-2 desktop:col-span-1">
      <p class="mb-1.5 flex items-center gap-1 text-label font-medium text-ink-secondary">
        {{ t('applicant.apply.verification.document.tagging.typeLabel') }}
        <!-- Why the applicant tags at all, on hover or keyboard focus. -->
        <button
          v-if="why"
          type="button"
          data-testid="evidence-type-why"
          class="group/tip relative grid h-5 w-5 cursor-help place-items-center rounded-full text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          :aria-label="why"
        >
          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.75" r="1.1" fill="currentColor" stroke="none" />
          </svg>
          <HoverTip wrap>{{ why }}</HoverTip>
        </button>
      </p>
      <!-- As narrow as the 1974 document viewer's tag block: the tags wrap instead of running the row's width. -->
      <DocumentTypeTags
        class="max-w-lg"
        v-model="picked"
        :options="options"
        :invalid="attempted && picked.length === 0"
        :aria-label="t('applicant.apply.verification.document.tagging.typeLabel')"
        testid="evidence-type"
      />
      <p
        v-if="attempted && picked.length === 0"
        data-testid="evidence-type-missing"
        class="mt-2 text-label text-status-rejected"
      >
        {{ t('applicant.apply.verification.document.tagging.typeMissing') }}
      </p>
    </div>
  </component>
</template>
