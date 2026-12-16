import { beforeEach, describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'
import {
  evidenceFieldLabel,
  evidenceSourceLabel,
  evidenceTypeLabel,
  LEGAL_EVIDENCE_VERDICTS,
  legalEvidenceVerdicts,
} from '@/lib/evidenceVocabulary'
import * as wire from '@/data/mock/wire'

/**
 * The vocabulary is tested against the real i18n catalog (not stubbed t/te),
 * so a missing key in en-GB fails here rather than only in the
 * localeKeyParity gate — this spec is what actually exercises the fallback
 * behaviour the parity gate cannot check.
 */

const ALL_EVIDENCE_TYPES = [
  'KvkCheck',
  'LeiCheck',
  'VatCheck',
  'VatValidation',
  'VatDerivation',
  'DnsVerification',
  'EmailVerification',
  'EHerkenning',
  'EuidDerivation',
  'RegisterExtract',
  'Mandate',
  'RegisterExtractDocument',
  'TermsAndConditionsSignature',
  'OnboardingApproval',
] as const

describe('evidenceTypeLabel', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it.each(ALL_EVIDENCE_TYPES)('resolves a non-empty label for %s', (type) => {
    const label = evidenceTypeLabel(i18n.global.t, i18n.global.te, type, 'self')

    expect(label).toBeTruthy()
    expect(label).not.toBe(type)
  })

  it('falls back to the neutral unknown label for an unmapped type in the participant voice', () => {
    const label = evidenceTypeLabel(i18n.global.t, i18n.global.te, 'SanctionScreening', 'self')

    expect(label).toBe(i18n.global.t('evidence.type.unknown'))
  })

  it('falls back to the neutral unknown label for an undefined type in the participant voice', () => {
    const label = evidenceTypeLabel(i18n.global.t, i18n.global.te, undefined, 'self')

    expect(label).toBe(i18n.global.t('evidence.type.unknown'))
  })

  // The register voice keeps the raw constant: an admin triaging an unmapped
  // type needs to know WHICH type it was, so the neutral phrase that protects a
  // participant from internal names would destroy the only clue on screen.
  it('keeps the raw constant for an unmapped type in the register voice', () => {
    const label = evidenceTypeLabel(i18n.global.t, i18n.global.te, 'SanctionScreening', 'register')

    expect(label).toBe('SanctionScreening')
  })

  it('renders nothing for an undefined type in the register voice', () => {
    const label = evidenceTypeLabel(i18n.global.t, i18n.global.te, undefined, 'register')

    expect(label).toBe('')
  })

  // The widening from a closed Evidence.Type enum to a free-form String
  // changes nothing about the known spellings themselves: every one still
  // resolves to a real, non-fallback label in each shipped locale.
  it.each(['en-GB', 'nl-NL', 'de-DE'] as const)(
    'resolves every known type to a non-fallback label in %s',
    (locale) => {
      i18n.global.locale.value = locale

      for (const type of ALL_EVIDENCE_TYPES) {
        const label = evidenceTypeLabel(i18n.global.t, i18n.global.te, type, 'self')

        expect(label, `${type} in ${locale}`).toBeTruthy()
        expect(label, `${type} in ${locale}`).not.toBe(type)
        expect(label, `${type} in ${locale}`).not.toBe(i18n.global.t('evidence.type.unknown'))
      }
    },
  )
})

// The admin portal reads an applicant-uploaded register extract in the register
// voice: a raw `RegisterExtractDocument` constant there would read as an
// unmapped type rather than as the document the admin has to approve.
it.each(['en-GB', 'nl-NL', 'de-DE'] as const)(
  'labels an uploaded register extract for the admin in %s',
  (locale) => {
    i18n.global.locale.value = locale

    const label = evidenceTypeLabel(
      i18n.global.t,
      i18n.global.te,
      'RegisterExtractDocument',
      'register',
    )

    expect(label).toBeTruthy()
    expect(label).not.toBe('RegisterExtractDocument')
    expect(label).not.toBe(i18n.global.t('evidence.type.RegisterExtract'))
  },
)

