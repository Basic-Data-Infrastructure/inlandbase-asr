<script setup lang="ts" generic="Opens">
import { onBeforeUnmount, ref, useSlots } from 'vue'

import ChangedNote, { type ChangedNoteProps } from './ChangedNote.vue'
import HoverTip from './HoverTip.vue'
import StatusChip from './StatusChip.vue'
import ToneMark from './ToneMark.vue'
import TonePill from './TonePill.vue'
import type { ReviewTone } from '../lib/reviewTone'

/**
 * One white card for a block of data in the review: label on the left, value on the right, lined up with every other
 * card's, so what the register returned and what the applicant entered compare line by line. A source can head it
 * (the register's extract with its logo, or eHerkenning), joined to the card below it.
 *
 * A row whose value changed since the assessment it is compared with shows it in orange, with what it was on hover.
 *
 * Rows come in as data; a row the administrator must notice carries a flag (a small flag behind its label, the reason
 * on hover), and a row that names a document opens it. A row with a status shows it as a pill at the card's right
 * edge, so every row's pill lines up. Rows of their own shape go in the default slot as `dt`/`dd`.
 *
 * Below the rows, in the same card, the `after` slot takes what is not a row: the fields a reader may change, and
 * the card's own actions.
 */
export interface DataCardRow<T = unknown> {
  readonly label: string
  readonly value: string
  /** Set on a row the administrator must notice; the text explains why, on hover. */
  readonly flag?: string
  /** What the value opens when clicked, e.g. the signed terms. */
  readonly opens?: T
  /** Where the value stands (verified, rejected), as a pill at the right edge. */
  readonly status?: {
    readonly tone: ReviewTone
    readonly label?: string
    /** One line on hover or focus of the pill: where the value came from, or what is wrong with it. */
    readonly tip?: string
  }
  /** An id or code, in the mono face. */
  readonly mono?: boolean
  /** The whole value when `value` shows it shortened; on hover and for screen readers. */
  readonly fullValue?: string
  /** The value in bold: what the administrator must not miss (a company struck off the register). */
  readonly strong?: boolean
  /** On hover of the value: what it was at the assessment it is compared with, and who overrode it earlier and why. */
  readonly change?: ChangedNoteProps
  /** A small pill behind the label ("New"). */
  readonly tag?: string
}

const props = defineProps<{
  rows?: readonly DataCardRow<Opens>[]
  /** A small heading inside the card, above its rows ("Ingevuld door de aanvrager"). */
  heading?: string
  /** A narrower label column, for a card in a narrow column (a participant's details, a person). */
  compact?: boolean
  /**
   * For cards side by side in one grid: the card takes two of the grid's rows, head and body, so every card's head
   * is as tall as the tallest and the lines under them line up.
   */
  alignHeads?: boolean
  /** Test ids: the card's rows, its head, a flag, a row that opens something. */
  testid?: string
  headTestid?: string
  flagTestid?: string
  openTestid?: string
}>()

const emit = defineEmits<{
  /** A row's value was clicked: open what it names. */
  open: [what: Opens]
}>()

const slots = useSlots()
const hasBody = () => (props.rows?.length ?? 0) > 0 || !!props.heading || !!slots.default
const hasAfter = () => !!slots.after

/** On a phone, or in a narrow card, a status is its mark only; a tap shows its word. The row whose word is showing, or null. */
const tipOpen = ref<string | null>(null)

/**
 * A value cut off at the card's edge (on a phone, a long one beside its status mark) gets `data-cut`, and only then its
 * fade: a value that fits stays whole, even when it ends close to the mark.
 */
const cutObserver =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((entries) => {
        for (const { target } of entries) target.toggleAttribute('data-cut', target.scrollWidth > target.clientWidth)
      })
function watchCut(el: unknown) {
  if (el instanceof HTMLElement) cutObserver?.observe(el)
}
onBeforeUnmount(() => cutObserver?.disconnect())
</script>

