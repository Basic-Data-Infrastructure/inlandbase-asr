import { describe, expect, it, vi } from 'vitest'

import {
  enteredValue,
  fieldMessageId,
  fieldVerdict,
  focusFieldControl,
  focusFirstProblem,
  MISSING_FIELD_MESSAGE_KEY,
  requiredFieldProblems,
  type RequiredFieldSpec,
} from '@/lib/requiredFieldValidation'
import { registrationFieldSpecs, REGISTRATION_COUNTRIES } from '@/lib/registrationCountries'

/**
 * Pins the shared two-tier validation primitives (COMP-789/790): which fields a
 * form may block its own POST on, how a missing value is told apart from a
 * malformed one, and the order the summary lists them in — the order that
 * decides which problem "the first problem" is.
 */

/**
 * COMP-880: the trim-and-skip-empty rule has one statement, and the two format
 * checks that are reachable without going through {@link fieldVerdict} read it
 * from here rather than restating it.
 */
describe('enteredValue', () => {
  it.each(['', '   ', '\t\n'])('reports %j as nothing entered', (raw) => {
    expect(enteredValue(raw)).toBeUndefined()
  })

  it('returns the value trimmed, so no format rule ever sees the padding', () => {
    expect(enteredValue('  70145679 ')).toBe('70145679')
  })
})

describe('requiredFieldProblems', () => {
  const spec = (over: Partial<RequiredFieldSpec>): RequiredFieldSpec => ({
    name: 'field',
    labelKey: 'label.field',
    value: '',
    ...over,
  })

  it('reports an empty required field as missing', () => {
    const problems = requiredFieldProblems([spec({ name: 'legalName', value: '   ' })])

    expect(problems).toEqual([
      {
        name: 'legalName',
        kind: 'missing',
        labelKey: 'label.field',
        message: { key: MISSING_FIELD_MESSAGE_KEY },
      },
    ])
  })

  it('reports a filled but malformed field as malformed, carrying the field own message', () => {
    const problems = requiredFieldProblems([
      spec({
        name: 'kvkNumber',
        value: '123',
        formatError: () => ({ key: 'public.register.errors.kvkNumber' }),
      }),
    ])

    expect(problems).toEqual([
      {
        name: 'kvkNumber',
        kind: 'malformed',
        labelKey: 'label.field',
        message: { key: 'public.register.errors.kvkNumber' },
      },
    ])
  })

  it('never runs the format check on an empty value — empty is missing, not malformed', () => {
    const problems = requiredFieldProblems([
      spec({ value: '', formatError: () => ({ key: 'never.reached' }) }),
    ])

    expect(problems.map((problem) => problem.kind)).toEqual(['missing'])
  })

  it('keeps message parameters, so a cap can name its own limit', () => {
    const problems = requiredFieldProblems([
      spec({
        value: 'far too long',
        formatError: () => ({ key: 'common.errors.legalNameTooLong', params: { max: 127 } }),
      }),
    ])

    expect(problems[0].message).toEqual({
      key: 'common.errors.legalNameTooLong',
      params: { max: 127 },
    })
  })

  it('lists problems in the order the fields were given, so the first problem is well defined', () => {
    const problems = requiredFieldProblems([
      spec({ name: 'legalName', value: 'Acme B.V.' }),
      spec({ name: 'kvkNumber', value: '' }),
      spec({ name: 'applicantEmail', value: '' }),
    ])

    expect(problems.map((problem) => problem.name)).toEqual(['kvkNumber', 'applicantEmail'])
  })

  it('yields no problems for a fully valid form', () => {
    const problems = requiredFieldProblems([
      spec({ name: 'legalName', value: 'Acme B.V.' }),
      spec({ name: 'kvkNumber', value: '70145679', formatError: () => undefined }),
    ])

    expect(problems).toEqual([])
  })
})

/**
 * What the client holds against one field: `fieldVerdict` applies `enteredValue`
 * for the fields a form submits and turns "nothing entered" into `missing`. Both
 * tiers ask it — the submit summary through `requiredFieldProblems`, and a form's
 * blur handler directly — so neither can hold a different opinion about what
 * "empty" means or what value a format rule is handed.
 */
describe('fieldVerdict', () => {
  const spec = (over: Partial<RequiredFieldSpec>): RequiredFieldSpec => ({
    name: 'field',
    labelKey: 'label.field',
    value: '',
    ...over,
  })

  it('calls a whitespace-only value missing, and never asks the format rule about it', () => {
    const formatError = vi.fn()

    const verdict = fieldVerdict(spec({ value: ' \t ', formatError }))

    expect(verdict).toEqual({ kind: 'missing', message: { key: MISSING_FIELD_MESSAGE_KEY } })
    expect(formatError).not.toHaveBeenCalled()
  })

  it('hands the format rule the trimmed value, never the raw one', () => {
    const formatError = vi.fn().mockReturnValue(undefined)

    fieldVerdict(spec({ value: '  70145679  ', formatError }))

    expect(formatError).toHaveBeenCalledWith('70145679')
  })

  it('reports a non-empty value the format rule rejects as malformed', () => {
    const verdict = fieldVerdict(
      spec({ value: '123', formatError: () => ({ key: 'public.register.errors.kvkNumber' }) }),
    )

    expect(verdict).toEqual({
      kind: 'malformed',
      message: { key: 'public.register.errors.kvkNumber' },
    })
  })

  it('holds nothing against a filled, well-formed field', () => {
    expect(fieldVerdict(spec({ value: 'Acme B.V.' }))).toBeUndefined()
  })
})

