<script setup lang="ts">
import { provide, ref } from 'vue'

import { NOTICE_REGION } from '@/components/noticeRegion'

/**
 * Where the shell's pills live: stacked bottom-centre, with one live region,
 * always rendered, so a pill arriving is announced. Each pill puts only its
 * text in that region, so its dismiss label is never read out with it.
 */
const props = defineProps<{
  /** Where focus goes when a focused pill leaves and no other pill is open. */
  page: HTMLElement | undefined
}>()

const announcer = ref<HTMLElement>()
const stack = ref<HTMLElement>()

provide(NOTICE_REGION, {
  announcer,
  handFocusFrom(leaving) {
    const stillOpen = [...(stack.value?.querySelectorAll<HTMLElement>('button') ?? [])].find(
      (button) => !leaving.contains(button),
    )
    ;(stillOpen ?? props.page)?.focus({ preventScroll: true })
  },
})
</script>

<template>
  <div ref="announcer" data-testid="notice-announcer" role="status" aria-live="polite" class="sr-only" />
  <div
    ref="stack"
    class="pointer-events-none fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 flex-col items-center gap-2 [&>*]:pointer-events-auto"
  >
    <slot />
  </div>
</template>
