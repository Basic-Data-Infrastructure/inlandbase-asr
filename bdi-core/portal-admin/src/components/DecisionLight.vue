<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

import CheckOutcomeIcon from '@/components/CheckOutcomeIcon.vue'
import type { AttributeRequirement, Rollup } from '@/data'
import { useDismissable } from '@/composables/useDismissable'
import { visibleDecisionChecks } from '@/lib/checkSeverityRules'
import { checkLabel } from '@/lib/checkLabel'

/**
 * One acceptance decision's green/amber/red stoplight, rendering the
 * `suggestedRollup` the evaluation response states (COMP-656) — the light is
 * the backend's judgement, never recomputed here, so the screen cannot drift
 * from the register's own rule. Renders nothing at all when the response
 * offers no suggestion, which is exactly the decision with no evidence
 * (NL's "Contact person's identity"). Clicking the light opens a popup
 * listing that decision's own evidence.
 *
 * Kept deliberately, and rendered by no screen: the per-decision status this
 * light shows is presented by the review status pill in DecisionPanel instead.
 * Nothing in the running application reaches this component, so a defect found
 * here is latent rather than user-visible — weigh a fix accordingly, and do not
 * file it as a user-facing bug.
 */
const props = defineProps<{ decision: AttributeRequirement }>()

const { t, te } = useI18n()

const ROLLUP_DOT: Record<Rollup, string> = {
  GREEN: 'bg-status-approved',
  ATTENTION: 'bg-status-review',
  WAITING: 'bg-line-strong',
  RED: 'bg-status-rejected',
}

const open = ref(false)
/** The trigger+popup wrapper, so a click on either reads as "inside" to the dismissal composable. */
const lightRef = ref<HTMLElement | null>(null)
useDismissable(open, () => (open.value = false), { panelRef: lightRef })
</script>

<template>
  <span v-if="props.decision.suggestedRollup" ref="lightRef" class="relative inline-flex">
    <button
      type="button"
      data-testid="decision-light"
      :data-rollup="props.decision.suggestedRollup"
      class="h-[11px] w-[11px] shrink-0 cursor-pointer rounded-full border border-black/5"
      :class="ROLLUP_DOT[props.decision.suggestedRollup]"
      :aria-label="props.decision.suggestedRollup"
      @click="open = !open"
    ></button>

    <div
      v-if="open"
      data-testid="decision-light-popup"
      class="absolute right-0 top-[18px] z-10 flex w-[260px] flex-col gap-[8px] rounded-control border border-line bg-white p-3 text-[12.5px] shadow-lg"
      role="dialog"
    >
      <div
        v-for="check in visibleDecisionChecks(props.decision.checks ?? [])"
        :key="check.checkId"
        data-testid="decision-light-check"
        class="flex items-center gap-[8px]"
      >
        <CheckOutcomeIcon :outcome="check.outcome" />
        {{ checkLabel(t, te, check) }}
      </div>
    </div>
  </span>
</template>