describe('registrationFieldSpecs', () => {
  const values = { legalName: '', applicantEmail: '', idValues: {} as Record<string, string> }

  it('requires legal name, the country id fields and the applicant email, in render order', () => {
    const specs = registrationFieldSpecs(REGISTRATION_COUNTRIES.NL, values)

    expect(specs.map((spec) => spec.name)).toEqual(['legalName', 'kvkNumber', 'applicantEmail'])
  })

  it('requires every one of the German register triple, closed-choice field included', () => {
    const specs = registrationFieldSpecs(REGISTRATION_COUNTRIES.DE, values)

    expect(specs.map((spec) => spec.name)).toEqual([
      'legalName',
      'registerCourt',
      'registerType',
      'registerNumber',
      'applicantEmail',
    ])
  })

  it.each([
    ['NL', 'kvkNumber', '1234567', '70145679'],
    ['DE', 'registerNumber', '12a', '12'],
    ['BE', 'enterpriseNumber', '123456789', '0123.456.749'],
  ] as const)(
    '%s blocks a malformed %s and accepts a well-formed one',
    (code, field, malformed, wellFormed) => {
      const config = REGISTRATION_COUNTRIES[code]

      const blocked = requiredFieldProblems(
        registrationFieldSpecs(config, { ...values, idValues: { [field]: malformed } }),
      )
      const accepted = requiredFieldProblems(
        registrationFieldSpecs(config, { ...values, idValues: { [field]: wellFormed } }),
      )

      expect(blocked.find((problem) => problem.name === field)?.kind).toBe('malformed')
      expect(accepted.find((problem) => problem.name === field)).toBeUndefined()
    },
  )

  it('blocks a shape-valid Belgian enterprise number whose mod-97 check digits are wrong', () => {
    // The client mirrors mod-97 itself, so a number that only looks right is caught here
    // rather than surviving to the backend. Shape and check digits are separate gates:
    // this value passes the format regex and fails only on the check digits.
    const specs = registrationFieldSpecs(REGISTRATION_COUNTRIES.BE, {
      ...values,
      idValues: { enterpriseNumber: '0000000000' },
    })

    const problem = requiredFieldProblems(specs).find((p) => p.name === 'enterpriseNumber')
    expect(problem?.kind).toBe('malformed')
    expect(problem?.message.key).toBe('public.register.errors.enterpriseNumberChecksum')
  })

  it('admits any eight digits as a KvK number', () => {
    // Eight digits is the whole gate. '30179544' is a real KvK number that the former
    // mod-11 elfproef rejected, because that check never applied to pre-2008 numbers.
    const specs = registrationFieldSpecs(REGISTRATION_COUNTRIES.NL, {
      ...values,
      idValues: { kvkNumber: '30179544' },
    })

    expect(requiredFieldProblems(specs).find((p) => p.name === 'kvkNumber')).toBeUndefined()
  })

  it('blocks a legal name over the backend length cap and an email without a domain', () => {
    const specs = registrationFieldSpecs(REGISTRATION_COUNTRIES.NL, {
      legalName: 'A'.repeat(128),
      applicantEmail: 'alice@acme',
      idValues: { kvkNumber: '70145679' },
    })

    const problems = requiredFieldProblems(specs)
    expect(problems.map((problem) => [problem.name, problem.message.key])).toEqual([
      ['legalName', 'common.errors.legalNameTooLong'],
      ['applicantEmail', 'common.errors.emailDomainMissing'],
    ])
  })
})

/**
 * COMP-868: the id-and-focus primitives were reachable only through the register
 * screen's own seams, so a break in either showed up as a puzzling component
 * failure. These pin them where they live.
 */
describe('fieldMessageId', () => {
  it('derives the message element id from the field name, matching what a control points at', () => {
    expect(fieldMessageId('kvkNumber')).toBe('message-kvkNumber')
  })
})

describe('focusFieldControl', () => {
  it('focuses the named control and says it found one', () => {
    document.body.innerHTML = '<form><input data-testid="field-kvkNumber" /></form>'

    expect(focusFieldControl(document.body, 'kvkNumber')).toBe(true)
    expect(document.activeElement?.getAttribute('data-testid')).toBe('field-kvkNumber')
  })

  it('is a no-op that reports failure when the screen renders no such control', () => {
    document.body.innerHTML = '<form><input data-testid="field-kvkNumber" /></form>'

    expect(focusFieldControl(document.body, 'legalName')).toBe(false)
  })

  it('reports failure rather than throwing when there is no root to search', () => {
    expect(focusFieldControl(null, 'kvkNumber')).toBe(false)
  })
})

describe('focusFirstProblem', () => {
  it('focuses the control of the first problem in the list', () => {
    document.body.innerHTML = `
      <form>
        <input data-testid="field-legalName" />
        <input data-testid="field-kvkNumber" />
      </form>`

    focusFirstProblem(document.body, [
      { name: 'kvkNumber', kind: 'missing', labelKey: 'l', message: { key: 'k' } },
      { name: 'legalName', kind: 'missing', labelKey: 'l', message: { key: 'k' } },
    ])

    expect(document.activeElement?.getAttribute('data-testid')).toBe('field-kvkNumber')
  })

  it('does nothing when there is no problem, or no control to focus', () => {
    document.body.innerHTML = '<form><input data-testid="field-legalName" /></form>'

    expect(() => focusFirstProblem(document.body, [])).not.toThrow()
    expect(() =>
      focusFirstProblem(document.body, [
        { name: 'absent', kind: 'missing', labelKey: 'l', message: { key: 'k' } },
      ]),
    ).not.toThrow()
  })
})
