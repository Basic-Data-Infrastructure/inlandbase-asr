<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import NoticePill from '@/components/NoticePill.vue'
import { useMyRequestsStore } from '@/stores/myRequests'

/**
 * Confirms the application the applicant just withdrew, by name. It closes by
 * itself after a few seconds, or on dismiss.
 *
 * @apiNote Feedback on the action, not status: the request's Cancelled state
 * stays on its list row and details page.
 */
const { t } = useI18n()
const store = useMyRequestsStore()

const text = computed(() => {
  const notice = store.cancelledNotice
  if (!notice) return ''
  return notice.name
    ? t('applicant.myRequests.cancelledToast.named', { name: notice.name })
    : t('applicant.myRequests.cancelledToast.plain')
})
</script>

<template>
  <NoticePill
    v-if="text"
    test-id="cancelled-toast"
    :text="text"
    :dismiss-label="t('applicant.myRequests.cancelledToast.dismiss')"
    @dismiss="store.dismissCancelledNotice()"
  />
</template>
