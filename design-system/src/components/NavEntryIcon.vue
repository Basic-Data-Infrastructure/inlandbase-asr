<script setup lang="ts">
import type { SidebarEntry } from '@/composables/useNavEntries'

/**
 * The 16px decorative glyph before a participant nav entry. It is the single
 * home of the four shapes, shared by the sidebar and the compact topbar menu.
 * It sets no colour of its own: `currentColor` makes it follow the row's text
 * colour, so the current entry's glyph takes the accent.
 */
defineProps<{ icon: SidebarEntry['icon'] }>()

/**
 * Reached only when `icon` has an identity the template does not draw. The
 * `never` parameter makes that a type error: every identity must have a branch.
 */
function undrawnIcon(icon: never): never {
  throw new Error(`No glyph is drawn for nav icon '${String(icon)}'`)
}
</script>

<template>
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="icon === 'overview'">
      <rect x="3" y="3" width="7" height="9" />
      <rect x="14" y="3" width="7" height="5" />
      <rect x="14" y="12" width="7" height="9" />
      <rect x="3" y="16" width="7" height="5" />
    </template>
    <path
      v-else-if="icon === 'organisation'"
      d="M3 21h18M6 21V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v17M15 9h3a1 1 0 0 1 1 1v11M9 7h3M9 11h3M9 15h3"
    />
    <template v-else-if="icon === 'systems'">
      <rect x="2" y="4" width="20" height="7" rx="2" />
      <rect x="2" y="14" width="20" height="7" rx="2" />
      <path d="M6 8h.01M6 18h.01" />
    </template>
    <template v-else-if="icon === 'users'">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </template>
    <template v-else>{{ undrawnIcon(icon) }}</template>
  </svg>
</template>
