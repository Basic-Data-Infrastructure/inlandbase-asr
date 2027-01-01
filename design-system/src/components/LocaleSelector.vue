<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Select from 'primevue/select'
import { LOCALE_OPTIONS } from '../i18n'

defineProps<{
  /**
   * Dark tone: the inks of the rail's dark background, not the white canvas.
   * It also sets the label a notch smaller, 12.5px against the canvas's 13px —
   * accepted collateral in COMP-801, and part of what this prop switches.
   */
  sidebar?: boolean
}>()

const { locale } = useI18n()

/**
 * PrimeVue types Select's `options` as a mutable any[], which a readonly array
 * cannot satisfy. Hand it a shallow copy rather than drop the readonly that
 * keeps the shared locale list from being reordered in place.
 */
const localeOptions = [...LOCALE_OPTIONS]
</script>

<template>
  <Select
    v-model="locale"
    :options="localeOptions"
    option-label="label"
    option-value="locale"
    data-testid="locale-selector"
    :pt="{
      root: {
        class: [
          'flex h-7 min-w-[44px] items-center border-none bg-transparent shadow-none focus:ring-0',
          sidebar ? 'text-sidebar-ink hover:text-sidebar-ink-active' : 'text-ink-secondary hover:text-ink',
        ],
      },
      label: {
        class: [
          'flex h-full items-center p-0 font-medium',
          sidebar ? 'text-[12.5px]' : 'text-[13px]',
        ],
      },
      dropdown: {
        class: ['w-auto', sidebar ? 'text-sidebar-ink' : 'text-ink-secondary'],
      },
      overlay: {
        class: 'min-w-[120px] rounded-lg border border-line bg-white shadow-lg',
      },
      list: {
        class: 'p-1',
      },
      option: ({ context }: any) => ({
        class: [
          'flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] transition-colors cursor-pointer',
          context.selected ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-canvas',
        ],
      }),
    }"
  >
    <template #value="slotProps">
      <div v-if="slotProps.value" class="flex h-full items-center">
        {{ LOCALE_OPTIONS.find((o) => o.locale === slotProps.value)?.label }}
      </div>
    </template>
    <template #option="slotProps">
      <div class="flex w-full items-center justify-between gap-4">
        <span>{{ slotProps.option.name }}</span>
        <span class="text-[10px] font-bold uppercase opacity-50">{{ slotProps.option.label }}</span>
      </div>
    </template>
  </Select>
</template>
