import { describe, expect, it } from 'vitest'

import { rejectedItems } from '@basic-data-infrastructure/participant-portal/lib/rejectedItems.ts'
import type { Evidence, Identifier, OnboardingRequest } from '@/data'
import * as wire from '@/data/mock/wire'

const mandate = (overrides: Partial<Evidence> = {}): Evidence =>
  wire.evidence({
    id: 'ev-mandate',
    type: 'Mandate',
    validationStatus: 'Rejected',
    source: 'ByParticipant',
    createdAt: '2026-07-01T09:00:00Z',
    ...overrides,
  })

/** The one BE identifier these requests hold, with `evidences`. */
const kbo = (evidences: Evidence[] = [], validationStatus: Identifier['validationStatus'] = 'Pending'): Identifier =>
  wire.identifier({
    id: 'id-1',
    label: 'BCE 0776.123.456',
    identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0776123456' },
    primary: true,
    validationStatus,
    evidences,
  })

function request(overrides: Partial<OnboardingRequest> = {}): OnboardingRequest {
  return wire.onboardingRequest({
    id: 'req-1',
    status: 'SentBack',
    createdAt: '2026-07-01T09:00:00Z',
    identifiers: [kbo()],
    ...overrides,
  })
}

describe('rejectedItems', () => {
  it('is empty when nothing was rejected', () => {
    expect(rejectedItems(request())).toEqual([])
  })

  it('is empty for a request with no identifiers and no signature at all', () => {
    expect(rejectedItems(wire.onboardingRequest({ createdAt: '2026-07-01T09:00:00Z', id: 'req-1', status: 'SentBack' }))).toEqual([])
  })

  it('lists the terms & conditions, targeting step 3, when the answer is Rejected', () => {
    const items = rejectedItems(
      request({ termsAndConditionsSigned: { id: 'tc-1', validationStatus: 'Rejected', evidences: [] } }),
    )

    expect(items).toEqual([{ kind: 'terms', step: 3 }])
  })

  it('lists the terms & conditions when only the signature evidence is Rejected', () => {
    const items = rejectedItems(
      request({
        termsAndConditionsSigned: {
          id: 'tc-1',
          validationStatus: 'Verified',
          evidences: [wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'sig-1', type: 'TermsAndConditionsSignature', validationStatus: 'Rejected' })],
        },
      }),
    )

    expect(items).toEqual([{ kind: 'terms', step: 3 }])
  })

  it('lists the terms & conditions once when the answer and its signature are both Rejected', () => {
    const items = rejectedItems(
      request({
        termsAndConditionsSigned: {
          id: 'tc-1',
          validationStatus: 'Rejected',
          evidences: [wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'sig-1', type: 'TermsAndConditionsSignature', validationStatus: 'Rejected' })],
        },
      }),
    )

    expect(items).toHaveLength(1)
  })

  it('ignores a signature evidence that a newer signature superseded', () => {
    const items = rejectedItems(
      request({
        termsAndConditionsSigned: {
          id: 'tc-1',
          validationStatus: 'Pending',
          evidences: [
            wire.evidence({
              source: 'ByParticipant',
              createdAt: '2026-07-01T09:00:00Z',
              id: 'sig-old',
              type: 'TermsAndConditionsSignature',
              validationStatus: 'Rejected',
              supersededAt: '2026-09-01T00:00:00Z',
            }),
          ],
        },
      }),
    )

    expect(items).toEqual([])
  })

  it('does not list terms that are Pending or Verified', () => {
    for (const validationStatus of ['Pending', 'Verified'] as const) {
      expect(
        rejectedItems(request({ termsAndConditionsSigned: { id: 'tc-1', validationStatus, evidences: [] } })),
      ).toEqual([])
    }
  })

  it('lists one line per rejected document, targeting step 2 and naming the file, or none when no name was stored', () => {
    const items = rejectedItems(
      request({
        identifiers: [
          kbo([
            mandate({ id: 'ev-a', details: { fileName: 'volmacht.pdf' } }),
            mandate({ id: 'ev-b', type: 'RegisterExtractDocument' }),
            mandate({ id: 'ev-ok', validationStatus: 'Approved' }),
          ]),
        ],
      }),
    )

    expect(items).toEqual([
      { kind: 'document', step: 2, evidenceId: 'ev-a', label: 'volmacht.pdf' },
      { kind: 'document', step: 2, evidenceId: 'ev-b', label: undefined },
    ])
  })

  it('ignores a rejected document that a replacement superseded', () => {
    const items = rejectedItems(
      request({
        identifiers: [
          wire.identifier({
            label: 'KvK 68750110',
            validationStatus: 'Pending',
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
            id: 'id-1',
            evidences: [mandate({ supersededAt: '2026-09-01T00:00:00Z' })],
          }),
        ],
      }),
    )

    expect(items).toEqual([])
  })

  it('counts Rejected only: an Expired document is not listed', () => {
    const items = rejectedItems(
      request({ identifiers: [wire.identifier({ label: 'KvK 68750110', validationStatus: 'Pending', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: 'id-1', evidences: [mandate({ validationStatus: 'Expired' })] })] }),
    )

    expect(items).toEqual([])
  })

  it('ignores a rejected automatic register lookup, which no upload can answer', () => {
    const items = rejectedItems(
      request({
        identifiers: [
          wire.identifier({
            label: 'KvK 68750110',
            validationStatus: 'Pending',
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
            id: 'id-1',
            evidences: [mandate({ type: 'RegisterExtract', source: 'Automatic' })],
          }),
        ],
      }),
    )

    expect(items).toEqual([])
  })

  it('reads nothing from a rejected identifier or a rollup: only the applicant-visible evidence counts', () => {
    const items = rejectedItems(
      request({
        rollup: 'RED',
        identifiers: [kbo([], 'Rejected')],
      }),
    )

    expect(items).toEqual([])
  })

  it('puts the terms line before the document lines', () => {
    const items = rejectedItems(
      request({
        termsAndConditionsSigned: { id: 'tc-1', validationStatus: 'Rejected', evidences: [] },
        identifiers: [wire.identifier({ label: 'KvK 68750110', validationStatus: 'Pending', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: 'id-1', evidences: [mandate()] })],
      }),
    )

    expect(items.map((item) => item.kind)).toEqual(['terms', 'document'])
  })
})
