<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import NoticePill from '@/components/NoticePill.vue'
import { useMyRequestsStore } from '@/stores/myRequests'

/**
 * The notice that reads back an answered batch of requests that waited for the
 * owner's confirmation: which organisations were added to their applications
 * and which were removed from their account. It stays until dismissed, and
 * renders nothing while there is nothing to report. The shell places it.
 */
const { t } = useI18n()
const store = useMyRequestsStore()

function names(list: string[]): string {
  return list.length < 2
    ? (list[0] ?? '')
    : list.slice(0, -1).join(', ') + t('applicant.holderConfirmation.and') + list[list.length - 1]
}

const text = computed(() => {
  const toast = store.holderToast
  if (!toast) return ''
  const parts: string[] = []
  if (toast.added.length) {
    const key = toast.added.length > 1 ? 'addedMany' : 'addedOne'
    parts.push(t(`applicant.holderConfirmation.${key}`, { names: names(toast.added) }))
  }
  if (toast.removed.length) {
    const key = toast.removed.length > 1 ? 'removedMany' : 'removedOne'
    parts.push(t(`applicant.holderConfirmation.${key}`, { names: names(toast.removed) }))
  }
  if (toast.alreadyAnswered) parts.push(t('applicant.holderConfirmation.alreadyAnswered'))
  return parts.length ? parts.join('. ') + '.' : ''
})
</script>

<template>
  <NoticePill
    v-if="text"
    test-id="holder-toast"
    :text="text"
    :dismiss-label="t('applicant.holderConfirmation.dismiss')"
    @dismiss="store.dismissHolderToast()"
  />
</template>
