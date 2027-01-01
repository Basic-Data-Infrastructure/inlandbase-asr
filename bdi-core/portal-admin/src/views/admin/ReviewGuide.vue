<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * The admin's review guide (COMP-721, design/admin-portal 2026-08-17): what each of the three
 * acceptance criteria is checking, then what each of the three decisions does. Rendered wherever
 * the panel offers "how does this work?" — the explainer link and a decision row's status pill —
 * so both surfaces say the same thing and a copy edit lands in one place.
 *
 * The criterion ids are the country evaluator's own Boolean Attribute Ids, so a criterion the
 * evaluator renames is a missing i18n key here rather than silently stale prose.
 */
const CRITERION_IDS = [
  'valid-registered-company',
  'contact-person-identity',
  'terms-and-conditions-accepted',
] as const

const DECISION_IDS = ['approve', 'decline', 'sendBack'] as const

const props = defineProps<{
  /**
   * The criteria this request's country actually evaluates, in step order (Germany and Belgium have no contact-person
   * step). Unset lists all three.
   */
  criterionIds?: readonly string[]
}>()

const criteria = computed(() => props.criterionIds ?? CRITERION_IDS)

const { t } = useI18n()
</script>

<template>
  <div class="flex flex-col gap-3 text-left">
    <div class="flex flex-col gap-[10px]">
      <h5 class="text-[11px] font-bold uppercase tracking-wider text-ink-secondary">
        {{ t('details.reviewGuide.acceptanceCriteria') }}
      </h5>
      <ol data-testid="review-guide-criteria" class="flex list-none flex-col gap-[10px]">
        <li
          v-for="(id, index) in criteria"
          :key="id"
          :data-testid="`review-guide-criterion-${id}`"
          class="flex gap-[8px]"
        >
          <span
            class="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-canvas font-mono text-[10.5px] font-semibold text-ink-secondary"
            aria-hidden="true"
          >
            {{ index + 1 }}
          </span>
          <span>
            <span class="block text-[12.5px] font-semibold text-ink">
              {{ t(`details.reviewGuide.criteria.${id}.title`) }}
            </span>
            <span class="block text-[12px] text-ink-secondary">
              {{ t(`details.reviewGuide.criteria.${id}.body`) }}
            </span>
          </span>
        </li>
      </ol>
      <p data-testid="review-guide-order" class="text-note text-ink-secondary">
        {{ t('details.reviewGuide.order') }}
      </p>
    </div>

    <hr data-testid="review-guide-divider" class="border-line" />

    <div class="flex flex-col gap-[10px]">
      <h5 class="text-[11px] font-bold uppercase tracking-wider text-ink-secondary">
        {{ t('details.reviewGuide.yourDecision') }}
      </h5>
      <div class="flex flex-col gap-[8px]">
        <p
          v-for="id in DECISION_IDS"
          :key="id"
          :data-testid="`review-guide-decision-${id}`"
          class="text-[12px] text-ink-secondary"
        >
          <span class="font-semibold text-ink">{{ t(`details.reviewGuide.decisions.${id}.title`) }}</span>
          {{ t(`details.reviewGuide.decisions.${id}.body`) }}
        </p>
      </div>
    </div>
  </div>
</template>
