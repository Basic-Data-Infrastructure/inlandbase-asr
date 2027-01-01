<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import { onboardingDataSource } from '@/data'
import type { ParticipantAssessment, ParticipantProfile, ParticipantShownStatus, ParticipantTermination } from '@/data'
import RequestDetailsView from './RequestDetailsView.vue'

/**
 * One assessment of a participant, reached from the Assessments card on its page. A reassessment opens in the
 * request's review screen, in its reassessment mode; the admission is the participant's onboarding request itself, so
 * its id goes straight to that request.
 *
 * While its checks run, the page reads the assessment again until they are done.
 */
const props = defineProps<{ participantId: string; assessmentId: string }>()

const { t } = useI18n()
const router = useRouter()

type LoadStatus = 'loading' | 'ready' | 'error' | 'not-found'
const status = ref<LoadStatus>('loading')
const assessment = ref<ParticipantAssessment>()
const profile = ref<ParticipantProfile>()
const termination = ref<ParticipantTermination>()

const shownStatus = computed<ParticipantShownStatus | undefined>(() =>
  termination.value?.state === 'terminated' ? 'Terminated' : profile.value?.status,
)

const RUNNING_POLL_MS = 700
let poll: ReturnType<typeof setTimeout> | undefined

function stopPolling() {
  if (poll) clearTimeout(poll)
  poll = undefined
}

/** A running reassessment moves on by itself: read it again until its checks are done or it stops. */
function pollWhileRunning() {
  stopPolling()
  if (assessment.value?.state !== 'Running') return
  poll = setTimeout(async () => {
    await read()
    pollWhileRunning()
  }, RUNNING_POLL_MS)
}

async function read() {
  const [found, participant, terminations] = await Promise.all([
    onboardingDataSource.getParticipantAssessment(props.assessmentId),
    onboardingDataSource.getParticipantProfileForAdmin(props.participantId),
    onboardingDataSource.listParticipantTerminations(),
  ])
  if (!found || found.participantId !== props.participantId || !participant) {
    status.value = 'not-found'
    return
  }
  if (found.kind === 'Admission') {
    await router.replace({ name: 'admin-request-details', params: { requestId: found.reviewId } })
    return
  }
  assessment.value = found
  profile.value = participant
  termination.value = terminations.find((item) => item.participantId === props.participantId)
  status.value = 'ready'
}

async function load() {
  stopPolling()
  status.value = 'loading'
  try {
    await read()
    pollWhileRunning()
  } catch {
    status.value = 'error'
  }
}

/** After a resume or a decision: read again without the loading state, so the page does not blank. */
async function refresh() {
  try {
    await read()
    pollWhileRunning()
  } catch {
    // The action itself went through; the page shows the old facts until the next load.
  }
}

watch(() => [props.participantId, props.assessmentId], load, { immediate: true })
onBeforeUnmount(stopPolling)
</script>

<template>
  <RequestDetailsView
    v-if="status === 'ready' && assessment"
    :request-id="assessment.reviewId"
    :assessment="assessment"
    :participant-status="shownStatus"
    @assessment-changed="refresh"
  />
  <div v-else class="px-10 py-9">
    <nav :aria-label="t('common.breadcrumb')" class="text-meta text-ink-secondary">
      <RouterLink to="/admin/participants" class="text-ink-secondary hover:underline">{{ t('participantsList.title') }}</RouterLink>
    </nav>
    <ServiceUnavailable v-if="status === 'error'" @retry="load" />
    <div
      v-else-if="status === 'not-found'"
      data-testid="assessment-not-found"
      class="mt-4.5 rounded-card border border-line bg-white px-6 py-8"
    >
      <h1 class="text-modal-title font-semibold text-ink">{{ t('participantDetail.notFound.title') }}</h1>
    </div>
  </div>
</template>
