<script setup lang="ts">
/**
 * The head of a company's detail page: its name, the numbers that say which company it is, and a short summary.
 * One bar for the request page and the participant page, so a company reads the same wherever the admin meets it
 * (team FigJam feedback, 4 Dec 2026). The status chip and the ⋮ menu go in the `actions` slot.
 */
import { computed } from 'vue'

import CountryFlag from './CountryFlag.vue'

const props = defineProps<{
  /** The company's name. */
  title: string
  /** The numbers that identify the company, in order: the register's number first, then the EUID. Empty ones are skipped. */
  identifiers?: readonly (string | null | undefined)[]
  /** The country's ISO code, for the flag. */
  countryCode?: string | null
  /** The country's name, in the page's language. */
  countryName?: string | null
  /** The one date the page is about, already worded ("Actief sinds 16 jan 2026"). */
  date?: string | null
  /** A short summary of the company: legal form, city, kind. Empty ones are skipped; on the same line as the numbers. */
  summary?: readonly (string | null | undefined)[]
  testid?: string
}>()

// Each number once: in Germany the register's own number is the EUID, so the two would repeat.
const facts = computed(() => [...new Set((props.identifiers ?? []).filter((value): value is string => !!value))])
const summaryParts = computed(() => (props.summary ?? []).filter((value): value is string => !!value))
</script>

<template>
  <div
    :data-testid="testid"
    class="mt-3 mb-5.5 flex items-start justify-between gap-5 rounded-card border border-line bg-white px-6 py-5"
  >
    <div class="min-w-0">
      <h1 data-testid="detail-header-title" class="text-detail-title font-bold tracking-title">{{ title }}</h1>
      <p data-testid="detail-header-facts" class="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-body-sm text-ink-secondary">
        <template v-for="(fact, index) in facts" :key="fact">
          <span v-if="index > 0" aria-hidden="true">•</span>
          <span>{{ fact }}</span>
        </template>
        <template v-if="countryName">
          <span v-if="facts.length" aria-hidden="true">•</span>
          <span class="inline-flex items-center gap-1.5">
            <CountryFlag v-if="countryCode" :code="countryCode" decorative />{{ countryName }}
          </span>
        </template>
        <!-- The summary on the same line, before the date, so the one date stays last. -->
        <template v-for="(part, index) in summaryParts" :key="`summary-${part}`">
          <span v-if="index > 0 || facts.length || countryName" aria-hidden="true">•</span>
          <span data-testid="detail-header-summary">{{ part }}</span>
        </template>
        <template v-if="date">
          <span v-if="facts.length || countryName || summaryParts.length" aria-hidden="true">•</span>
          <span data-testid="detail-header-date">{{ date }}</span>
        </template>
      </p>
    </div>

    <div class="flex shrink-0 items-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
