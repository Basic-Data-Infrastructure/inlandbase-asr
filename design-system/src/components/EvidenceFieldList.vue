<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Evidence } from '../data'
import { actorLabel } from '../lib/actorLabel'
import { evidenceDetailActor, evidenceFieldLabel, evidenceReasonRow, isActorIdEcho } from '../lib/evidenceVocabulary'
import { formatDate } from '../lib/format'

/**
 * What an electronic evidence record holds, as label/value rows from `evidence.details`, headed by its own reason when
 * it carries one. Shared by the evidence modal and a document row opened in place, so both read the same rows.
 */
const props = defineProps<{ evidence: Evidence }>()

const { t, te, locale } = useI18n()

/** The catalog namespace the field labels live in. */
const FIELD_NAMESPACE = 'evidenceDetails.fields'

interface RenderedField {
  key: string
  label: string
  value: string
  isList: boolean
  listItems: string[]
}

const fields = computed<RenderedField[]>(() => {
  const result: RenderedField[] = []
  const reason = evidenceReasonRow(t, te, props.evidence)
  if (reason) {
    result.push({ key: 'reason', label: evidenceFieldLabel(t, te, FIELD_NAMESPACE, 'reason'), value: reason, isList: false, listItems: [] })
  }

  const details = props.evidence.details as Record<string, unknown> | undefined
  if (!details) return result

  // Defined display order of known register fields; unknown keys follow alphabetically.
  const KNOWN_FIELD_ORDER = [
    'registrationNumber',
    'officialName',
    'statutoryName',
    'legalForm',
    'establishmentNumber',
    'address',
    'registrationStartDate',
    'registrationEndDate',
    'alternativeNames',
  ]

  const keys = Object.keys(details).sort((a, b) => {
    const idxA = KNOWN_FIELD_ORDER.indexOf(a)
    const idxB = KNOWN_FIELD_ORDER.indexOf(b)
    if (idxA !== -1 && idxB !== -1) return idxA - idxB
    if (idxA !== -1) return -1
    if (idxB !== -1) return 1
    return a.localeCompare(b)
  })

  for (const key of keys) {
    if (isActorIdEcho(details, key)) continue
    const actor = evidenceDetailActor(details[key])
    const rawVal = actor ? actorLabel(t, actor) : details[key]
    if (rawVal === null || rawVal === undefined || rawVal === '') continue

    const label = evidenceFieldLabel(t, te, FIELD_NAMESPACE, key)

    if (key === 'alternativeNames' && typeof rawVal === 'string' && rawVal.includes('\n')) {
      const items = rawVal
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
      result.push({
        key,
        label,
        value: rawVal,
        isList: true,
        listItems: items,
      })
    } else if (Array.isArray(rawVal)) {
      result.push({
        key,
        label,
        value: rawVal.join(', '),
        isList: true,
        listItems: rawVal.map(String),
      })
    } else {
      let displayVal = String(rawVal)
      if (
        (key === 'registrationStartDate' || key === 'registrationEndDate') &&
        /^\d{4}-\d{2}-\d{2}$/.test(displayVal)
      ) {
        displayVal = formatDate(displayVal, locale.value)
      }
      result.push({
        key,
        label,
        value: displayVal,
        isList: false,
        listItems: [],
      })
    }
  }
  return result
})
</script>

<template>
  <div>
    <dl v-if="fields.length > 0" class="text-body-sm">
      <div
        v-for="field in fields"
        :key="field.key"
        :data-testid="`evidence-field-${field.key}`"
        class="grid grid-cols-(--field-grid-evidence) gap-x-3 py-2 first:pt-0 last:pb-0"
      >
        <dt class="font-medium text-ink-secondary">{{ field.label }}</dt>
        <dd class="text-ink">
          <ul v-if="field.isList" class="list-disc pl-4 space-y-0.5">
            <li v-for="(item, idx) in field.listItems" :key="idx">{{ item }}</li>
          </ul>
          <span v-else class="font-medium break-words">{{ field.value }}</span>
        </dd>
      </div>
    </dl>
    <p v-else data-testid="evidence-details-empty" class="text-body-sm text-ink-secondary">
      {{ t('evidenceDetails.noDetails') }}
    </p>
  </div>
</template>
