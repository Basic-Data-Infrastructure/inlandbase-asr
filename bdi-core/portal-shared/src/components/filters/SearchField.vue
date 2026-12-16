<script setup lang="ts">
/**
 * The search field of a list's filter bar, before its filter buttons. Made to be reused by every admin list with a
 * filter bar, so they search the same way and look the same. The request list is the first to use it.
 */
const props = withDefaults(
  defineProps<{
    placeholder: string
    label: string
    /** The input's test id: a filter menu's own search must not be taken for the list's. */
    inputTestid?: string
  }>(),
  { inputTestid: 'search-input' },
)
const query = defineModel<string>({ required: true })
</script>

<template>
  <div class="relative h-(--control-h)">
    <svg
      class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <circle cx="7" cy="7" r="5" />
      <path d="M11 11l3.5 3.5" stroke-linecap="round" />
    </svg>
    <input
      v-model="query"
      type="search"
      :data-testid="props.inputTestid"
      :placeholder="props.placeholder"
      :aria-label="props.label"
      class="h-(--control-h) w-full rounded-control border border-line-strong bg-white pl-8.5 pr-3 text-meta"
    />
  </div>
</template>