describe('evidenceSourceLabel', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('reads in register voice by default', () => {
    expect(evidenceSourceLabel(i18n.global.t, 'ByParticipant', 'register')).toBe(
      'Provided by participant',
    )
  })

  it('forks to the self voice for the participant\'s own page', () => {
    expect(evidenceSourceLabel(i18n.global.t, 'ByParticipant', 'self')).toBe('Provided by you')
  })

  // PO ruling 2026-10-22: a non-admin reader learns that an admin added the
  // evidence, never which admin, in the same words the admin portal uses.
  it.each([
    ['en-GB', 'Added by admin'],
    ['nl-NL', 'Toegevoegd door beheerder'],
    ['de-DE', 'Vom Administrator hinzugefügt'],
  ])('reads an admin\'s evidence on the participant\'s own page in %s as "%s"', (locale, label) => {
    i18n.global.locale.value = locale as typeof i18n.global.locale.value
    expect(evidenceSourceLabel(i18n.global.t, 'ByAdmin', 'self')).toBe(label)
  })

  it('returns empty for an undefined source rather than a raw key', () => {
    expect(evidenceSourceLabel(i18n.global.t, undefined, 'self')).toBe('')
  })
})

describe('LEGAL_EVIDENCE_VERDICTS', () => {
  it('offers approve and reject from Pending, mirroring EvidenceLifecycle', () => {
    expect(LEGAL_EVIDENCE_VERDICTS.Pending).toEqual(['approve', 'reject'])
  })

  it('offers only expire from Approved', () => {
    expect(LEGAL_EVIDENCE_VERDICTS.Approved).toEqual(['expire'])
  })

  it.each(['Rejected', 'Expired'] as const)('offers no verdict from the terminal %s', (status) => {
    expect(LEGAL_EVIDENCE_VERDICTS[status]).toEqual([])
  })
})

describe('legalEvidenceVerdicts', () => {
  it('offers approve and reject on a Pending T&C signature, read off the evidence status', () => {
    expect(
      legalEvidenceVerdicts(wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'e1', type: 'TermsAndConditionsSignature', validationStatus: 'Pending' })),
    ).toEqual(['approve', 'reject'])
  })

  it.each(['Approved', 'Rejected', 'Expired'] as const)('offers no verdict on a %s T&C signature', (status) => {
    expect(
      legalEvidenceVerdicts(wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'e1', type: 'TermsAndConditionsSignature', validationStatus: status })),
    ).toEqual([])
  })

  it('offers expire on any other Approved evidence', () => {
    expect(legalEvidenceVerdicts(wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'e1', type: 'RegisterExtract', validationStatus: 'Approved' }))).toEqual([
      'expire',
    ])
  })

  it('offers no verdict on a superseded row', () => {
    const superseded = wire.evidence({
      id: 'e1',
      type: 'RegisterExtract',
      validationStatus: 'Pending',
      source: 'Automatic',
      createdAt: '2025-12-01T00:00:00Z',
      supersededAt: '2026-01-01T00:00:00Z',
    })
    expect(legalEvidenceVerdicts(superseded)).toEqual([])
  })
})

describe('evidenceFieldLabel', () => {
  const CHECK_MODAL = 'details.evidenceModal.field'
  const DETAILS_MODAL = 'evidenceDetails.fields'
  const label = (namespace: string, field: string) =>
    evidenceFieldLabel(i18n.global.t, i18n.global.te, namespace, field)

  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('resolves a field the catalog knows, in the reader\'s language, under either namespace', () => {
    expect(label(CHECK_MODAL, 'registrationNumber')).toBe('Registration number')
    expect(label(DETAILS_MODAL, 'registrationNumber')).toBe('Registration number')
    i18n.global.locale.value = 'nl-NL'
    expect(label(CHECK_MODAL, 'registrationNumber')).toBe('Registratienummer')
    expect(label(DETAILS_MODAL, 'registrationNumber')).toBe('Registratienummer')
  })

  it('words the same field per namespace', () => {
    i18n.global.locale.value = 'nl-NL'
    expect(label(CHECK_MODAL, 'registrationEndDate')).toBe('Einddatum registratie')
    expect(label(DETAILS_MODAL, 'registrationEndDate')).toBe('Datum einde')
  })

  it('humanizes a field no catalog names, under either namespace', () => {
    expect(label(CHECK_MODAL, 'pluginSpecificField')).toBe('Plugin Specific Field')
    expect(label(DETAILS_MODAL, 'pluginSpecificField')).toBe('Plugin Specific Field')
  })
})
