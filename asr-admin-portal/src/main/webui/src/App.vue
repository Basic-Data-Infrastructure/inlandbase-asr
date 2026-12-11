<script setup lang="ts">
import { useRoute } from 'vue-router'

import AdminShell from '@/components/AdminShell.vue'

// Two frames: meta.bare (the terminal error and not-found cards) renders the
// routed screen alone; every admin route renders inside the shell. Both are
// matched explicitly: the initial START_LOCATION carries no meta until the first
// navigation resolves, and rendering nothing for that microtask avoids flashing
// the shell on a URL that turns out to be bare.
const route = useRoute()
</script>

<template>
  <RouterView v-if="route.meta.bare" />
  <AdminShell v-else-if="route.meta.layout === 'admin'" />
</template>
