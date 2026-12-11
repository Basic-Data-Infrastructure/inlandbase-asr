import { describe, expect, it } from 'vitest'

import {
  submitBlockerPresentation,
  withoutRedundantBlockers,
} from '@basic-data-infrastructure/participant-portal/lib/submitBlockers.ts'

/**
 * The lookup behind the wizard's named submit-blocker banner, consuming the
 * refusal's `errors[]`. A recognised blocker resolves to its own
 * translation key so the entry is localized; an unrecognised one must still
 * render something — the server's own default message — rather than a blank
 * line or a raw translation key.
 *
 * A blocker carries two identifiers of differing precision: messageKey names
 * field *and* constraint, checkId names only the field. messageKey wins where
 * both are known, so two constraints on one field can say different things.
 */
describe('submitBlockerPresentation', () => {
  it('maps the registered-address check to its translation key and a deep link to wizard step 1', () => {
    const presentation = submitBlockerPresentation({
      checkId: 'address.line1-present',
      message: 'A registered office address line is required.',
    })

    expect(presentation.translationKey).toBe('applicant.apply.blockers.checks.addressLine1Present')
    expect(presentation.step).toBe(1)
  })

  it('maps a known non-address check to its own translation key with no deep link', () => {
    const presentation = submitBlockerPresentation({
      checkId: 'identifier.present',
      message: 'A register identifier is required.',
    })

    expect(presentation.translationKey).toBe('applicant.apply.blockers.checks.identifierPresent')
    expect(presentation.step).toBeUndefined()
  })

  it('maps the alias-scheme check to its own translation key with no deep link, as identifier.present', () => {
    const presentation = submitBlockerPresentation({
      checkId: 'identifier.alias-scheme',
      message: 'Valid registration number for the intake country',
    })

    expect(presentation.translationKey).toBe('applicant.apply.blockers.checks.aliasScheme')
    expect(presentation.fallbackMessage).toBeUndefined()
    expect(presentation.step).toBeUndefined()
  })

  it('falls back to the server-supplied default message for an unrecognised checkId', () => {
    const presentation = submitBlockerPresentation({
      checkId: 'some.future-check',
      message: 'Something new asr-service added is missing.',
    })

    expect(presentation.translationKey).toBeUndefined()
    expect(presentation.fallbackMessage).toBe('Something new asr-service added is missing.')
    expect(presentation.step).toBeUndefined()
  })

  // A validation 400 names bare DTO properties rather than dotted check ids;
  // both come through errors[].field and resolve through the same map.
  it.each([
    ['legalName', 'applicant.apply.blockers.checks.legalName'],
    ['applicantName', 'applicant.apply.blockers.checks.applicantName'],
    ['addressLine1', 'applicant.apply.blockers.checks.addressLine1Present'],
  ])('resolves the edit-payload field %s to its own message on Step 1', (field, translationKey) => {
    const presentation = submitBlockerPresentation({ checkId: field, message: 'must not be blank' })

    expect(presentation.translationKey).toBe(translationKey)
    expect(presentation.fallbackMessage).toBeUndefined()
    expect(presentation.step).toBe(1)
  })

  // The reason messageKey is preferred: both violations name the field
  // legalName, so keying on checkId alone would tell an applicant whose name is
  // merely too long that it is missing.
  it.each([
    ['onboarding.validation.legalName.notBlank', 'applicant.apply.blockers.checks.legalName'],
    ['onboarding.validation.legalName.size', 'applicant.apply.blockers.checks.legalNameTooLong'],
  ])('distinguishes the %s constraint on one and the same field', (messageKey, translationKey) => {
    const presentation = submitBlockerPresentation({
      checkId: 'legalName',
      messageKey,
      message: 'from the register',
    })

    expect(presentation.translationKey).toBe(translationKey)
    expect(presentation.step).toBe(1)
  })

  it('maps a website refused for its scheme to its own sentence, deep-linked to step 1', () => {
    const presentation = submitBlockerPresentation({
      checkId: 'website',
      messageKey: 'onboarding.validation.website.url',
      message: 'must be a web address such as www.example.com or https://example.com',
    })

    expect(presentation).toEqual({
      translationKey: 'applicant.apply.blockers.checks.websiteUrl',
      step: 1,
      field: 'website',
    })
  })

  it('falls back to the checkId when the messageKey is one this build has no sentence for', () => {
    const presentation = submitBlockerPresentation({
      checkId: 'legalName',
      messageKey: 'onboarding.validation.legalName.someFutureConstraint',
      message: 'from the register',
    })

    expect(presentation.translationKey).toBe('applicant.apply.blockers.checks.legalName')
    expect(presentation.fallbackMessage).toBeUndefined()
  })

  it('falls back to the server message when neither identifier is recognised', () => {
    const presentation = submitBlockerPresentation({
      checkId: 'some.future-check',
      messageKey: 'onboarding.validation.someFutureField.notBlank',
      message: 'Something new asr-service added is missing.',
    })

    expect(presentation.translationKey).toBeUndefined()
    expect(presentation.fallbackMessage).toBe('Something new asr-service added is missing.')
  })
})

/**
 * A request with no identifier at all fails identifier.present and
 * identifier.alias-scheme for one cause; the banner names it once.
 */
describe('withoutRedundantBlockers', () => {
  it('drops alias-scheme while identifier.present is also named', () => {
    const shown = withoutRedundantBlockers([
      { checkId: 'identifier.present' },
      { checkId: 'address.line1-present' },
      { checkId: 'identifier.alias-scheme' },
    ])

    expect(shown.map((blocker) => blocker.checkId)).toEqual(['identifier.present', 'address.line1-present'])
  })

  it('keeps alias-scheme when it is the only identifier blocker, as for a duplicate number', () => {
    const shown = withoutRedundantBlockers([{ checkId: 'identifier.alias-scheme' }, { checkId: 'terms.signed' }])

    expect(shown.map((blocker) => blocker.checkId)).toEqual(['identifier.alias-scheme', 'terms.signed'])
  })
})
describe('the form field a blocker names', () => {
  const field = (checkId: string, messageKey?: string) =>
    submitBlockerPresentation({ checkId, messageKey, message: 'x' }).field

  it.each([
    ['legalName', undefined, 'legalName'],
    ['x', 'onboarding.validation.legalName.size', 'legalName'],
    ['applicantName', undefined, 'representativeName'],
    ['x', 'onboarding.validation.website.url', 'website'],
    ['address.line1-present', undefined, 'address'],
    ['addressLine1', undefined, 'address'],
    ['identifier.present', undefined, 'identifier'],
    ['identifier.alias-scheme', undefined, 'identifier'],
    ['terms.signed', undefined, 'termsAccepted'],
  ])('%s / %s names %s', (checkId, messageKey, expected) => {
    expect(field(checkId, messageKey)).toBe(expected)
  })

  it('is absent for a check about no form field and for an unrecognised blocker', () => {
    expect(field('verification.on-file')).toBeUndefined()
    expect(field('some.future-check')).toBeUndefined()
  })
})
