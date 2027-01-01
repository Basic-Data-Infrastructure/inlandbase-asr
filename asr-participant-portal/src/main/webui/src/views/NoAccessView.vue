<script setup lang="ts">
import { computed, onMounted } from 'vue'

import { isAccessBlocked } from '@/lib/organisationAccess'
import AppErrorView from '@/views/AppErrorView.vue'
import { useAuthStore } from '@/stores/auth'
import { useParticipantsStore } from '@/stores/participants'

/**
 * "No access": what a person sees for a participant where a participant admin deactivated their access. It names the
 * participant and who to ask, never the reason. They reach it by choosing that participant in the organisation
 * switcher, or by signing in when it is their only one.
 *
 * MOCK DESIGN: the participant list does not say yet that the caller's own access to one was deactivated (backend
 * ask), so only the mock opens this page.
 */
const props = defineProps<{ participantId?: string }>()

const participants = useParticipantsStore()
const auth = useAuthStore()
// A bare page skips the app shell, which is what loads the signed-in identity. Load it here too: it carries the
// person's language, so the page speaks it instead of the browser's. A failed load keeps the boot language.
onMounted(() => {
  void participants.ensureLoaded()
  void auth.ensureLoaded().catch(() => undefined)
})

const participant = computed(
  () => participants.summaries.find((summary) => summary.participantId === props.participantId)?.legalName ?? undefined,
)

const showLogout = computed(
  () =>
    participants.status === 'ready' &&
    participants.summaries.length > 0 &&
    participants.summaries.every(({ participantId }) => isAccessBlocked(participantId)),
)
</script>

<template>
  <AppErrorView kind="no-access" brand="applicant.brand" :participant="participant" :show-logout="showLogout" />
</template>
