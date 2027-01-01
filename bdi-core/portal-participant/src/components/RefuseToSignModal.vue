<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmModal from '@/components/ConfirmModal.vue'

/**
 * The invited signatory says they will not sign. Not signing ends their access, so it asks first; the reason is
 * optional. The request page and every wizard step open this same dialog.
 */
const props = defineProps<{
  visible: boolean
  /** The requestor, who is told and can invite someone else. */
  requestorName: string
}>()
const emit = defineEmits<{ cancel: []; confirm: [reason: string] }>()
const { t } = useI18n()

const reason = ref('')
// A reopened dialog starts empty.
watch(
  () => props.visible,
  (visible) => {
    if (visible) reason.value = ''
  },
)
</script>

<template>
  <ConfirmModal
    v-model="reason"
    :visible="visible"
    action="reject"
    :title="t('applicant.requestDetails.refuse.confirm.title')"
    :description="t('applicant.requestDetails.refuse.confirm.text', { name: requestorName })"
    :note-label="t('applicant.requestDetails.refuse.confirm.noteLabel')"
    :confirm-label="t('applicant.requestDetails.refuse.action')"
    :cancel-label="t('common.cancel')"
    test-id="refuse-to-sign-modal"
    :test-ids="{ confirm: 'refuse-to-sign-confirm', cancel: 'refuse-to-sign-cancel', note: 'refuse-to-sign-reason' }"
    @cancel="emit('cancel')"
    @confirm="emit('confirm', reason.trim())"
  />
</template>
