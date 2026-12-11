import { afterEach, describe, expect, it } from 'vitest'

import { ACTIVITY_KIND, activityDot, activityLabel, activityVerdictReason } from '@/lib/activityPresentation'
import { i18n } from '@/i18n'

// Once these kinds are added, the fallback expectations move to a kind that is still unknown.
describe('activityPresentation', () => {
  const t = (key: string) => key
  /** A stand-in for the shared `details.activity.withReason` message: "<label>: <reason>". */
  const joined = (key: string, params?: Record<string, unknown>) =>
    key === 'details.activity.withReason' ? `${params?.label}: ${params?.reason}` : undefined
  const initialLocale = i18n.global.locale.value

  afterEach(() => {
    i18n.global.locale.value = initialLocale
  })

  it('labels an unrecognised backend kind through the generic unknown key', () => {
    expect(activityLabel(t, { kind: 'future-kind', reason: 'something' }))
      .toBe('details.activity.kind.unknown')
  })

  it('gives an unrecognised backend kind the neutral feed dot rather than none', () => {
    expect(activityDot({ kind: 'future-kind' })).toBe('bg-line-strong')
  })

  it('still names the kinds it does recognise, including the new decision kinds', () => {
    expect(activityLabel(t, { kind: 'approved', reason: undefined })).toBe('details.activity.kind.approved')
    expect(activityDot({ kind: 'approved' })).toBe('bg-status-approved')

    expect(activityLabel(t, { kind: 'decision-verified', reason: undefined }))
      .toBe('details.activity.kind.decisionVerified')
    expect(activityDot({ kind: 'decision-verified' })).toBe('bg-status-approved')
  })

  it('translates the decision reason if a translation exists', () => {
    const mockT = (key: string, params?: Record<string, unknown>) => {
      if (key === 'onboarding.evaluation.decision.terms-and-conditions-accepted') return 'Terms & conditions signed'
      return joined(key, params) ?? key
    }

    expect(activityLabel(mockT, { kind: 'decision-verified', reason: 'terms-and-conditions-accepted' }))
      .toBe('details.activity.kind.decisionVerified: Terms & conditions signed')
  })

  // The audit trail is append-only, so answers recorded before the signing-authority decision was folded into
  // terms-and-conditions-accepted still carry the old id. With no message left for it, the label falls back to the id.
  it('renders a legacy authorized-to-sign decision entry with the real en-GB messages', () => {
    i18n.global.locale.value = 'en-GB'
    const t = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(activityLabel(t, { kind: 'decision-verified', reason: 'authorized-to-sign' }))
      .toBe('Decision verified: authorized-to-sign')
  })

  it('renders a terms-and-conditions-accepted decision entry under its label', () => {
    i18n.global.locale.value = 'en-GB'
    const t = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(activityLabel(t, { kind: 'decision-rejected', reason: 'terms-and-conditions-accepted' }))
      .toBe('Decision rejected: Terms & conditions signed')
  })

  it('shows the override reason on a decision answered against its advice', () => {
    const mockT = (key: string, params?: Record<string, unknown>) =>
      params ? `${key}(${Object.entries(params).map(([name, value]) => `${name}=${value}`).join(', ')})` : key

    expect(
      activityLabel(mockT, {
        kind: 'decision-verified',
        reason: 'terms-and-conditions-accepted',
        overrideReason: 'Checked the deed by hand',
      }),
    ).toBe(
      'details.activity.overridden(label=details.activity.withReason(label=details.activity.kind.decisionVerified, ' +
        'reason=terms-and-conditions-accepted), overrideReason=Checked the deed by hand)',
    )
  })

  it('labels a decision without an override reason as before', () => {
    const mockT = (key: string, params?: Record<string, unknown>) => joined(key, params) ?? key

    expect(activityLabel(mockT, { kind: 'decision-rejected', reason: 'terms-and-conditions-accepted' }))
      .toBe('details.activity.kind.decisionRejected: terms-and-conditions-accepted')
  })

  it('translates the reminder reason if a translation exists', () => {
    const mockT = (key: string, params?: Record<string, unknown>) => {
      if (key === 'details.activity.reminderType.activate-account') return 'Account activation'
      return joined(key, params) ?? key
    }

    expect(activityLabel(mockT, { kind: 'reminder-sent', reason: 'activate-account' }))
      .toBe('details.activity.kind.reminderSent: Account activation')
  })

  // A legacy reminder (`{}` payload) carries no reminder type, and a status event may carry no note. The label must
  // not end in an empty colon ("Reminder sent: ").
  it.each([
    ['reminder-sent', 'Reminder sent'],
    ['approved', 'Approved'],
    ['declined', 'Declined'],
    ['sent-back', 'Sent back'],
    ['flagged', 'Flagged'],
    ['unflagged', 'Unflagged'],
    ['note-added', 'Note added'],
    ['decision-verified', 'Decision verified'],
    ['decision-rejected', 'Decision rejected'],
    ['identifier-verified', 'Identifier verified'],
    ['identifier-rejected', 'Identifier rejected'],
  ])('renders %s without a reason as "%s", with no trailing colon', (kind, expected) => {
    i18n.global.locale.value = 'en-GB'
    const real = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(activityLabel(real, { kind, reason: undefined })).toBe(expected)
    expect(activityLabel(real, { kind, reason: null as unknown as undefined })).toBe(expected)
    expect(activityLabel(real, { kind, reason: '' })).toBe(expected)
    expect(activityLabel(real, { kind, reason: '  ' })).toBe(expected)
  })

  it('keeps the reason after the colon when there is one', () => {
    i18n.global.locale.value = 'en-GB'
    const real = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(activityLabel(real, { kind: 'approved', reason: 'All checks passed' })).toBe('Approved: All checks passed')
    expect(activityLabel(real, { kind: 'reminder-sent', reason: 'activate-account' }))
      .toBe('Reminder sent: Account activation')
  })

  // The reason is joined on by one shared message; a kind label that still carried `{reason}` would show it twice,
  // or as an empty colon when there is none.
  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)('%s keeps the reason out of every kind label and joins it once', (locale) => {
    const message = i18n.global.getLocaleMessage(locale) as {
      details: { activity: { withReason: string; kind: Record<string, string> } }
    }
    expect(message.details.activity.withReason).toContain('{label}')
    expect(message.details.activity.withReason).toContain('{reason}')
    for (const { key } of Object.values(ACTIVITY_KIND)) {
      expect(message.details.activity.kind[key.split('.').pop()!]).not.toContain('{reason}')
    }
  })

  it('labels an applicant document upload and replacement under their own kinds', () => {
    expect(activityLabel(t, { kind: 'evidence-uploaded', reason: undefined }))
      .toBe('details.activity.kind.evidenceUploaded')
    expect(activityLabel(t, { kind: 'evidence-replaced', reason: undefined }))
      .toBe('details.activity.kind.evidenceReplaced')
    expect(activityDot({ kind: 'evidence-uploaded' })).toBe('bg-accent')
  })

  it('renders the upload and replacement kinds with their file name in real en-GB messages', () => {
    i18n.global.locale.value = 'en-GB'
    const real = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(activityLabel(real, { kind: 'evidence-uploaded', reason: undefined, fileName: 'kvk-extract.pdf' }))
      .toBe('Evidence item uploaded: kvk-extract.pdf')
    expect(activityLabel(real, { kind: 'evidence-replaced', reason: undefined, fileName: 'kvk-extract-2.pdf' }))
      .toBe('Evidence item replaced: kvk-extract-2.pdf')
  })

  it('renders a document-viewed entry with the file name and the read count, leaving the reader to the shared actor line', () => {
    i18n.global.locale.value = 'en-GB'
    const real = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(
      activityLabel(real, {
        kind: 'document-viewed',
        reason: undefined,
        fileName: 'mandate.pdf',
        readCount: 3,
      }),
    ).toBe('Document read: mandate.pdf (3x)')
    expect(activityDot({ kind: 'document-viewed' })).toBe('bg-ink-faint')
  })

  it.each([
    ['en-GB', 'Identifier verified: EUID DED2601V.HRB12345', 'Identifier rejected: EUID DED2601V.HRB12345'],
    ['nl-NL', 'Identificatienummer geverifieerd: EUID DED2601V.HRB12345', 'Identificatienummer afgewezen: EUID DED2601V.HRB12345'],
    ['de-DE', 'Kennung verifiziert: EUID DED2601V.HRB12345', 'Kennung abgelehnt: EUID DED2601V.HRB12345'],
  ] as const)('renders identifier verdicts with scheme and value in %s', (locale, verified, rejected) => {
    i18n.global.locale.value = locale
    const real = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})
    const reason = 'EUID DED2601V.HRB12345'

    expect(activityLabel(real, { kind: 'identifier-verified', reason })).toBe(verified)
    expect(activityLabel(real, { kind: 'identifier-rejected', reason })).toBe(rejected)
    expect(activityLabel(real, { kind: 'identifier-verified', reason })).not.toBe(
      real('details.activity.kind.unknown'),
    )
  })

  it('gives identifier verdicts the approved and rejected dots', () => {
    expect(activityDot({ kind: 'identifier-verified' })).toBe('bg-status-approved')
    expect(activityDot({ kind: 'identifier-rejected' })).toBe('bg-status-rejected')
  })

  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)(
    'documentViewed in %s uses exactly the placeholders activityLabel passes',
    (locale) => {
      const message = i18n.global.getLocaleMessage(locale) as {
        details: { activity: { kind: { documentViewed: string } } }
      }
      const placeholders = [...message.details.activity.kind.documentViewed.matchAll(/\{(\w+)\}/g)]
        .map((m) => m[1])
        .sort()
      let passed: string[] = []
      activityLabel(
        (_key, params) => {
          passed = Object.keys(params ?? {}).sort()
          return ''
        },
        { kind: 'document-viewed', reason: undefined },
      )
      expect(placeholders).toEqual(passed)
      expect(placeholders).toEqual(['count', 'fileName'])
    },
  )

  it('renders both eHerkenning step-up kinds with their real en-GB text and dot', () => {
    i18n.global.locale.value = 'en-GB'
    const real = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(activityLabel(real, { kind: 'eherkenning-verified', reason: undefined })).toBe('eHerkenning: verified')
    expect(activityLabel(real, { kind: 'eherkenning-mismatch', reason: undefined })).toBe('eHerkenning: KvK mismatch')
    expect(activityDot({ kind: 'eherkenning-verified' })).toBe('bg-status-approved')
    expect(activityDot({ kind: 'eherkenning-mismatch' })).toBe('bg-status-rejected')
  })

  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)('%s defines both eHerkenning step-up keys', (locale) => {
    const message = i18n.global.getLocaleMessage(locale) as {
      details: { activity: { kind: Record<string, string> } }
    }
    expect(message.details.activity.kind.eherkenningVerified).toBeTruthy()
    expect(message.details.activity.kind.eherkenningMismatch).toBeTruthy()
  })

  // The backend now emits `unknown` for a payload it cannot classify; it must read as a label, not a raw key.
  it('renders the backend unknown kind under its real en-GB label, not the raw key', () => {
    i18n.global.locale.value = 'en-GB'
    const real = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {})

    expect(activityLabel(real, { kind: 'unknown', reason: undefined })).toBe('Activity recorded')
    expect(activityLabel(real, { kind: 'unknown', reason: undefined })).not.toBe('details.activity.kind.unknown')
    expect(activityDot({ kind: 'unknown' })).toBe('bg-line-strong')
  })

  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)('%s defines details.activity.kind.unknown', (locale) => {
    const message = i18n.global.getLocaleMessage(locale) as {
      details: { activity: { kind: Record<string, string> } }
    }
    expect(message.details.activity.kind.unknown).toBeTruthy()
  })

  it('has no future-kind entry yet — the premise of the fallback assertions above', () => {
    expect(ACTIVITY_KIND['future-kind']).toBeUndefined()
  })
})

describe('activityVerdictReason', () => {
  const initialLocale = i18n.global.locale.value

  afterEach(() => {
    i18n.global.locale.value = initialLocale
  })

  it.each([
    ['en-GB', 'Reason: Matches the extract'],
    ['nl-NL', 'Reden: Matches the extract'],
  ] as const)('puts the reason under the event in %s', (locale, expected) => {
    i18n.global.locale.value = locale
    expect(activityVerdictReason((key, params) => i18n.global.t(key, params ?? {}), { verdictReason: 'Matches the extract' })).toBe(
      expected,
    )
  })

  it('shows nothing for an event without a reason', () => {
    expect(activityVerdictReason((key) => key, {})).toBeUndefined()
  })

  it('shows nothing when the reason is the override reason the label already carries', () => {
    expect(
      activityVerdictReason((key) => key, { verdictReason: 'Known branch', overrideReason: 'Known branch' }),
    ).toBeUndefined()
  })
})
