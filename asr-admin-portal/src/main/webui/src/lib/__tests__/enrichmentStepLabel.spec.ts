import { beforeEach, describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'
import {
  awaitingStepText,
  enrichmentFailureReason,
  enrichmentStepLabel,
} from '@basic-data-infrastructure/admin-portal/lib/enrichmentStepLabel.ts'

describe('enrichmentStepLabel', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('resolves the failing step name when it has a mapped label', () => {
    const label = enrichmentStepLabel(i18n.global.t, i18n.global.te, {
      enricher: 'CtnNlSubmissionEnricher',
      failedStep: 'NlKvkEnricher',
    })

    expect(label).toBe('KvK register lookup')
  })

  it('falls back to the enricher label when failedStep is absent (a legacy outcome)', () => {
    const label = enrichmentStepLabel(i18n.global.t, i18n.global.te, {
      enricher: 'NlKvkEnricher',
      failedStep: undefined,
    })

    expect(label).toBe('KvK register lookup')
  })

  it('falls back to the generic unknown label when neither name is mapped', () => {
    const label = enrichmentStepLabel(i18n.global.t, i18n.global.te, {
      enricher: 'SomeFutureEnricher',
      failedStep: 'SomeFutureStep',
    })

    expect(label).toBe('Enrichment step')
  })

  it('never renders the raw class-style name when it is unmapped', () => {
    const label = enrichmentStepLabel(i18n.global.t, i18n.global.te, {
      enricher: 'SomeFutureEnricher',
      failedStep: 'SomeFutureStep',
    })

    expect(label).not.toContain('SomeFutureStep')
    expect(label).not.toContain('SomeFutureEnricher')
  })
})

describe('awaitingStepText', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('names the awaited step by its localized label', () => {
    expect(awaitingStepText(i18n.global.t, i18n.global.te, 'NlKvkEnricher')).toBe('waiting for KvK register lookup')
  })

  it('says a step is not configured for the sentinel instead of naming one', () => {
    expect(awaitingStepText(i18n.global.t, i18n.global.te, 'not-configured')).toBe(
      'no enrichment step is configured for this',
    )
  })

  it('falls back to the generic step label for an unmapped step name', () => {
    expect(awaitingStepText(i18n.global.t, i18n.global.te, 'SomeFutureStep')).toBe('waiting for Enrichment step')
  })

  it('renders nothing when the check awaits no step', () => {
    expect(awaitingStepText(i18n.global.t, i18n.global.te, undefined)).toBeUndefined()
  })
})

describe('enrichmentFailureReason', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  const reasonOf = (failureReason: string, failedStep?: string) =>
    enrichmentFailureReason(i18n.global.t, i18n.global.te, { failureReason, failedStep })

  it('translates a mapped reason code', () => {
    expect(reasonOf('vies-timeout', 'ViesEnricher')).toBe('VIES service timed out; try again later.')
  })

  it('shows a neutral VIES text, not "try again later", for an unmapped VIES code', () => {
    for (const code of ['vies-fault-ip-blocked', 'vies-http-400', 'vies-unexpected-error']) {
      expect(reasonOf(code, 'ViesEnricher')).toBe('The VIES VAT check could not be completed.')
    }
  })

  it('hides a legacy free-text VIES reason behind the neutral VIES text', () => {
    expect(reasonOf('VIES check failed for BE123: IP_BLOCKED', 'ViesEnricher')).toBe(
      'The VIES VAT check could not be completed.',
    )
  })

  it('recognises an unmapped VIES code by its prefix, whatever the step is called', () => {
    expect(reasonOf('vies-fault-ip-blocked', 'RenamedVatStep')).toBe('The VIES VAT check could not be completed.')
  })

  it('hides a legacy VIES reason recorded before failedStep existed', () => {
    expect(
      enrichmentFailureReason(i18n.global.t, i18n.global.te, {
        enricher: 'ViesEnricher',
        failureReason: 'VIES check failed for NL123456789B01: MS_UNAVAILABLE',
      }),
    ).toBe('The VIES VAT check could not be completed.')
  })

  it('names another step\'s unmapped reason generically, even when it mentions VIES', () => {
    expect(reasonOf('KvK lookup failed after VIES', 'NlKvkEnricher')).toBe('This step could not be completed.')
  })

  it('renders the generic text in the reader\'s language for an unknown reason', () => {
    i18n.global.locale.value = 'nl-NL'
    expect(reasonOf('socket closed', 'SomeFutureStep')).toBe('Deze stap kon niet worden uitgevoerd.')
  })
})
