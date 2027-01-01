<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import type { ActivityCardItem } from '@/components/ActivityCard.vue'
import type { DetailsCardRow } from '@/components/DetailsCard.vue'
import DetailsModal from '@/components/DetailsModal.vue'
import { onboardingDataSource } from '@/data'
import type { SystemAuditEntry, SystemListItem } from '@/data'
import { actorLabel } from '@/lib/actorLabel'
import { formatDate, formatTime } from '@/lib/format'
import { auditReason, systemAuditActionLabel } from '@/lib/systemAuditPresentation'
import { systemStatus, systemTypeLabel } from '@/lib/systemPresentation'

/**
 * One system in the admin portal's details pop-up: its facts, then its activity, read from the audit trail
 * (GET /v1/systems/{id}/audit-trail), newest first. The systems list and a participant's page open the same one.
 */
const props = defineProps<{ system: SystemListItem }>()
defineEmits<{ close: [] }>()

const { t, locale } = useI18n()

const day = (iso: string) => formatDate(iso, locale.value)
const activityDate = (iso: string) => `${day(iso)} · ${formatTime(iso, locale.value)}`

type TrailStatus = 'loading' | 'ready' | 'error'
const trail = ref<SystemAuditEntry[]>([])
const trailStatus = ref<TrailStatus>('loading')

watch(() => props.system.id, async (systemId, _previous, onCleanup) => {
  trail.value = []
  trailStatus.value = 'loading'
  let current = true
  onCleanup(() => { current = false })
  try {
    const loaded = await onboardingDataSource.getSystemAuditTrail(systemId)
    if (!current) return
    trail.value = loaded
    trailStatus.value = 'ready'
  } catch {
    if (current) trailStatus.value = 'error'
  }
}, { immediate: true })

const EVENT_DOT: Record<string, string> = {
  Added: 'bg-status-approved',
  Deleted: 'bg-line-strong',
  Modified: 'bg-accent',
  Suspended: 'bg-status-review',
  Unsuspended: 'bg-status-approved',
}

const emptyLabel = computed(() => {
  if (trailStatus.value === 'loading') return t('common.loading')
  if (trailStatus.value === 'error') return t('common.serviceUnavailable.body')
  return t('systemActivity.empty')
})

const activity = computed(() => ({
  title: t('systemActivity.open'),
  emptyLabel: emptyLabel.value,
  items: trail.value.map((record): ActivityCardItem => ({
    label: systemAuditActionLabel(record, t),
    reason: auditReason(record),
    date: record.createdAt ? activityDate(record.createdAt) : '—',
    actor: actorLabel(t, { id: record.performedBy, name: record.performedByName, resolution: record.performedByResolution }),
    dot: EVENT_DOT[record.action ?? ''] ?? 'bg-line-strong',
  })),
}))

const rows = computed<DetailsCardRow[]>(() => {
  const system = props.system
  const out: DetailsCardRow[] = [
    { label: t('systemsList.columns.participant'), value: system.participantName ?? system.participantId },
    { label: t('systemsList.columns.type'), value: systemTypeLabel(system, t) },
    { label: t('systemsList.columns.status'), value: t(`status.${systemStatus(system)}`) },
    {
      label: t(system.clientId ? 'participant.systemDetail.credentials.clientId' : 'participant.systemDetail.general.systemIdLabel'),
      value: system.clientId || system.id,
      breakAll: true,
    },
    { label: t('systemsList.columns.validFrom'), value: system.validFrom ? day(system.validFrom) : '—' },
  ]
  if (system.validUntil) out.push({ label: t('systemsList.columns.validUntil'), value: day(system.validUntil) })
  out.push({
    label: t('participantDetail.systems.lastActivity'),
    value: system.lastActivityAt ? activityDate(system.lastActivityAt) : '—',
  })
  if (system.status === 'SUSPENDED') {
    const suspension = trail.value.find((record) => record.action === 'Suspended')
    const reason = suspension && auditReason(suspension)
    if (reason) out.push({ label: t('participant.systemDetail.suspend.reasonLabel'), value: reason })
  }
  return out
})
</script>

<template>
  <DetailsModal
    test-id="system-details"
    :title="system.name || system.id"
    :subtitle="`${system.id} · ${systemTypeLabel(system, t)}`"
    :status="systemStatus(system)"
    :rows="rows"
    :activity="activity"
    @close="$emit('close')"
  />
</template>
