<script setup lang="ts">
import { useRoute } from 'vue-router'

import AppShell from '@/components/AppShell.vue'
import PublicShell from '@/components/PublicShell.vue'

// The shell is chosen from the route's explicit meta.layout, never inferred
// from the URL path prefix (D2, COMP-255). meta.bare (the terminal cards, and
// the post-login dispatch hop) wins first and renders the routed screen alone;
// otherwise there are exactly two frames left (COMP-669): the anonymous public
// one, and the single signed-in shell every audience shares.
//
// Every shell is still matched EXPLICITLY: the initial START_LOCATION carries
// no meta until the first navigation resolves, and a catch-all `v-else` would
// flash the signed-in shell there — mounting AppShell, which fires an /api call
// that 499s on a public visitor and bounces them into a reauthenticate reload
// loop. Rendering nothing until the route resolves (a microtask) avoids that.
const route = useRoute()
</script>

<template>
  <RouterView v-if="route.meta.bare" />
  <PublicShell v-else-if="route.meta.layout === 'public'" />
  <AppShell
    v-else-if="route.meta.layout === 'applicant' || route.meta.layout === 'participant'"
  />
</template>
