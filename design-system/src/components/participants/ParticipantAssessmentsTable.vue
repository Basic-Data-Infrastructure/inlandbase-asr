<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RouteLocationRaw } from 'vue-router'

import StatusChip from '@/components/StatusChip.vue'
import DataTable from '@/components/table/DataTable.vue'
import DataTableHeader from '@/components/table/DataTableHeader.vue'
import DataTableRow from '@/components/table/DataTableRow.vue'
import DataTableRowLink from '@/components/table/DataTableRowLink.vue'
import type { AssessmentState, ParticipantAssessment } from '@/data'
import { assessmentStateKey, changeCount } from '@/lib/assessmentChanges'
import { formatDate, formatDateTime } from '@/lib/format'
import type { StatusTone } from '@/lib/requestQueue'

/**
 * A participant's assessments on its detail page, newest first, the admission last: when, by whom, the outcome, and
 * how many things changed against the assessment before it. A reassessment not yet decided shows where it stands and
 * opens to be resumed; one decided while a source had not answered says so and names it; the admission opens its onboarding request. Rows look as the systems table's above it: the
 * whole row opens, its date is the link, the outcome a status chip.
 */
const props = defineProps<{ assessments: readonly ParticipantAssessment[] }>()

const { t, locale } = useI18n()

const OUTCOME_TONE: Record<string, StatusTone> = {
  Admitted: 'positive',
  NoAction: 'positive',
  Reactivated: 'positive',
  Suspended: 'warning',
  Terminated: 'danger',
}

const dateOf = (assessment: ParticipantAssessment) => assessment.decidedAt ?? assessment.startedAt

function outcomeOf(assessment: ParticipantAssessment): { tone: StatusTone; label: string } {
  if (assessment.state === 'Finished' && assessment.outcome) {
    const tone = OUTCOME_TONE[assessment.outcome] ?? 'positive'
    return { tone: tone === 'positive' && assessment.incompleteSources?.length ? 'warning' : tone, label: t(`assessment.outcome.${assessment.outcome}`) }
  }
  return { tone: 'active', label: t(assessmentStateKey(assessment.state, !!assessment.infoRequest?.answer)) }
}

/** An admission without its onboarding request has no page to open. */
const canOpen = (assessment: ParticipantAssessment) => assessment.reviewId !== ''

function linkOf(assessment: ParticipantAssessment): RouteLocationRaw {
  return assessment.kind === 'Admission'
    ? { name: 'admin-request-details', params: { requestId: assessment.reviewId } }
    : { name: 'admin-participant-assessment', params: { participantId: assessment.participantId, assessmentId: assessment.id } }
}
</script>

<template>
  <DataTable grid="grid-cols-(--participant-assessment-cols)" data-testid="participant-assessments-table">
    <DataTableHeader>
      <span role="columnheader">{{ t('assessment.card.columns.date') }}</span>
      <span role="columnheader">{{ t('assessment.card.columns.by') }}</span>
      <span role="columnheader">{{ t('assessment.card.columns.outcome') }}</span>
      <span role="columnheader">{{ t('assessment.card.columns.changes') }}</span>
    </DataTableHeader>

    <DataTableRow
      v-for="assessment in props.assessments"
      :key="assessment.id"
      data-testid="participant-assessment-row"
      :data-kind="assessment.kind"
      :data-state="assessment.state"
      :openable="canOpen(assessment)"
    >
      <span role="cell" class="flex min-w-0 flex-col">
        <span v-if="!canOpen(assessment)" class="text-meta text-ink">{{ formatDate(dateOf(assessment), locale) }}</span>
        <DataTableRowLink
          v-else
          data-testid="participant-assessment-link"
          :to="linkOf(assessment)"
          :title="formatDateTime(dateOf(assessment), locale)"
          :label="`${t('assessment.card.view')} ${formatDate(dateOf(assessment), locale)}`"
          >{{ formatDate(dateOf(assessment), locale) }}</DataTableRowLink
        >
      </span>
      <span role="cell" class="truncate text-meta text-ink-secondary">{{ assessment.decidedBy ?? assessment.startedBy }}</span>
      <span role="cell" class="flex min-w-0 flex-col items-start gap-1">
        <StatusChip v-bind="outcomeOf(assessment)" class="whitespace-nowrap" data-testid="participant-assessment-outcome" />
        <span v-if="assessment.incompleteSources?.length" data-testid="participant-assessment-incomplete" class="text-note text-ink-secondary">{{
          t('assessment.card.incomplete', { sources: new Intl.ListFormat(locale).format(assessment.incompleteSources) })
        }}</span>
      </span>
      <span role="cell" class="whitespace-nowrap text-meta text-ink-muted">
        <template v-if="assessment.kind === 'Admission'">—</template>
        <template v-else>{{ t('assessment.card.changes', { n: changeCount(assessment.changes) }, changeCount(assessment.changes)) }}</template>
      </span>
    </DataTableRow>
  </DataTable>
</template>
