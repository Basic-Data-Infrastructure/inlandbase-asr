<script setup lang="ts">
/**
 * The dark pill the shell shows bottom-centre to read back what the user just
 * did. Presentational: the caller owns the text, when it shows, and what
 * dismissing does. The shell's {@link NoticeRegion} does the announcing and
 * says where focus goes when a focused pill leaves.
 */
import { inject, onBeforeUnmount, ref } from 'vue'

import { NOTICE_REGION } from '@/components/noticeRegion'

defineProps<{
  text: string
  dismissLabel: string
  testId: string
}>()

const emit = defineEmits<{ dismiss: [] }>()

const region = inject(NOTICE_REGION, undefined)
const root = ref<HTMLElement>()

// A pill that leaves while it holds focus would drop focus on the body,
// so the next Tab restarts at the top.
onBeforeUnmount(() => {
  if (root.value?.contains(document.activeElement)) region?.handFocusFrom(root.value)
})
</script>

<template>
  <div
    ref="root"
    :data-testid="testId"
    class="flex items-center gap-3 rounded-row bg-sidebar px-4 py-3 text-body-sm text-white shadow-modal"
  >
    <!-- Read out once, from the live region; hidden here so browse mode does not read it twice. -->
    <span aria-hidden="true">{{ text }}</span>
    <Teleport v-if="region?.announcer.value" :to="region.announcer.value">
      <span>{{ text }}</span>
    </Teleport>
    <button
      type="button"
      :data-testid="`${testId}-dismiss`"
      class="text-meta font-medium text-white/80"
      :aria-label="dismissLabel"
      @click="emit('dismiss')"
    >
      ×
    </button>
  </div>
</template>
