import type { Translate } from '@/lib/evidenceVocabulary'

/**
 * The display name for one FAILED enrichment outcome's step, so the admin
 * review banner shows a name they can read instead of a raw Java class name
 * (`getName()`, class-style).
 *
 * Lookup order: `outcome.failedStep` (the step that actually threw), falling
 * back to `outcome.enricher` (a legacy outcome persisted before `failedStep`
 * existed), falling back to `enrichment.names.unknown` when neither the step
 * nor the enricher has a mapped name.
 */
export function enrichmentStepLabel(
  t: Translate,
  te: (key: string) => boolean,
  outcome: { enricher?: string; failedStep?: string | null },
): string {
  const candidates = [outcome.failedStep, outcome.enricher]
  for (const name of candidates) {
    if (name && te(`enrichment.names.${name}`)) return t(`enrichment.names.${name}`)
  }
  return t('enrichment.names.unknown')
}

/** The VIES step's `getName()`, as recorded in an outcome's `failedStep` (or, on a legacy outcome, `enricher`). */
const VIES_STEP = 'ViesEnricher'

/**
 * The text for one FAILED enrichment outcome's reason, so the admin review
 * banner shows a translated sentence instead of a technical message.
 *
 * Lookup order: the reason as a code under `enrichment.errors` (e.g.
 * `vies-service-busy`), falling back, for a VIES failure that has no mapped
 * code (an HTTP status, an unmapped fault, a legacy free-text reason), to a
 * neutral `enrichment.errors.vies-check-failed` that does not claim a retry
 * will help, falling back to a generic `enrichment.errors.unknown` for any other step (the raw reason is a technical message an admin cannot act on). A VIES
 * failure is recognised by its `vies-` code, so a renamed step still matches,
 * or by the step name when the reason is legacy free text.
 */
export function enrichmentFailureReason(
  t: Translate,
  te: (key: string) => boolean,
  outcome: { enricher?: string; failureReason?: string | null; failedStep?: string | null },
): string {
  const reason = outcome.failureReason ?? ''
  if (reason && te(`enrichment.errors.${reason}`)) return t(`enrichment.errors.${reason}`)
  const viesStep = (outcome.failedStep ?? outcome.enricher) === VIES_STEP
  if (reason.startsWith('vies-') || viesStep) return t('enrichment.errors.vies-check-failed')
  return t('enrichment.errors.unknown')
}

/**
 * The wire value of a check's `awaitingStep` when no enrichment step
 * composed for the request's country produces what the check reads.
 */
export const STEP_NOT_CONFIGURED = 'not-configured'

/**
 * The admin review row's note on a PENDING or MISSING check: "waiting for"
 * the localized name of the step it awaits, a distinct not-configured text
 * for the sentinel, and nothing when the check awaits no step.
 */
export function awaitingStepText(
  t: Translate,
  te: (key: string) => boolean,
  awaitingStep: string | null | undefined,
): string | undefined {
  if (!awaitingStep) return undefined
  if (awaitingStep === STEP_NOT_CONFIGURED) return t('enrichment.stepNotConfigured')
  return t('enrichment.awaitingStep', { step: enrichmentStepLabel(t, te, { failedStep: awaitingStep }) })
}
