import { describe, expect, it } from 'vitest'

import {
  hasMatchedStepUp,
  hasUploadOnFile,
  hasVerificationOnFile,
  isFlaggedEvidence,
  registerExtractIdentifierId,
  uploadedDocuments,
  uploadedRegisterExtracts,
} from '@/lib/wizardVerification'
import type { Evidence, OnboardingRequest } from '@/data'
import * as wire from '@/data/mock/wire'

type EvidenceDetailsResp = NonNullable<OnboardingRequest['evidenceDetails']>

/**
 * The wizard's verification facts. These tests pin what counts as a
 * verification on file — the predicate Step 3's unlock is gated on — and what
 * deliberately does not: enrichment evidence, and a review-flagged document
 * that has not been replaced.
 */
function request(overrides: Partial<OnboardingRequest> = {}): OnboardingRequest {
  return wire.onboardingRequest({
    id: 'req-1',
    status: 'NeedsReview',
    createdAt: '2026-07-01T09:00:00Z',
    ...overrides,
  })
}

function matchedEvidenceDetails(): EvidenceDetailsResp {
  return {
    type: 'EHerkenning',
    matched: true,
    flagged: false,
    status: 'Approved',
    assuranceLevel: 'SUBSTANTIAL',
    verifiedAt: '2026-07-05T00:00:00Z',
    details: {},
  }
}