<template>
  <!-- One card language: the same line round it as every other card on a page (SectionCard, DetailsCard). -->
  <div class="mt-2.5 rounded-card border border-line bg-white" :class="alignHeads ? 'row-span-2 grid grid-rows-subgrid gap-y-0' : '@container/data-card flex flex-col'">
    <!-- The source: its logo, name, when and outcome, joined to the data below it. -->
    <div
      v-if="$slots.head"
      :data-testid="headTestid"
      class="border-b border-line-soft bg-white px-5 py-3"
      :class="[hasBody() || hasAfter() ? 'rounded-t-row' : 'rounded-row border-b-0', { 'flex flex-col': alignHeads }]"
    >
      <slot name="head" />
    </div>
    <dl
      v-if="hasBody()"
      :data-testid="testid"
      class="grid flex-1 content-start gap-x-3.5 gap-y-1.5 bg-white px-5 py-4 text-meta"
      :class="[
        props.compact ? 'grid-cols-(--field-grid-compact)' : 'grid-cols-(--field-grid-review)',
        { '@max-data-card-label/data-card:grid-cols-(--field-grid-numbers)': rows?.some((row) => row.status) },
        'max-desktop:grid-cols-(--field-grid-phone) max-desktop:gap-x-3',
        hasAfter() ? ($slots.head ? '' : 'rounded-t-row') : $slots.head ? 'rounded-b-row' : 'rounded-row',
      ]"
    >
      <h4 v-if="heading" class="col-span-2 text-label font-semibold text-ink-secondary">{{ heading }}</h4>
      <template v-for="row in rows ?? []" :key="row.label">
        <!-- A row that differs from the request carries its flag behind the label, so the value itself lines up with
             the other values. -->
        <dt class="text-ink-muted">
          {{ row.label }}
          <StatusChip v-if="row.tag" tone="active" :label="row.tag" class="ml-1.5" data-testid="data-card-tag" />
          <span
            v-if="row.flag"
            :data-testid="flagTestid"
            tabindex="0"
            class="group/marker relative ml-1 inline-flex align-middle text-status-review focus-visible:rounded-mark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            :aria-label="row.flag"
          >
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M5 21V4h9l.4 2H20v10h-7l-.4-2H7v7z" />
            </svg>
            <!-- The header's marker tooltip, so hover and keyboard focus both show it. -->
            <span
              role="tooltip"
              class="pointer-events-none absolute bottom-full left-1/2 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-icon bg-ink px-2 py-1 text-hint font-medium text-white group-hover/marker:block group-focus-visible/marker:block"
              >{{ row.flag }}</span
            >
          </span>
        </dt>
        <dd
          class="wrap-anywhere"
          :class="[row.flag ? 'text-status-review' : 'text-ink', { 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 desktop:pb-1.5 max-desktop:flex-nowrap @max-data-card-pill/data-card:flex-nowrap @max-data-card-pill/data-card:pb-0!': row.status }]"
        >
          <button
            v-if="row.opens"
            type="button"
            :data-testid="openTestid"
            class="cursor-pointer font-medium text-accent hover:underline"
            @click="emit('open', row.opens)"
          >
            {{ row.value }}
          </button>
          <!-- On a phone a value with a status keeps one line: one too long for it (an LEI) runs under a fade before the mark. -->
          <span
            v-else
            :ref="row.status ? watchCut : undefined"
            :class="{
              'font-mono text-note': row.mono,
              'font-semibold': row.strong,
              'max-desktop:min-w-0 max-desktop:flex-1 max-desktop:overflow-hidden max-desktop:whitespace-nowrap max-desktop:data-cut:mask-r-from-(--fade-tail)':
                row.status,
            }"
            :title="row.fullValue"
            ><ChangedNote v-if="row.change" v-bind="row.change">{{ row.value }}</ChangedNote
            ><span v-else :aria-hidden="row.fullValue ? 'true' : undefined">{{ row.value }}</span
            ><span v-if="row.fullValue" class="sr-only">{{ row.fullValue }}</span></span
          ><span v-if="row.flag" class="sr-only"> — {{ row.flag }}</span>
          <!-- A value too long to stand beside its pill keeps its one line: the pill goes under it, at the right edge. -->
          <span v-if="row.status" class="ml-auto flex shrink-0 items-center">
            <!-- The pill keeps the row as tall as a text row. With a tip, hovering or focusing it says where the value
                 came from and what is wrong with it. -->
            <span
              v-if="row.status.tip"
              tabindex="0"
              data-testid="data-card-status-tip"
              class="group/tip relative -my-0.5 inline-flex rounded-pill focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent max-desktop:hidden! @max-data-card-pill/data-card:hidden!"
            >
              <TonePill :tone="row.status.tone" :label="row.status.label" />
              <HoverTip>{{ row.status.tip }}</HoverTip>
            </span>
            <TonePill
              v-else
              class="-my-0.5 max-desktop:hidden! @max-data-card-pill/data-card:hidden!"
              :tone="row.status.tone"
              :label="row.status.label"
            />
          </span>
          <!-- On a phone, or in a narrow card, the pill gives way to its mark, at the same place; a tap (or hover, or focus) shows its word. -->
          <button
            v-if="row.status"
            type="button"
            data-testid="data-card-status-mark"
            class="group/tip relative -my-0.5 shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent desktop:hidden @max-data-card-pill/data-card:block!"
            :aria-label="row.status.label"
            @click="tipOpen = tipOpen === row.label ? null : row.label"
            @blur="tipOpen = null"
          >
            <ToneMark :tone="row.status.tone" />
            <HoverTip
              aria-hidden="true"
              :show="tipOpen === row.label ? 'block!' : 'group-hover/tip:block group-focus-visible/tip:block'"
              >{{ row.status.tip ? `${row.status.label}: ${row.status.tip}` : row.status.label }}</HoverTip
            >
          </button>
        </dd>
      </template>
      <slot />
    </dl>
    <div v-if="$slots.after" class="bg-white px-5 pb-5" :class="[$slots.head || hasBody() ? 'rounded-b-row' : 'rounded-row', hasBody() ? 'pt-1' : 'pt-4']">
      <slot name="after" />
    </div>
  </div>
</template>
