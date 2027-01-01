import { beforeEach, describe, expect, it } from 'vitest'

import { formatDate } from '@/lib/format'
import { evidenceTypeLabel } from '@/lib/evidenceVocabulary'
import { i18n } from '@/i18n'
import { PARTICIPANT_PROFILE_FIXTURE } from '@/data/mock/participantFixtures'
import {
  attentionCount,
  basicsSections,
  contactRows,
  documentRows,
  evidenceRows,
  hasDocument,
  identifierRows,
  identifierValue,
  oldestEvidenceDate,
} from '@/views/participant/profileRows'
import * as wire from '@/data/mock/wire'

const { t, te } = i18n.global

describe('profileRows — the shared row-list shape', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it('basicsSections groups organisation-details fields into General/Address/Other', () => {
    const sections = basicsSections(t, 'en-GB', PARTICIPANT_PROFILE_FIXTURE)

    expect(sections.map((s) => s.key)).toEqual(['general', 'address', 'other'])

    const rows = sections.flatMap((s) => s.rows)
    expect(rows.find((r) => r.key === 'legalName')?.value).toBe('North Sea Logistics B.V.')
    expect(rows.find((r) => r.key === 'website')?.value).toBe('https://northsea.nl')
    expect(rows.every((r) => typeof r.label === 'string' && r.label.length > 0)).toBe(true)

    const generalKeys = sections[0].rows.map((r) => r.key)
    expect(generalKeys).toEqual(['legalName', 'registrationNumber', 'participantId', 'status'])
    const addressKeys = sections[1].rows.map((r) => r.key)
    expect(addressKeys).toEqual(['street', 'houseNumber', 'addition', 'postalCode', 'city', 'country'])
    expect(sections[2].rows.map((r) => r.key)).toEqual(['website'])
  })

  it('basicsSections names the NL registration number "KvK number" and carries the identifier value', () => {
    const general = basicsSections(t, 'en-GB', PARTICIPANT_PROFILE_FIXTURE)[0]

    const row = general.rows.find((r) => r.key === 'registrationNumber')
    expect(row?.label).toBe('KvK number')
    expect(row?.value).toBe('54888085')
  })

  it('basicsSections shows an Active participant since the stored admission date, not an evidence date', () => {
    const general = basicsSections(t, 'en-GB', PARTICIPANT_PROFILE_FIXTURE)[0]
    const approval = PARTICIPANT_PROFILE_FIXTURE.identifiers![0].evidence!.find((e) => e.type === 'OnboardingApproval')!
    const admitted = formatDate(PARTICIPANT_PROFILE_FIXTURE.admittedAt!, 'en-GB')

    // The fixture gives the two different values, so reading the evidence would show the wrong date.
    expect(admitted).not.toBe(formatDate(approval.createdAt!, 'en-GB'))
    const row = general.rows.find((r) => r.key === 'status')
    expect(row?.label).toBe('Status')
    expect(row?.value).toBe(`Active participant since ${admitted}`)
  })

  it('basicsSections shows the bare status when the profile has no admission date', () => {
    const withoutAdmission = { ...PARTICIPANT_PROFILE_FIXTURE, admittedAt: null }

    const row = basicsSections(t, 'en-GB', withoutAdmission)[0].rows.find((r) => r.key === 'status')
    expect(row?.value).toBe('Active participant')
  })

  it('basicsSections adds no registration-number row for a country without a single registry number', () => {
    const german = {
      ...PARTICIPANT_PROFILE_FIXTURE,
      legalEntity: { ...PARTICIPANT_PROFILE_FIXTURE.legalEntity, countryCode: 'DE' },
    }

    const keys = basicsSections(t, 'en-GB', german)[0].rows.map((r) => r.key)
    expect(keys).not.toContain('registrationNumber')
  })

  it('identifierRows gives an NL KvK identifier its scheme name and description', () => {
    const [kvk, lei] = identifierRows(t, PARTICIPANT_PROFILE_FIXTURE.identifiers ?? [])

    expect(kvk.value).toBe('54888085')
    expect(kvk.schemeName).toBe('KvK-nummer')
    expect(kvk.description).toBe('Chamber of Commerce number, Netherlands')
    expect(lei.schemeName).toBe('LEI')
    expect(lei.description).toBe('Legal Entity Identifier')
  })

  it('identifierRows leaves an unknown scheme without a description rather than inventing one', () => {
    const [row] = identifierRows(t, [wire.participantIdentifier({ id: 'x', identifierUri: 'urn:other:scheme:123', validationStatus: 'Pending' })])

    expect(row.value).toBe('123')
    expect(row.description).toBeUndefined()
  })

  it('contactRows produces one row per contact, empty for an empty collection', () => {
    expect(contactRows(t, [])).toEqual([])
    expect(contactRows(t, PARTICIPANT_PROFILE_FIXTURE.contacts ?? [])).toHaveLength(3)
  })

  // D1 is "the self-view shows EVERYTHING", so a contact recorded only as a
  // free-form line must not render as a blank row.
  it('contactRows includes a contact whose only recorded detail is the free-form line', () => {
    const rows = contactRows(t, [wire.contact({ contactType: 'Other', otherContact: 'Ask at the port office' })])

    expect(rows[0].value).toBe('Ask at the port office')
  })

  it('evidenceRows flattens identifier + T&C evidence, one row per piece of evidence', () => {
    const rows = evidenceRows(t, te, PARTICIPANT_PROFILE_FIXTURE)

    // 3 (first identifier) + 3 (second identifier) + 1 (terms) = 7
    expect(rows).toHaveLength(7)
    expect(rows.every((row) => row.status)).toBe(true)
  })

  it('an unmapped evidence type renders the neutral unknown label, not the raw constant', () => {
    const rows = evidenceRows(t, te, PARTICIPANT_PROFILE_FIXTURE)

    const unmapped = rows.find((row) => row.reason === undefined && row.status === 'Pending')
    expect(unmapped?.typeLabel).toBe(t('evidence.type.unknown'))
    expect(unmapped?.typeLabel).not.toContain('SanctionScreening')
  })

  function profileWithReason(reason: string, reasonCode?: string) {
    return {
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: [
        wire.participantIdentifier({
          id: 'id-test',
          identifierUri: 'urn:iso6523:0106:12345678',
          validationStatus: 'Rejected',
          evidence: [
            wire.evidence({
              id: 'ev-test',
              type: 'RegisterExtract',
              validationStatus: 'Rejected',
              source: 'Automatic',
              createdAt: '2026-07-01T09:00:00Z',
              reason,
              reasonCode: reasonCode ?? null,
            }),
          ],
        }),
      ],
    }
  }

  it('translates an evidence row\'s reason code', () => {
    const rows = evidenceRows(t, te, profileWithReason('Number rejected as invalid by the register', 'RejectedByRegister'))
    expect(rows[0]!.reason).toBe('Number rejected as invalid by the register')
  })

  it('shows a free-text reason verbatim, even when it reads like a message key', () => {
    const rows = evidenceRows(t, te, profileWithReason('evidence.type.KvkCheck'))
    expect(rows[0]!.reason).toBe('evidence.type.KvkCheck')
  })

  it('oldestEvidenceDate is the MINIMUM updatedAt, not the maximum', () => {
    const rows = evidenceRows(t, te, PARTICIPANT_PROFILE_FIXTURE)

    const oldest = oldestEvidenceDate(rows)
    const allDates = rows.map((row) => row.updatedAt).sort()
    expect(oldest).toBe(allDates[0])
    // The fixture deliberately carries a newer row (the lapsed LEI check) so a
    // max-instead-of-min slip is caught here.
    expect(oldest).not.toBe(allDates[allDates.length - 1])
  })

  it('attentionCount counts unverified identifiers and terms on the profile', () => {
    // PARTICIPANT_PROFILE_FIXTURE has KvK (Verified) + LEI (Rejected) + T&C (Verified) = 1
    expect(attentionCount(PARTICIPANT_PROFILE_FIXTURE)).toBe(1)
  })

  it('attentionCount returns 0 when all identifiers and terms are Verified', () => {
    const allVerified = {
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: (PARTICIPANT_PROFILE_FIXTURE.identifiers ?? []).map((id) => ({
        ...id,
        validationStatus: 'Verified' as const,
      })),
      termsAndConditions: {
        ...PARTICIPANT_PROFILE_FIXTURE.termsAndConditions!,
        validationStatus: 'Verified' as const,
      },
    }
    expect(attentionCount(allVerified)).toBe(0)
  })

  it('attentionCount counts pending or rejected terms and conditions', () => {
    const pendingTerms = {
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: [
        { ...PARTICIPANT_PROFILE_FIXTURE.identifiers![0], validationStatus: 'Verified' as const },
      ],
      termsAndConditions: {
        ...PARTICIPANT_PROFILE_FIXTURE.termsAndConditions!,
        validationStatus: 'Pending' as const,
      },
    }
    expect(attentionCount(pendingTerms)).toBe(1)
  })

  it('identifierValue takes the human part of the URI, after the last colon', () => {
    const [first] = PARTICIPANT_PROFILE_FIXTURE.identifiers ?? []
    expect(identifierValue(first)).toBe('54888085')
  })

  it('documentRows folds the identifiers Document evidence and the T&C evidence into one list, identifiers first', () => {
    const rows = documentRows(t, te, PARTICIPANT_PROFILE_FIXTURE)

    // The fixture carries exactly one Document-typed identifier evidence entry (the LEI's
    // authorisation upload) plus the one T&C signature evidence entry — 2 rows total, never the
    // 6 check/derivation entries the identifiers also carry.
    expect(rows).toHaveLength(2)
    expect(rows[0].documentId).toBe('00000000-0000-4000-8000-000000000101')
    expect(rows[1].documentId).toBe('66666666-0000-4000-8000-000000000002')
    expect(rows[1].type).toBe(t('participant.profile.terms'))
  })

  // A register-extract fixture would not prove this: documentRows keeps only Mandate and
  // TermsAndConditionsSignature items, so such a fixture never reaches the type slot.
  it('documentRows labels an identifier Mandate row by its evidence type, not the identifier value', () => {
    const [row] = documentRows(t, te, PARTICIPANT_PROFILE_FIXTURE).filter((r) => r.key.startsWith('identifier-'))

    expect(row.type).toBe(evidenceTypeLabel(t, te, 'Mandate', 'self'))
    expect(row.type).not.toBe(identifierValue(PARTICIPANT_PROFILE_FIXTURE.identifiers![1]))
  })

  it('documentRows folds only the T&C signature evidence, not an unrelated entry alongside it', () => {
    const signature = PARTICIPANT_PROFILE_FIXTURE.termsAndConditions!.evidence![0]
    const withUnrelatedEvidence: typeof PARTICIPANT_PROFILE_FIXTURE = {
      ...PARTICIPANT_PROFILE_FIXTURE,
      termsAndConditions: {
        ...PARTICIPANT_PROFILE_FIXTURE.termsAndConditions!,
        evidence: [
          signature,
          wire.evidence({
            createdAt: '2026-07-01T09:00:00Z',
            id: 'unrelated-document',
            // Two unrelated entries, of DIFFERENT types, are both needed to pin an allow-list.
            // The 'Mandate' one alone rules out reusing the identifiers' `type === 'Mandate'`
            // filter, but a deny-list (`type !== 'Mandate'`) would still pass — measured: it does.
            // The 'KvkCheck' one is what a deny-list keeps and an allow-list drops.
            type: 'Mandate',
            validationStatus: 'Approved',
            source: 'ByParticipant',
            details: { documentId: 'unrelated-document-id' },
          }),
          wire.evidence({
            createdAt: '2026-07-01T09:00:00Z',
            id: 'unrelated-check',
            type: 'KvkCheck',
            validationStatus: 'Approved',
            source: 'ByParticipant',
            details: { documentId: 'unrelated-check-id' },
          }),
        ],
      },
    }

    const rows = documentRows(t, te, withUnrelatedEvidence)
    const termsRows = rows.filter((row) => row.type === t('participant.profile.terms'))

    expect(termsRows).toHaveLength(1)
    expect(termsRows[0].documentId).toBe(signature.details?.documentId)
  })

  it('documentRows carries an empty documentId when the evidence never stored a file, so hasDocument reads false', () => {
    const noDocumentId: typeof PARTICIPANT_PROFILE_FIXTURE = {
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: [
        {
          ...PARTICIPANT_PROFILE_FIXTURE.identifiers![0],
          evidence: [wire.evidence({ createdAt: '2026-07-01T09:00:00Z', id: 'no-doc', type: 'Mandate', validationStatus: 'Pending', source: 'ByParticipant' })],
        },
      ],
      termsAndConditions: null,
    }

    const [row] = documentRows(t, te, noDocumentId)

    expect(row.documentId).toBe('')
    expect(hasDocument(row)).toBe(false)
  })

  it('hasDocument is true exactly when documentId is present', () => {
    const rows = documentRows(t, te, PARTICIPANT_PROFILE_FIXTURE)
    expect(rows.every(hasDocument)).toBe(true)
  })
})