describe('uploadedDocuments', () => {
  it('collects the uploaded documents across every identifier, in order', () => {
    const documents = uploadedDocuments(
      request({
        identifiers: [
          wire.identifier({
            label: 'KvK 68750110',
            validationStatus: 'Pending',
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
            id: 'id-1',
            evidences: [
              wire.evidence({ validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'RegisterExtract' }),
              wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-2', type: 'Mandate' }),
            ],
          }),
          wire.identifier({ label: 'KvK 68750110', validationStatus: 'Pending', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: 'id-2', evidences: [wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-3', type: 'Mandate' })] }),
        ],
      }),
    )
    expect(documents.map((document) => document.id)).toEqual(['ev-2', 'ev-3'])
  })

  it('reads no uploaded document from enrichment evidence alone', () => {
    // Registry enrichment writes its own evidences (RegisterExtract, KvkCheck, …)
    // on the very same identifier the upload would target. Those are not the
    // applicant's verification document.
    const enrichedOnly = request({
      identifiers: [
        wire.identifier({
          label: 'KvK 68750110',
          validationStatus: 'Pending',
          identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
          id: 'id-1',
          evidences: [
            wire.evidence({ validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'RegisterExtract' }),
            wire.evidence({ validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-2', type: 'KvkCheck' }),
          ],
        }),
      ],
    })
    expect(uploadedDocuments(enrichedOnly)).toEqual([])
    expect(hasVerificationOnFile(enrichedOnly)).toBe(false)
  })
})

describe('isFlaggedEvidence', () => {
  function evidence(overrides: Partial<Evidence> = {}): Evidence {
    return { id: 'ev-1', type: 'Mandate', ...overrides } as Evidence
  }

  it('flags a Rejected evidence', () => {
    expect(isFlaggedEvidence(evidence({ validationStatus: 'Rejected' }))).toBe(true)
  })

  it('flags an Expired evidence', () => {
    expect(isFlaggedEvidence(evidence({ validationStatus: 'Expired' }))).toBe(true)
  })

  it('does not flag an Approved evidence', () => {
    expect(isFlaggedEvidence(evidence({ validationStatus: 'Approved' }))).toBe(false)
  })

  it('does not flag a Rejected evidence once superseded by a replacement', () => {
    expect(
      isFlaggedEvidence(evidence({ validationStatus: 'Rejected', supersededAt: '2026-01-01' })),
    ).toBe(false)
  })
})

describe('hasVerificationOnFile', () => {
  it('returns false for undefined request or request with no evidence', () => {
    expect(hasVerificationOnFile(undefined)).toBe(false)
    expect(hasVerificationOnFile(request())).toBe(false)
  })

  it('returns true when evidenceDetails.matched is true', () => {
    expect(hasVerificationOnFile(request({ evidenceDetails: matchedEvidenceDetails() }))).toBe(true)
  })

  it('returns false when evidenceDetails.matched is false', () => {
    expect(
      hasVerificationOnFile(
        request({ evidenceDetails: { ...matchedEvidenceDetails(), matched: false } }),
      ),
    ).toBe(false)
  })

  it('returns true when an unflagged Document evidence is on file', () => {
    expect(
      hasVerificationOnFile(
        request({
          identifiers: [wire.identifier({ label: 'KvK 68750110', validationStatus: 'Pending', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: 'id-1', evidences: [wire.evidence({ validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'Mandate' })] })],
        }),
      ),
    ).toBe(true)
  })

  it('returns false when only flagged Document evidences exist', () => {
    expect(
      hasVerificationOnFile(
        request({
          identifiers: [
            wire.identifier({
              label: 'KvK 68750110',
              validationStatus: 'Pending',
              identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
              id: 'id-1',
              evidences: [
                wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'Mandate', validationStatus: 'Rejected' }),
                wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-2', type: 'Mandate', validationStatus: 'Expired' }),
              ],
            }),
          ],
        }),
      ),
    ).toBe(false)
  })

  it('returns true when a flagged Document evidence is superseded by replacement', () => {
    expect(
      hasVerificationOnFile(
        request({
          identifiers: [
            wire.identifier({
              label: 'KvK 68750110',
              validationStatus: 'Pending',
              identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
              id: 'id-1',
              evidences: [
                wire.evidence({
                  source: 'ByParticipant',
                  createdAt: '2026-07-01T09:00:00Z',
                  id: 'ev-1',
                  type: 'Mandate',
                  validationStatus: 'Rejected',
                  supersededAt: '2026-08-01T00:00:00Z',
                }),
                // The replacement that superseded it: a replaced upload never counts on its own.
                wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-2', type: 'Mandate', validationStatus: 'Pending' }),
              ],
            }),
          ],
        }),
      ),
    ).toBe(true)
  })

  it('returns false when only non-Document evidences exist', () => {
    expect(
      hasVerificationOnFile(
        request({
          identifiers: [
            wire.identifier({
              label: 'KvK 68750110',
              validationStatus: 'Pending',
              identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
              id: 'id-1',
              evidences: [wire.evidence({ validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-1', type: 'RegisterExtract' })],
            }),
          ],
        }),
      ),
    ).toBe(false)
  })
})

const VAT_ID = wire.identifier({
  id: 'id-vat',
  label: 'VAT BE0899123456',
  identifierUri: { scheme: { value: 'urn:bdi:legal-id:vat' }, value: 'BE0899123456' },
  validationStatus: 'Pending',
})
const KBO_ID = wire.identifier({
  id: 'id-kbo',
  label: 'KBO 0899123456',
  identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0899123456' },
  primary: true,
  validationStatus: 'Pending',
})

describe('registerExtractIdentifierId', () => {
  it('targets the KBO number of a BE request, not its first identifier', () => {
    expect(registerExtractIdentifierId(request({ intakeCountry: 'BE', identifiers: [VAT_ID, KBO_ID] }))).toBe(
      'id-kbo',
    )
  })

  it.each(['NL', 'DE'])('offers no register-extract target on a %s request', (country) => {
    expect(registerExtractIdentifierId(request({ intakeCountry: country, identifiers: [KBO_ID] }))).toBeUndefined()
  })

  it('offers no register-extract target on a BE request without a KBO number', () => {
    expect(registerExtractIdentifierId(request({ intakeCountry: 'BE', identifiers: [VAT_ID] }))).toBeUndefined()
  })
})

describe('uploaded register extracts and Step 2', () => {
  const withExtract = request({
    intakeCountry: 'BE',
    identifiers: [wire.identifier({ ...KBO_ID, evidences: [wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'ev-x', type: 'RegisterExtractDocument', validationStatus: 'Approved' })] })],
  })

  it('lists an uploaded register extract as one', () => {
    expect(uploadedRegisterExtracts(withExtract).map((evidence) => evidence.id)).toEqual(['ev-x'])
  })

  it('does not count an uploaded register extract as verification on file', () => {
    expect(uploadedDocuments(withExtract)).toEqual([])
    expect(hasVerificationOnFile(withExtract)).toBe(false)
  })
})

describe('hasMatchedStepUp', () => {
  it('counts a matched step-up only', () => {
    expect(hasMatchedStepUp(undefined)).toBe(false)
    expect(hasMatchedStepUp(request())).toBe(false)
    expect(hasMatchedStepUp(request({ evidenceDetails: matchedEvidenceDetails() }))).toBe(true)
    expect(hasMatchedStepUp(request({ evidenceDetails: { ...matchedEvidenceDetails(), matched: false, flagged: true } }))).toBe(
      false,
    )
  })
})

describe('hasUploadOnFile', () => {
  const upload = (overrides: Partial<Evidence> = {}): Evidence =>
    wire.evidence({ id: 'ev-1', type: 'Mandate', validationStatus: 'Pending', source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', ...overrides })
  const withUploads = (...evidences: Evidence[]) => request({ identifiers: [wire.identifier({ label: 'KvK 68750110', validationStatus: 'Pending', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: 'id-1', evidences })] })

  it('counts an upload the review has not flagged, and the replacement of one it did', () => {
    expect(hasUploadOnFile(withUploads(upload()))).toBe(true)
    expect(
      hasUploadOnFile(
        withUploads(upload({ validationStatus: 'Rejected', supersededAt: '2026-07-06T00:00:00Z' }), upload({ id: 'ev-2' })),
      ),
    ).toBe(true)
  })

  it('counts nothing when the replacement of a rejected upload is rejected too', () => {
    const both = withUploads(
      upload({ validationStatus: 'Rejected', supersededAt: '2026-07-06T00:00:00Z' }),
      upload({ id: 'ev-2', validationStatus: 'Rejected' }),
    )
    expect(hasUploadOnFile(both)).toBe(false)
    expect(hasVerificationOnFile(both)).toBe(false)
  })

  it('counts no flagged upload nobody replaced, and no step-up', () => {
    expect(hasUploadOnFile(withUploads(upload({ validationStatus: 'Rejected' })))).toBe(false)
    expect(hasUploadOnFile(withUploads(upload({ validationStatus: 'Expired' })))).toBe(false)
    expect(hasUploadOnFile(request({ evidenceDetails: matchedEvidenceDetails() }))).toBe(false)
  })
})
