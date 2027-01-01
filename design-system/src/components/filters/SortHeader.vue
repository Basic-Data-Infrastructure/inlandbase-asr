<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/**
 * A list's sortable column header: the column name as a button, with an arrow while the list sorts on it. The
 * header's `aria-sort` says the same to a screen reader.
 */
const props = defineProps<{ label: string; sort: 'ascending' | 'descending' | 'none' }>()
const emit = defineEmits<{ toggle: [] }>()

const { t } = useI18n()
</script>

<template>
  <div role="columnheader" :aria-sort="props.sort">
    <button type="button" class="inline-flex max-w-full cursor-pointer items-baseline gap-1 text-left uppercase" @click="emit('toggle')">
      <span>{{ props.label }}</span>
      <span v-if="props.sort !== 'none'" class="shrink-0" aria-hidden="true">{{ props.sort === 'ascending' ? '↑' : '↓' }}</span>
      <span v-if="props.sort !== 'none'" class="sr-only">{{ t(`filters.sort.${props.sort}`) }}</span>
    </button>
  </div>
</template>
