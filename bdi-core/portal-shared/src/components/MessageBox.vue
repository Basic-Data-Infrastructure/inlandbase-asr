<script setup lang="ts">
import LucideIcon from './icons/LucideIcon.vue'

/**
 * One message between the register administrator and a participant, in a box headed by what it is and who it goes to or
 * comes from. What the administrator sends has a blue head, in a blue box where the participant reads it and a white one on the admin's side; what the
 * participant answers is white. What the reader does about it goes in the `action` slot: at the right, on a phone under
 * the text.
 * Nothing internal ever uses it, so the box itself says "this leaves the register".
 */
defineProps<{
  tone: 'sent' | 'received'
  /** Who wrote it and when, what it is, or who it goes to. */
  label: string
  /** Who wrote it and when, when the label says something else. */
  meta?: string
  /** A white box for a sent message too: on the admin's side the blue envelope and name are enough. */
  white?: boolean
}>()
</script>

<template>
  <div
    :data-tone="tone"
    class="flex flex-col overflow-hidden rounded-card border text-ink desktop:flex-row desktop:items-center"
    :class="tone === 'sent' && !white ? 'border-accent/40 bg-accent-soft' : 'border-line-strong bg-white'"
  >
    <div class="min-w-0 flex-1">
      <div
        class="flex items-start gap-2 px-4 pt-3 text-label"
        :class="{ 'text-accent': tone === 'sent' }"
      >
        <LucideIcon name="mail" :size="14" class="mt-0.5" />
        <p class="flex min-w-0 flex-wrap gap-x-2">
          <span class="font-semibold">{{ label }}</span>
          <span v-if="meta" class="text-ink-secondary">{{ meta }}</span>
        </p>
      </div>
      <slot />
    </div>
    <div v-if="$slots.action" class="shrink-0 px-4 pb-4 desktop:py-4 desktop:pl-2"><slot name="action" /></div>
  </div>
</template>
