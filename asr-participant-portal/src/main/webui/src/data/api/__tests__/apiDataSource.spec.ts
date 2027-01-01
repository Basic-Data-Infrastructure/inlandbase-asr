// @vitest-environment node
// (jsdom's FormData/File are not the undici classes fetch's Request accepts;
// the api client meets one consistent fetch implementation, like in a browser)
import { describe, expect, it, vi } from 'vitest'

import { SESSION_GONE_STATUSES } from '@/auth'

import {
  ApiError,
  ConflictError,
  ForbiddenError,
  SessionExpiredError,
  UpstreamTimeoutError,
  ValidationError,
  createApiOnboardingDataSource,
} from '@/data/api'
import { ImportFileError, ImportValidationError } from '@/data'
import type { OnboardingRequest } from '@/data'
import * as wire from '@/data/mock/wire'
import { createApiCtnOnboarding, type AnonymousIntake, type CtnOnboarding } from '@/data/ctnOnboarding'

/**
 * The api seam implementation is tested at the OnboardingDataSource interface
 * (TDR-CORE-0010) with the process boundary — fetch — stubbed: each test states the
 * HTTP exchange the committed contract prescribes and asserts only seam-visible
 * behavior (returned values, thrown error types), never client internals.
 */

const SUBMITTED_REQUEST: OnboardingRequest = wire.onboardingRequest({
  createdAt: '2026-07-01T09:00:00Z',
  id: '11111111-1111-1111-1111-111111111111',
  status: 'NeedsReview',
  legalName: 'Rotterdam Cargo Solutions B.V.',
  applicantName: 'Mia Visser',
  applicantEmail: 'mia@rcs.example',
})

const ANON_NL_INTAKE = {
  country: 'NL',
  request: {
    legalName: 'Waalhaven Stevedoring B.V.',
    applicantEmail: 'mia@waalhaven.example',
    kvkNumber: '68750110',
  },
} as const satisfies AnonymousIntake

const ANON_BE_INTAKE = {
  country: 'BE',
  request: {
    legalName: 'Antwerp Port Services NV',
    applicantEmail: 'mia@aps.example',
    enterpriseNumber: '0314.595.843',
  },
} satisfies AnonymousIntake

const ANON_DE_INTAKE = {
  country: 'DE',
  request: {
    legalName: 'Hamburger Hafen GmbH',
    applicantEmail: 'mia@hh.example',
    registerCourt: 'Amtsgericht Hamburg',
    registerType: 'HRB',
    registerNumber: '71145',
  },
} satisfies AnonymousIntake

/** The anonymous intake bodies: no applicant name and no address, which only the admin create carries (admin app). */
const ANON_COUNTRY_INTAKES = { BE: ANON_BE_INTAKE, DE: ANON_DE_INTAKE } as const

function jsonResponse(status: number, body: unknown, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': contentType },
  })
}

function emptyResponse(status: number): Response {
  return new Response(null, { status })
}

/** RFC 9457 body exactly as asr-service's ProblemDetails emits it. */
function problem(
  status: number,
  title: string,
  detail?: string,
  errors?: { field: string; message: string; key?: string; column?: string; params?: Record<string, string> }[],
  type = 'about:blank',
) {
  return { type, title, status, ...(detail && { detail }), ...(errors && { errors }) }
}

interface RecordedRequest {
  url: string
  method: string
  headers: Headers
  body: string | null
  formData: FormData | null
}

/** Records every request and answers from the given queue, in order. */
function stubFetch(...responses: Response[]) {
  const calls: RecordedRequest[] = []
  const fetchStub = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init)
    const isForm = (request.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')
    calls.push({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: request.body === null || isForm ? null : await request.clone().text(),
      formData: isForm ? await request.clone().formData() : null,
    })
    const next = responses.shift()
    if (!next) throw new Error(`No stubbed response left for ${request.method} ${request.url}`)
    return next
  })
  return { fetchStub, calls, request: (index: number) => calls[index] }
}

function dataSource(
  stub: ReturnType<typeof stubFetch>,
  onSessionExpired: () => void = () => {},
) {
  return createApiOnboardingDataSource({
    baseUrl: 'http://bff.test/api',
    fetch: stub.fetchStub as unknown as typeof fetch,
    onSessionExpired,
  })
}

/** The CTN association's own per-country endpoints, over the same stubbed fetch. */
function ctnOnboarding(
  stub: ReturnType<typeof stubFetch>,
  onSessionExpired: () => void = () => {},
) {
  return createApiCtnOnboarding({
    baseUrl: 'http://bff.test/api',
    fetch: stub.fetchStub as unknown as typeof fetch,
    onSessionExpired,
  })
}

describe('api data source — queue reads', () => {
  it('lists onboarding requests from GET /api/v1/onboarding-requests', async () => {
    const stub = stubFetch(jsonResponse(200, [SUBMITTED_REQUEST]))

    const requests = await dataSource(stub).listOnboardingRequests()

    expect(requests).toEqual([SUBMITTED_REQUEST])
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding-requests')
    expect(stub.request(0).method).toBe('GET')
  })

  it('marks every call as a scripted request so the BFF answers 499 instead of redirecting', async () => {
    const stub = stubFetch(jsonResponse(200, []))

    await dataSource(stub).listOnboardingRequests()

    expect(stub.request(0).headers.get('X-Requested-With')).toBe('JavaScript')
  })

  it('gets a single request by id', async () => {
    const stub = stubFetch(jsonResponse(200, SUBMITTED_REQUEST))

    const found = await dataSource(stub).getOnboardingRequest(SUBMITTED_REQUEST.id!)

    expect(found).toEqual(SUBMITTED_REQUEST)
    expect(stub.request(0).url).toBe(
      'http://bff.test/api/v1/onboarding-requests/11111111-1111-1111-1111-111111111111',
    )
  })

  it('answers undefined for an unknown request id (404)', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    const found = await dataSource(stub).getOnboardingRequest('unknown')

    expect(found).toBeUndefined()
  })

  it('lists my requests from GET /api/v1/onboarding-requests/mine', async () => {
    const stub = stubFetch(jsonResponse(200, [SUBMITTED_REQUEST]))

    const requests = await dataSource(stub).listMyOnboardingRequests()

    expect(requests).toEqual([SUBMITTED_REQUEST])
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding-requests/mine')
    expect(stub.request(0).method).toBe('GET')
  })

  it('gets one of my requests by id through the owner-scoped by-id endpoint', async () => {
    const stub = stubFetch(jsonResponse(200, SUBMITTED_REQUEST))

    const found = await dataSource(stub).getMyOnboardingRequest(SUBMITTED_REQUEST.id!)

    expect(found).toEqual(SUBMITTED_REQUEST)
    expect(stub.request(0).url).toBe(
      'http://bff.test/api/v1/onboarding-requests/11111111-1111-1111-1111-111111111111',
    )
  })

  it('answers undefined for one of my requests that is unknown (404)', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    const found = await dataSource(stub).getMyOnboardingRequest('unknown')

    expect(found).toBeUndefined()
  })

  it('answers undefined for a request that is not the caller\'s (403), not a leak or a blank page', async () => {
    const stub = stubFetch(jsonResponse(403, problem(403, 'Forbidden')))

    const found = await dataSource(stub).getMyOnboardingRequest('someone-elses-request')

    expect(found).toBeUndefined()
  })

  it('gets the evaluation for a request', async () => {
    const evaluation = { rollup: 'READY', checks: [] }
    const stub = stubFetch(jsonResponse(200, evaluation))

    const found = await dataSource(stub).getEvaluation(SUBMITTED_REQUEST.id!)

    expect(found).toEqual(evaluation)
    expect(stub.request(0).url).toBe(
      'http://bff.test/api/v1/onboarding-requests/11111111-1111-1111-1111-111111111111/evaluation',
    )
  })

  it('answers undefined for an evaluation of an unknown request (404)', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    const found = await dataSource(stub).getEvaluation('unknown')

    expect(found).toBeUndefined()
  })
})

describe('api data source — session and authorization failures', () => {
  it('reports a lost session (401) and throws SessionExpiredError', async () => {
    const onSessionExpired = vi.fn()
    const stub = stubFetch(emptyResponse(401))

    await expect(dataSource(stub, onSessionExpired).listOnboardingRequests()).rejects.toThrow(
      SessionExpiredError,
    )
    expect(onSessionExpired).toHaveBeenCalledOnce()
  })

  it("treats the BFF's JS-aware 499 exactly like a 401", async () => {
    const onSessionExpired = vi.fn()
    const stub = stubFetch(emptyResponse(499))

    await expect(dataSource(stub, onSessionExpired).listOnboardingRequests()).rejects.toThrow(
      SessionExpiredError,
    )
    expect(onSessionExpired).toHaveBeenCalledOnce()
  })

  it.each([...SESSION_GONE_STATUSES])(
    'reports every status the shared session-gone set names (%i) as a lost session',
    async (status) => {
      const onSessionExpired = vi.fn()
      const stub = stubFetch(emptyResponse(status))

      await expect(dataSource(stub, onSessionExpired).listOnboardingRequests()).rejects.toThrow(
        SessionExpiredError,
      )
      expect(onSessionExpired).toHaveBeenCalledOnce()
    },
  )

  it('throws ForbiddenError on 403 without touching the session', async () => {
    const onSessionExpired = vi.fn()
    const stub = stubFetch(emptyResponse(403))

    await expect(dataSource(stub, onSessionExpired).listOnboardingRequests()).rejects.toThrow(
      ForbiddenError,
    )
    expect(onSessionExpired).not.toHaveBeenCalled()
  })

  it('surfaces the problem detail of an unexpected failure', async () => {
    const stub = stubFetch(
      jsonResponse(500, problem(500, 'Internal Server Error', 'The database is on fire'), 'application/problem+json'),
    )

    const failure = dataSource(stub).listOnboardingRequests()

    await expect(failure).rejects.toThrow(ApiError)
    await expect(failure).rejects.toThrow('The database is on fire')
  })
})

describe('api data source — lifecycle transitions', () => {
  const REQUEST_ID = SUBMITTED_REQUEST.id!
  const BASE = `http://bff.test/api/v1/onboarding-requests/${REQUEST_ID}`

  it('approves with the mandatory decision reason, answering the admission summary', async () => {
    const summary = {
      participantId: '99999999-9999-4999-8999-999999999999',
      identifiers: ['urn:iso6523:0106:68750110'],
      superseded: [
        {
          requestId: REQUEST_ID,
          legalName: 'Rival B.V.',
          identifiers: ['urn:iso6523:0106:68750110'],
        },
      ],
    }
    const stub = stubFetch(jsonResponse(200, summary))

    const admission = await dataSource(stub).approve(REQUEST_ID, 'All checks satisfied.')

    expect(stub.request(0).url).toBe(`${BASE}/approve`)
    // `overrides` is always present, empty when the admin waived nothing: the
    // field's absence and an empty list mean the same thing to the service, and
    // one shape is easier to reason about than two (COMP-913).
    expect(JSON.parse(stub.request(0).body!)).toEqual({
      reason: 'All checks satisfied.',
      overrides: [],
    })
    expect(admission).toEqual(summary)
  })

  it('sends the admin per-check overrides on the approve body (COMP-913)', async () => {
    const stub = stubFetch(
      jsonResponse(200, { participantId: 'p', identifiers: [], superseded: [] }),
    )

    await dataSource(stub).approve(REQUEST_ID, 'Signature verified out of band.', [
      { checkId: 'terms.signed', reason: 'Wet signature on file.' },
    ])

    expect(JSON.parse(stub.request(0).body!)).toEqual({
      reason: 'Signature verified out of band.',
      overrides: [{ checkId: 'terms.signed', reason: 'Wet signature on file.' }],
    })
  })

  it('rejects with the mandatory decision note', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).reject(REQUEST_ID, 'Registration could not be verified')

    expect(stub.request(0).url).toBe(`${BASE}/reject`)
    expect(JSON.parse(stub.request(0).body!)).toEqual({
      note: 'Registration could not be verified',
    })
  })

  it('sends back with the mandatory decision note', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).sendBack(REQUEST_ID, 'Please correct the postal code')

    expect(stub.request(0).url).toBe(`${BASE}/send-back`)
    expect(JSON.parse(stub.request(0).body!)).toEqual({ note: 'Please correct the postal code' })
  })

  it('archives a request', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).archive(REQUEST_ID)

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/archive`)
  })

  /// There is no unarchive verb, and the seam is the last place a caller could
  /// still reach for one — asserted on the object rather than the type alone,
  /// since a stale runtime property would typecheck away and still POST a 404.
  it('exposes no unarchive verb at all', () => {
    const stub = stubFetch(emptyResponse(204))

    expect('unarchive' in dataSource(stub)).toBe(false)
  })

  it('permanently deletes a request', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).deleteRequest(REQUEST_ID)

    expect(stub.request(0).method).toBe('DELETE')
    expect(stub.request(0).url).toBe(BASE)
  })

  it('surfaces a 409 archiving an illegal transition as a ConflictError', async () => {
    const stub = stubFetch(jsonResponse(409, problem(409, 'Illegal transition')))

    await expect(dataSource(stub).archive(REQUEST_ID)).rejects.toBeInstanceOf(ConflictError)
  })

  /// The two marker-verb problem types carry a dedicated `type` URN, so the seam surfaces the code
  /// alongside the message instead of flattening the problem to a string — the frontend distinguishes the two 409
  /// reasons on `code`, never by parsing `message`.
  it('surfaces a marker-already-applied 409 with its problem code', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(
          409,
          'Marker already applied',
          'This request is already flagged.',
          undefined,
          'urn:asr:problem:marker-already-applied',
        ),
      ),
    )

    const failure = dataSource(stub).flag(REQUEST_ID, 'Suspicious identifier reuse')
    await expect(failure).rejects.toBeInstanceOf(ConflictError)
    await failure.catch((error) => {
      expect(error).toMatchObject({ code: 'marker-already-applied', message: 'This request is already flagged.' })
    })
  })

  it('surfaces a marker-not-applicable 409 with its problem code', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(
          409,
          'Marker not applicable',
          'An onboarding request may only be permanently deleted once it has been archived, not while Approved.',
          undefined,
          'urn:asr:problem:marker-not-applicable',
        ),
      ),
    )

    const failure = dataSource(stub).deleteRequest(REQUEST_ID)
    await failure.catch((error) => {
      expect(error).toMatchObject({ code: 'marker-not-applicable' })
    })
  })

  /// A 409 with no `type` at all (or the shared `about:blank` default) still yields a ConflictError, just with no
  /// `code` — the fallback chain in `markerErrors.ts` depends on this staying undefined rather than an empty string.
  it('leaves code undefined on a 409 with no type', async () => {
    const stub = stubFetch(jsonResponse(409, problem(409, 'Illegal transition')))

    const failure = dataSource(stub).archive(REQUEST_ID)
    await failure.catch((error) => {
      expect(error).toMatchObject({ code: undefined })
    })
  })

  it('flags a request with the mandatory reason', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).flag(REQUEST_ID, 'Suspicious identifier reuse')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/flag`)
    expect(JSON.parse(stub.request(0).body!)).toEqual({ reason: 'Suspicious identifier reuse' })
  })

  it('unflags a request', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).unflag(REQUEST_ID)

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/unflag`)
  })

  it('surfaces a 409 flagging an already-flagged request as a ConflictError', async () => {
    const stub = stubFetch(jsonResponse(409, problem(409, 'Illegal transition')))

    await expect(dataSource(stub).flag(REQUEST_ID, 'Second reason')).rejects.toBeInstanceOf(
      ConflictError,
    )
  })

  it('sends a reminder about a stalled request', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).sendReminder(REQUEST_ID)

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/remind`)
  })

  it('surfaces a 409 sending a reminder on a request that is no longer live as a ConflictError', async () => {
    const stub = stubFetch(jsonResponse(409, problem(409, 'Illegal transition')))

    await expect(dataSource(stub).sendReminder(REQUEST_ID)).rejects.toBeInstanceOf(ConflictError)
  })

  it('verifies a legal entity identifier', async () => {
    const stub = stubFetch(emptyResponse(204))
    const identifierId = '44444444-4444-4444-4444-444444444444'

    await dataSource(stub).verifyIdentifier(REQUEST_ID, identifierId, 'KvK number matches')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/identifiers/${identifierId}/verify`)
    expect(JSON.parse(stub.request(0).body!)).toEqual({ reason: 'KvK number matches' })
  })

  it('rejects a legal entity identifier', async () => {
    const stub = stubFetch(emptyResponse(204))
    const identifierId = '44444444-4444-4444-4444-444444444444'

    await dataSource(stub).rejectIdentifier(REQUEST_ID, identifierId, 'Number belongs to another company')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/identifiers/${identifierId}/reject`)
    expect(JSON.parse(stub.request(0).body!)).toEqual({ reason: 'Number belongs to another company' })
  })

  it('verifies one acceptance decision', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).verifyDecision(REQUEST_ID, 'terms-and-conditions-accepted', 'Terms are signed')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/decisions/terms-and-conditions-accepted/verify`)
  })

  it('rejects one acceptance decision', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).rejectDecision(REQUEST_ID, 'terms-and-conditions-accepted', 'Terms are unsigned')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/decisions/terms-and-conditions-accepted/reject`)
  })

  it('sends the reason on a decision answer as the JSON body', async () => {
    const stub = stubFetch(emptyResponse(204), emptyResponse(204))

    await dataSource(stub).verifyDecision(REQUEST_ID, 'terms-and-conditions-accepted', 'Checked the deed by hand')
    await dataSource(stub).rejectDecision(REQUEST_ID, 'valid-registered-company', 'Register extract is stale')

    expect(JSON.parse(stub.request(0).body!)).toEqual({ reason: 'Checked the deed by hand' })
    expect(JSON.parse(stub.request(1).body!)).toEqual({ reason: 'Register extract is stale' })
  })

  it('sends each evidence verdict and the judgement expiry with its reason as the JSON body', async () => {
    const stub = stubFetch(emptyResponse(204), emptyResponse(204), emptyResponse(204), emptyResponse(204))
    const evidenceId = '6e5f4a3b-2c1d-4e0f-9a8b-7c6d5e4f3a2b'

    await dataSource(stub).approveEvidence(REQUEST_ID, evidenceId, 'Legible')
    await dataSource(stub).rejectEvidence(REQUEST_ID, evidenceId, 'Forged')
    await dataSource(stub).expireEvidence(REQUEST_ID, evidenceId, 'Out of date')
    await dataSource(stub).expireJudgement(REQUEST_ID, 'terms.signatory-authorized', 'Judged in error')

    expect(stub.calls.map((call) => JSON.parse(call.body!))).toEqual([
      { reason: 'Legible' },
      { reason: 'Forged' },
      { reason: 'Out of date' },
      { reason: 'Judged in error' },
    ])
  })

  it('answers terms-and-conditions-accepted on the decision route and judges its signature on the evidence route', async () => {
    const stub = stubFetch(emptyResponse(204), emptyResponse(204), emptyResponse(204), emptyResponse(204))
    const signatureId = '6e5f4a3b-2c1d-4e0f-9a8b-7c6d5e4f3a2b'

    await dataSource(stub).verifyDecision(REQUEST_ID, 'terms-and-conditions-accepted', 'Checked the signed terms')
    await dataSource(stub).rejectDecision(REQUEST_ID, 'terms-and-conditions-accepted', 'Terms unsigned')
    await dataSource(stub).approveEvidence(REQUEST_ID, signatureId, 'Signature valid')
    await dataSource(stub).rejectEvidence(REQUEST_ID, signatureId, 'Signature invalid')

    expect(stub.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `POST ${BASE}/decisions/terms-and-conditions-accepted/verify`,
      `POST ${BASE}/decisions/terms-and-conditions-accepted/reject`,
      `POST ${BASE}/evidence/${signatureId}/approve`,
      `POST ${BASE}/evidence/${signatureId}/reject`,
    ])
    expect(stub.calls.filter((call) => /compliance\/(verify|reject)/.test(call.url))).toEqual([])
  })

  it('records a judgement on a check, with its mandatory rationale and an optional examined-evidence id', async () => {
    const judgement = {
      checkId: 'terms.signatory-authorized',
      evidenceId: '5d4c3b2a-1f0e-4a9b-8c7d-6e5f4a3b2c1d',
      verdict: 'Approved',
      rationale: 'Confirmed the register extract by phone with the chamber.',
      judgedBy: '8f1a0b2c-3d4e-5f60-8712-93a4b5c6d7e8',
      judgedAt: '2026-06-10T10:15:30Z',
      examinedEvidenceId: '5d4c3b2a-1f0e-4a9b-8c7d-6e5f4a3b2c1d',
    }
    const stub = stubFetch(jsonResponse(200, judgement))

    const result = await dataSource(stub).recordJudgement(
      REQUEST_ID,
      'terms.signatory-authorized',
      'Approved',
      'Confirmed the register extract by phone with the chamber.',
      '5d4c3b2a-1f0e-4a9b-8c7d-6e5f4a3b2c1d',
    )

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/checks/terms.signatory-authorized/judgement`)
    expect(JSON.parse(stub.request(0).body!)).toEqual({
      verdict: 'Approved',
      rationale: 'Confirmed the register extract by phone with the chamber.',
      examinedEvidenceId: '5d4c3b2a-1f0e-4a9b-8c7d-6e5f4a3b2c1d',
    })
    expect(result).toEqual(judgement)
  })

  it('expires the standing judgement on a check', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).expireJudgement(REQUEST_ID, 'terms.signatory-authorized', 'Judged in error')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/checks/terms.signatory-authorized/judgement/expire`)
  })

  it('surfaces a 409 recording a judgement over one already live as a ConflictError', async () => {
    const stub = stubFetch(jsonResponse(409, problem(409, 'A live judgement already exists')))

    await expect(
      dataSource(stub).recordJudgement(REQUEST_ID, 'terms.signatory-authorized', 'Approved', 'Rationale.'),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('surfaces a 409 answering a decision on a request that is no longer open as a ConflictError', async () => {
    const stub = stubFetch(jsonResponse(409, problem(409, 'Request is Approved')))

    await expect(
      dataSource(stub).verifyDecision(REQUEST_ID, 'terms-and-conditions-accepted', 'Terms are signed'),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('surfaces a 403 verifying an identifier as a ForbiddenError', async () => {
    const stub = stubFetch(jsonResponse(403, problem(403, 'Not Allowed')))

    await expect(
      dataSource(stub).verifyIdentifier(REQUEST_ID, '44444444-4444-4444-4444-444444444444', 'Matches'),
    ).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('enriches a request now', async () => {
    const stub = stubFetch(jsonResponse(200, []))

    await dataSource(stub).enrichNow(REQUEST_ID)

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/enrich`)
  })

  it('gets the latest Enrichment Run report', async () => {
    const stub = stubFetch(
      jsonResponse(200, {
        id: '66666666-6666-6666-6666-666666666666',
        trigger: 'MANUAL',
        status: 'SUCCEEDED',
        blockedWrites: [],
        enricherOutcomes: [],
        ranAt: '2026-07-06T12:00:00Z',
      }),
    )

    const run = await dataSource(stub).getLatestEnrichmentRun(REQUEST_ID)

    expect(stub.request(0).method).toBe('GET')
    expect(stub.request(0).url).toBe(`${BASE}/enrichment-run`)
    expect(run?.status).toBe('SUCCEEDED')
  })

  it('maps a 404 (never enriched) to undefined, mirroring getEvaluation', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    const run = await dataSource(stub).getLatestEnrichmentRun(REQUEST_ID)

    expect(run).toBeUndefined()
  })

  it('lists a request\'s notes', async () => {
    const stub = stubFetch(
      jsonResponse(200, [
        {
          id: '99999999-9999-9999-9999-999999999999',
          authorSub: '11111111-1111-1111-1111-111111111111',
          text: 'Called the applicant.',
          createdAt: '2026-07-06T12:00:00Z',
        },
      ]),
    )

    const notes = await dataSource(stub).listNotes(REQUEST_ID)

    expect(stub.request(0).method).toBe('GET')
    expect(stub.request(0).url).toBe(`${BASE}/notes`)
    expect(notes).toHaveLength(1)
    expect(notes[0].text).toBe('Called the applicant.')
  })

  it('lists a request\'s activity feed', async () => {
    const stub = stubFetch(
      jsonResponse(200, [
        {
          kind: 'flagged',
          actor: '11111111-1111-1111-1111-111111111111',
          occurredAt: '2026-07-06T12:00:00Z',
          reason: 'Suspicious identifier reuse',
        },
      ]),
    )

    const events = await dataSource(stub).listActivity(REQUEST_ID)

    expect(stub.request(0).method).toBe('GET')
    expect(stub.request(0).url).toBe(`${BASE}/activity`)
    expect(events).toHaveLength(1)
    expect(events[0].kind).toBe('flagged')
  })

  it("lists the cross-request recent-activity feed", async () => {
    const stub = stubFetch(
      jsonResponse(200, [
        {
          requestId: REQUEST_ID,
          legalName: 'Rotterdam Cargo Solutions B.V.',
          kind: 'flagged',
          actor: '11111111-1111-1111-1111-111111111111',
          occurredAt: '2026-07-06T12:00:00Z',
          reason: 'Suspicious identifier reuse',
        },
      ]),
    )

    const events = await dataSource(stub).listRecentActivity(20)

    expect(stub.request(0).method).toBe('GET')
    expect(stub.request(0).url).toBe(
      'http://bff.test/api/v1/onboarding-requests/activity?limit=20',
    )
    expect(events).toHaveLength(1)
    expect(events[0].requestId).toBe(REQUEST_ID)
    expect(events[0].legalName).toBe('Rotterdam Cargo Solutions B.V.')
  })

  it('adds a note', async () => {
    const stub = stubFetch(
      jsonResponse(200, {
        id: '99999999-9999-9999-9999-999999999998',
        authorSub: '11111111-1111-1111-1111-111111111111',
        text: 'A new note.',
        createdAt: '2026-07-06T12:00:00Z',
      }),
    )

    const note = await dataSource(stub).addNote(REQUEST_ID, 'A new note.')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe(`${BASE}/notes`)
    expect(JSON.parse(stub.request(0).body!)).toEqual({ text: 'A new note.' })
    expect(note.text).toBe('A new note.')
  })

  it("edits the caller's own request through the country's own edit endpoint (PUT ctn-nl)", async () => {
    const stub = stubFetch(emptyResponse(204))

    await ctnOnboarding(stub).editMyOnboardingRequest(REQUEST_ID, {
      country: 'NL',
      request: {
        legalName: 'Corrected Trade B.V.',
        applicantName: 'Mia Visser',
        street: 'Wilhelminakade',
        houseNumber: '909a',
        kvkNumber: '87654321',
      },
    })

    expect(stub.request(0).url).toBe(`http://bff.test/api/v1/onboarding/ctn-nl/${REQUEST_ID}`)
    expect(stub.request(0).method).toBe('PUT')
    expect(JSON.parse(stub.request(0).body!)).toEqual({
      legalName: 'Corrected Trade B.V.',
      applicantName: 'Mia Visser',
      street: 'Wilhelminakade',
      houseNumber: '909a',
      kvkNumber: '87654321',
    })
  })

  it.each([
    ['BE', 'http://bff.test/api/v1/onboarding/ctn-be'],
    ['DE', 'http://bff.test/api/v1/onboarding/ctn-de'],
  ] as const)('routes a %s edit to its own per-country endpoint', async (country, base) => {
    const stub = stubFetch(emptyResponse(204))

    await ctnOnboarding(stub).editMyOnboardingRequest(REQUEST_ID, {
      country,
      request: { legalName: 'X B.V.', applicantName: 'Y' },
    } as never)

    expect(stub.request(0).url).toBe(`${base}/${REQUEST_ID}`)
    expect(stub.request(0).method).toBe('PUT')
  })

  it('maps an edit against the wrong state (409) onto ConflictError', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'Cannot edit a request in status Approved'),
        'application/problem+json',
      ),
    )

    const failure = ctnOnboarding(stub).editMyOnboardingRequest(REQUEST_ID, {
      country: 'NL',
      request: { legalName: 'X B.V.', applicantName: 'Y' },
    })

    await expect(failure).rejects.toThrow(ConflictError)
  })

  it('maps an edit rejected on field constraints (400) onto ValidationError with the named fields', async () => {
    const stub = stubFetch(
      jsonResponse(
        400,
        problem(400, 'Bad Request', 'Validation failed', [
          {
            field: 'legalName',
            key: 'onboarding.validation.legalName.notBlank',
            message: 'must not be blank',
          },
          {
            field: 'applicantName',
            key: 'onboarding.validation.applicantName.notBlank',
            message: 'must not be blank',
          },
        ]),
        'application/problem+json',
      ),
    )

    const failure = ctnOnboarding(stub).editMyOnboardingRequest(REQUEST_ID, {
      country: 'NL',
      request: { legalName: '', applicantName: '' },
    })

    // Same wire shape as the submit refusal's 409, so it reads the same to the UI.
    await expect(failure).rejects.toThrow(ValidationError)
    await expect(failure).rejects.toMatchObject({
      status: 400,
      blockers: [
        {
          checkId: 'legalName',
          messageKey: 'onboarding.validation.legalName.notBlank',
          message: 'must not be blank',
        },
        {
          checkId: 'applicantName',
          messageKey: 'onboarding.validation.applicantName.notBlank',
          message: 'must not be blank',
        },
      ],
    })
  })

  it('leaves blockers empty on a 400 that names nothing', async () => {
    const stub = stubFetch(
      jsonResponse(400, problem(400, 'Bad Request', 'Validation failed'), 'application/problem+json'),
    )

    const failure = ctnOnboarding(stub).editMyOnboardingRequest(REQUEST_ID, {
      country: 'NL',
      request: { legalName: 'X B.V.', applicantName: 'Y' },
    })

    await expect(failure).rejects.toMatchObject({ status: 400, blockers: [] })
  })

  it('submits with a bodyless POST to /submit', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).submitMyOnboardingRequest(REQUEST_ID)

    expect(stub.request(0).url).toBe(`${BASE}/submit`)
    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).body).toBeFalsy()
  })

  it('maps a submit against the wrong state (409) onto ConflictError', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'Cannot submit a request in status Submitted'),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).submitMyOnboardingRequest(REQUEST_ID)

    await expect(failure).rejects.toThrow(ConflictError)
  })

  it('maps a submit refusal naming failing checks onto ConflictError.blockers', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'Submit is blocked by unmet onboarding requirements', [
          {
            field: 'address.line1-present',
            key: 'onboarding.evaluation.address.line1-present',
            message: 'A registered office address line is required.',
          },
          {
            field: 'identifier.present',
            key: 'onboarding.evaluation.identifier.present',
            message: 'A register identifier is required.',
          },
        ]),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).submitMyOnboardingRequest(REQUEST_ID)

    await expect(failure).rejects.toMatchObject({
      blockers: [
        {
          checkId: 'address.line1-present',
          messageKey: 'onboarding.evaluation.address.line1-present',
          message: 'A registered office address line is required.',
        },
        {
          checkId: 'identifier.present',
          messageKey: 'onboarding.evaluation.identifier.present',
          message: 'A register identifier is required.',
        },
      ],
    })
  })

  it('answers a submit refusal with no named checks with an empty blockers list', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'Cannot submit a request in status Submitted'),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).submitMyOnboardingRequest(REQUEST_ID)

    await expect(failure).rejects.toMatchObject({ blockers: [] })
  })

  it('resubmits with a bodyless POST to /resubmit', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).resubmitMyOnboardingRequest(REQUEST_ID)

    expect(stub.request(0).url).toBe(`${BASE}/resubmit`)
    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).body).toBeFalsy()
  })

  it('maps a resubmit against the wrong state (409) onto ConflictError', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'Cannot resubmit a request in status Submitted'),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).resubmitMyOnboardingRequest(REQUEST_ID)

    await expect(failure).rejects.toThrow(ConflictError)
  })

  it('cancels with a bodyless POST to /cancel', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).cancelMyOnboardingRequest(REQUEST_ID)

    expect(stub.request(0).url).toBe(`${BASE}/cancel`)
    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).body).toBeFalsy()
  })

  it('maps a cancel against an already-decided request (409) onto ConflictError', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'Cannot cancel a request in status Approved'),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).cancelMyOnboardingRequest(REQUEST_ID)

    await expect(failure).rejects.toThrow(ConflictError)
  })

  it.each([
    ['confirmHolderOnboardingRequest', 'confirm-holder'],
    ['declineHolderOnboardingRequest', 'decline-holder'],
  ] as const)('answers a held request with %s as a bodyless POST to /%s', async (method, path) => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub)[method](REQUEST_ID)

    expect(stub.request(0).url).toBe(`${BASE}/${path}`)
    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).body).toBeFalsy()
  })

  it.each(['confirmHolderOnboardingRequest', 'declineHolderOnboardingRequest'] as const)(
    'maps %s on a request that is not awaiting its holder (409) onto ConflictError',
    async (method) => {
      const stub = stubFetch(
        jsonResponse(
          409,
          problem(409, 'Conflict', 'This request is not awaiting confirmation by the account holder.'),
          'application/problem+json',
        ),
      )

      await expect(dataSource(stub)[method](REQUEST_ID)).rejects.toThrow(ConflictError)
    },
  )

  it('maps an illegal transition (409) onto ConflictError with the problem detail', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'Cannot approve a request in status Submitted'),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).approve(REQUEST_ID, 'All checks satisfied.')

    await expect(failure).rejects.toThrow(ConflictError)
    await expect(failure).rejects.toThrow('Cannot approve a request in status Submitted')
  })
})

describe('api data source — provider descriptor lookups', () => {
  it('resolves the intake entry route from GET /v1/onboarding/intake?country', async () => {
    const stub = stubFetch(jsonResponse(200, { entryUrl: '/register/nl' }))

    const entryUrl = await dataSource(stub).lookupIntakeEntry('NL')

    expect(entryUrl).toBe('/register/nl')
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding/intake?country=NL')
    expect(stub.request(0).method).toBe('GET')
  })

  it('resolves the edit route from GET /v1/onboarding/edit?country', async () => {
    const stub = stubFetch(jsonResponse(200, { editUrl: '/my-requests/apply' }))

    const editUrl = await dataSource(stub).lookupEditRoute('DE')

    expect(editUrl).toBe('/my-requests/apply')
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding/edit?country=DE')
  })

  it('throws when the descriptor answers without a route (unsupported country 404)', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    await expect(dataSource(stub).lookupIntakeEntry('NL')).rejects.toThrow(ApiError)
  })

  it('resolves the full descriptor, fieldOptions included, from the same GET (COMP-810)', async () => {
    const stub = stubFetch(
      jsonResponse(200, {
        entryUrl: '/register/de',
        fieldOptions: {
          registerCourt: [
            { value: 'München', label: 'Amtsgericht München' },
            { value: 'Hamburg', label: 'Amtsgericht Hamburg' },
          ],
        },
      }),
    )

    const descriptor = await dataSource(stub).lookupIntakeDescriptor('DE')

    expect(descriptor.entryUrl).toBe('/register/de')
    expect(descriptor.fieldOptions.registerCourt).toEqual([
      { value: 'München', label: 'Amtsgericht München' },
      { value: 'Hamburg', label: 'Amtsgericht Hamburg' },
    ])
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding/intake?country=DE')
  })

  it('answers an empty fieldOptions map when the descriptor has no closed-set field', async () => {
    const stub = stubFetch(jsonResponse(200, { entryUrl: '/register/nl', fieldOptions: {} }))

    const descriptor = await dataSource(stub).lookupIntakeDescriptor('NL')

    expect(descriptor.fieldOptions).toEqual({})
  })

  it('throws when the descriptor answers without a route (unsupported country 404)', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    await expect(dataSource(stub).lookupIntakeDescriptor('NL')).rejects.toThrow(ApiError)
  })
})

/** The BFF's answer when it stopped waiting on the backend: the request may still have been processed. */
const upstreamTimeout = () =>
  jsonResponse(
    504,
    problem(504, 'Gateway Timeout', 'The backend did not answer in time', undefined, 'urn:asr:problem:upstream-timeout'),
    'application/problem+json',
  )

describe('CTN onboarding api — anonymous intake', () => {
  it('creates through the country intake endpoint and unwraps the created request', async () => {
    const stub = stubFetch(
      jsonResponse(201, { request: SUBMITTED_REQUEST, continueUrl: 'https://irrelevant.example' }),
    )

    const created = await ctnOnboarding(stub).createOnboardingRequest(ANON_NL_INTAKE)

    expect(created).toEqual(SUBMITTED_REQUEST)
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding/ctn-nl')
    expect(JSON.parse(stub.request(0).body!)).toEqual(ANON_NL_INTAKE.request)
  })

  it.each([
    ['BE', 'http://bff.test/api/v1/onboarding/ctn-be'],
    ['DE', 'http://bff.test/api/v1/onboarding/ctn-de'],
  ] as const)('routes a %s intake to its own endpoint', async (country, expectedUrl) => {
    const stub = stubFetch(
      jsonResponse(201, { request: SUBMITTED_REQUEST, continueUrl: 'https://irrelevant.example' }),
    )

    await ctnOnboarding(stub).createOnboardingRequest(ANON_COUNTRY_INTAKES[country])

    expect(stub.request(0).url).toBe(expectedUrl)
    expect(JSON.parse(stub.request(0).body!)).toEqual(ANON_COUNTRY_INTAKES[country].request)
  })

  it('rejects, at type level, an anonymous body carrying the applicant name or an address field', () => {
    type CreateBody = Parameters<CtnOnboarding['createOnboardingRequest']>[0]
    const accept = (intake: CreateBody): CreateBody => intake
    accept({
      country: 'NL',
      request: {
        ...ANON_NL_INTAKE.request,
        // @ts-expect-error applicantName belongs to the admin create, not the anonymous intake
        applicantName: 'Mia Visser',
      },
    })
    accept({
      country: 'NL',
      request: {
        ...ANON_NL_INTAKE.request,
        // @ts-expect-error the address is collected in a later wizard step, not at intake
        street: 'Waalhaven Zuidzijde',
      },
    })
  })

  it('maps a duplicate open request (409) onto ConflictError', async () => {
    const stub = stubFetch(
      jsonResponse(
        409,
        problem(409, 'Conflict', 'An open onboarding request already exists for KvK 68750110'),
        'application/problem+json',
      ),
    )

    const failure = ctnOnboarding(stub).createOnboardingRequest(ANON_NL_INTAKE)

    await expect(failure).rejects.toThrow(ConflictError)
    await expect(failure).rejects.toThrow('already exists for KvK 68750110')
  })
})

describe('api data source — bulk import', () => {
  const TASK_ID = '22222222-2222-2222-2222-222222222222'

  it('uploads the spreadsheet as multipart form data and answers with the accepted task, without waiting for it', async () => {
    const stub = stubFetch(jsonResponse(202, { taskId: TASK_ID, total: 3 }))
    const file = new File(['workbook-bytes'], 'requests.xlsx')

    const accepted = await dataSource(stub).importOnboardingRequests(file)

    expect(accepted).toEqual({ taskId: TASK_ID, total: 3 })
    expect(stub.calls).toHaveLength(1)
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding-requests/import')
    expect(stub.request(0).headers.get('Content-Type')).toMatch(/^multipart\/form-data/)
    const sent = stub.request(0).formData!.get('file')
    expect(sent).toBeInstanceOf(File)
    expect((sent as File).name).toBe('requests.xlsx')
  })

  it('maps per-row failures (400, errors[] addressing row[N].column) onto ImportValidationError', async () => {
    const stub = stubFetch(
      jsonResponse(
        400,
        problem(400, 'Bad Request', 'The import was rejected', [
          { field: 'row[4].kvkNumber', message: 'Missing company identifier (KvK number).' },
          {
            field: 'row[7].applicantEmail',
            message: 'Contact email address is not valid.',
            key: 'onboarding.validation.applicantEmail.email',
          },
          { field: 'row[9]', message: 'No register recognises this identifier.' },
        ]),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'requests.xlsx'))

    await expect(failure).rejects.toThrow(ImportValidationError)
    await expect(failure).rejects.toSatisfy((error: ImportValidationError) => {
      expect(error.rowErrors).toEqual([
        { row: 4, column: 'kvkNumber', message: 'Missing company identifier (KvK number).' },
        {
          row: 7,
          column: 'applicantEmail',
          message: 'Contact email address is not valid.',
          key: 'onboarding.validation.applicantEmail.email',
        },
        { row: 9, column: undefined, message: 'No register recognises this identifier.' },
      ])
      return true
    })
  })

  it('carries the parameters a row failure names onto its ImportRowError', async () => {
    const stub = stubFetch(
      jsonResponse(
        400,
        problem(400, 'Bad Request', 'The import was rejected', [
          {
            field: 'row[3].legalName',
            message: 'must be at most 127 characters',
            key: 'onboarding.validation.legalName.size',
            params: { min: '0', max: '127' },
          },
        ]),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'requests.xlsx'))

    await expect(failure).rejects.toSatisfy((error: ImportValidationError) => {
      expect(error.rowErrors).toEqual([
        {
          row: 3,
          column: 'legalName',
          message: 'must be at most 127 characters',
          key: 'onboarding.validation.legalName.size',
          params: { min: '0', max: '127' },
        },
      ])
      return true
    })
  })

  it('prefers the template column the server names over the field suffix', async () => {
    const stub = stubFetch(
      jsonResponse(
        400,
        problem(400, 'Bad Request', 'The import was rejected', [
          { field: 'row[2].applicantEmail', column: 'Contact e-mail', message: 'must not be blank' },
          { field: 'row[3].legalName', message: 'must not be blank' },
        ]),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'requests.xlsx'))

    await expect(failure).rejects.toSatisfy((error: ImportValidationError) => {
      expect(error.rowErrors).toEqual([
        { row: 2, column: 'Contact e-mail', message: 'must not be blank' },
        { row: 3, column: 'legalName', message: 'must not be blank' },
      ])
      return true
    })
  })

  it('maps a whole-file rejection (400 without row errors) onto ImportFileError', async () => {
    const stub = stubFetch(
      jsonResponse(
        400,
        problem(400, 'Bad Request', 'The workbook is unreadable or misses a required header'),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'broken.xlsx'))

    await expect(failure).rejects.toThrow(ImportFileError)
    await expect(failure).rejects.toThrow('unreadable or misses a required header')
  })

  it('carries the problem detail on ImportFileError.detail when the server sent one', async () => {
    const stub = stubFetch(
      jsonResponse(400, problem(400, 'Bad Request', 'The workbook is unreadable'), 'application/problem+json'),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'broken.xlsx'))

    await expect(failure).rejects.toSatisfy((error: ImportFileError) => error.detail === 'The workbook is unreadable')
  })

  it.each([
    ['only a title', problem(400, 'Bad Request')],
    ['an empty detail', problem(400, 'Bad Request', '   ')],
    ['an empty body', {}],
    ['a non-string detail', { ...problem(400, 'Bad Request'), detail: 42 }],
  ])('leaves ImportFileError.detail unset when the server sent %s', async (_label, body) => {
    const stub = stubFetch(jsonResponse(400, body, 'application/problem+json'))

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'broken.xlsx'))

    await expect(failure).rejects.toThrow(ImportFileError)
    await expect(failure).rejects.toSatisfy((error: ImportFileError) => error.detail === undefined)
  })

  it('maps an upload too large rejection (413) onto ImportFileError with problem code and detail', async () => {
    const stub = stubFetch(
      jsonResponse(
        413,
        problem(
          413,
          'Payload Too Large',
          'The upload exceeds the maximum size of 5242880 bytes',
          undefined,
          'urn:asr:problem:bulk-import-upload-too-large',
        ),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'toolarge.xlsx'))

    await expect(failure).rejects.toThrow(ImportFileError)
    await expect(failure).rejects.toSatisfy(
      (error: ImportFileError) =>
        error.code === 'bulk-import-upload-too-large' &&
        error.detail === 'The upload exceeds the maximum size of 5242880 bytes',
    )
  })

  it('maps a code-less 413 with an HTML body (the ingress refusing the upload) onto the too-large import error', async () => {
    const stub = stubFetch(
      new Response('<html><head><title>413 Request Entity Too Large</title></head></html>', {
        status: 413,
        headers: { 'Content-Type': 'text/html' },
      }),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'toolarge.xlsx'))

    await expect(failure).rejects.toThrow(ImportFileError)
    // The whole shape, not just the code: BulkUploadPanel.spec.ts builds this exact error by
    // hand to prove what the admin panel shows for it, so a change here must reach that test.
    await expect(failure).rejects.toSatisfy(
      (error: ImportFileError) =>
        error.message === 'The request failed with HTTP 413' &&
        error.detail === undefined &&
        error.code === 'bulk-import-upload-too-large' &&
        error.params === undefined,
    )
  })

  it('keeps the problem code of a 413 that names its own problem type', async () => {
    const stub = stubFetch(
      jsonResponse(
        413,
        problem(413, 'Payload Too Large', 'Too many rows', undefined, 'urn:asr:problem:bulk-import-too-many-rows'),
        'application/problem+json',
      ),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'toolarge.xlsx'))

    await expect(failure).rejects.toSatisfy(
      (error: ImportFileError) => error.code === 'bulk-import-too-many-rows',
    )
  })
  it('rejects with the upstream-timeout error when the BFF gave up waiting on the import', async () => {
    const stub = stubFetch(upstreamTimeout())

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'large.xlsx'))

    await expect(failure).rejects.toBeInstanceOf(UpstreamTimeoutError)
    await expect(failure).rejects.toSatisfy(
      (error: UpstreamTimeoutError) => error.status === 504 && error.code === 'upstream-timeout',
    )
  })

  it('reads a code-less 504 (the ingress giving up first) as the same upstream timeout', async () => {
    const stub = stubFetch(
      new Response('<html><head><title>504 Gateway Time-out</title></head></html>', {
        status: 504,
        headers: { 'Content-Type': 'text/html' },
      }),
    )

    const failure = dataSource(stub).importOnboardingRequests(new File([''], 'large.xlsx'))

    await expect(failure).rejects.toBeInstanceOf(UpstreamTimeoutError)
  })
})

describe('api data source — background tasks', () => {
  it("lists the caller's Background Tasks from GET /api/v1/background-tasks", async () => {
    const task = {
      id: '22222222-2222-2222-2222-222222222222',
      kind: 'BULK_IMPORT',
      label: 'requests.xlsx',
      total: 1,
      startedAt: '2026-10-26T10:00:00Z',
      state: 'RUNNING',
    }
    const stub = stubFetch(jsonResponse(200, [task]))

    const tasks = await dataSource(stub).listBackgroundTasks()

    expect(tasks).toEqual([task])
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/background-tasks')
    expect(stub.request(0).method).toBe('GET')
  })
})

describe('api data source — bulk import template download', () => {
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

  it('fetches the template workbook as a blob from GET .../import/template', async () => {
    const stub = stubFetch(new Response('workbook-bytes', { status: 200, headers: { 'Content-Type': XLSX } }))

    const blob = await dataSource(stub).downloadImportTemplate()

    expect(blob).toBeInstanceOf(Blob)
    expect(await blob.text()).toBe('workbook-bytes')
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding-requests/import/template')
    expect(stub.request(0).method).toBe('GET')
  })

  it('re-authenticates when the session is gone (401)', async () => {
    const stub = stubFetch(emptyResponse(401))
    const onSessionExpired = vi.fn()

    await expect(dataSource(stub, onSessionExpired).downloadImportTemplate()).rejects.toThrow(
      SessionExpiredError,
    )
    expect(onSessionExpired).toHaveBeenCalledOnce()
  })

  it('maps a non-admin caller (403) onto ForbiddenError', async () => {
    const stub = stubFetch(emptyResponse(403))

    await expect(dataSource(stub).downloadImportTemplate()).rejects.toThrow(ForbiddenError)
  })
})

describe('api data source — current Terms & Conditions metadata', () => {
  it('fetches the current version metadata for the given locale', async () => {
    const stub = stubFetch(
      jsonResponse(200, {
        id: 'tc-1',
        version: '2.0.0',
        isCurrent: true,
        documentId: 'dddddddd-0000-0000-0000-000000000001',
      }),
    )

    const terms = await dataSource(stub).getCurrentTerms('nl-NL')

    expect(terms.version).toBe('2.0.0')
    expect(stub.request(0).url).toBe(
      'http://bff.test/api/v1/terms-and-conditions/current?lang=nl-NL',
    )
    expect(stub.request(0).method).toBe('GET')
  })

  it('re-authenticates when the session is gone (401)', async () => {
    const stub = stubFetch(emptyResponse(401))
    const onSessionExpired = vi.fn()

    await expect(dataSource(stub, onSessionExpired).getCurrentTerms()).rejects.toThrow(
      SessionExpiredError,
    )
    expect(onSessionExpired).toHaveBeenCalledOnce()
  })
})

describe('api data source — current Terms & Conditions document', () => {
  const DOCUMENT_ID = 'dddddddd-0000-0000-0000-000000000001'

  it('resolves the current version then downloads its PDF as a blob (two hops)', async () => {
    const stub = stubFetch(
      jsonResponse(200, { id: 'tc-1', version: '1.0.0', isCurrent: true, documentId: DOCUMENT_ID }),
      new Response('%PDF-bytes', { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
    )

    const blob = await dataSource(stub).getCurrentTermsDocument()

    expect(blob).toBeInstanceOf(Blob)
    expect(await blob.text()).toBe('%PDF-bytes')
    // Re-typed as a PDF so the browser renders rather than downloads it.
    expect(blob.type).toBe('application/pdf')
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/terms-and-conditions/current')
    expect(stub.request(0).method).toBe('GET')
    expect(stub.request(1).url).toBe(`http://bff.test/api/v1/documents/${DOCUMENT_ID}`)
    expect(stub.request(1).method).toBe('GET')
    expect(stub.request(1).headers.get('Accept')).toContain('application/pdf')
  })

  it('throws when no version is current (no documentId), never reaching the document endpoint', async () => {
    const stub = stubFetch(jsonResponse(200, {}))

    await expect(dataSource(stub).getCurrentTermsDocument()).rejects.toThrow(
      /No current Terms & Conditions/,
    )
    expect(stub.calls).toHaveLength(1)
  })

  it('re-authenticates when the session is gone (401) on the current lookup', async () => {
    const stub = stubFetch(emptyResponse(401))
    const onSessionExpired = vi.fn()

    await expect(
      dataSource(stub, onSessionExpired).getCurrentTermsDocument(),
    ).rejects.toThrow(SessionExpiredError)
    expect(onSessionExpired).toHaveBeenCalledOnce()
  })
})

describe('api data source — generic document download (preview)', () => {
  const DOCUMENT_ID = 'dddddddd-0000-0000-0000-000000000002'

  it('carries the server\'s real content type through so a non-PDF stays a non-PDF', async () => {
    const stub = stubFetch(
      new Response('PK-zip-bytes', { status: 200, headers: { 'Content-Type': 'application/zip' } }),
    )

    const blob = await dataSource(stub).downloadDocument(DOCUMENT_ID)

    // The preview modal decides previewability from this type; forcing it to
    // application/pdf would make a stored zip render as a fake PDF instead of
    // degrading to a download.
    expect(blob.type).toBe('application/zip')
    expect(await blob.text()).toBe('PK-zip-bytes')
  })

  it('still reports application/pdf when the server actually served a PDF', async () => {
    const stub = stubFetch(
      new Response('%PDF-bytes', { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
    )

    const blob = await dataSource(stub).downloadDocument(DOCUMENT_ID)

    expect(blob.type).toBe('application/pdf')
  })
})

describe('api data source — applicant evidence upload (Step-2 volmacht branch)', () => {
  const REQUEST_ID = SUBMITTED_REQUEST.id!
  const IDENTIFIER_ID = 'aaaa1111-0000-0000-0000-000000000001'
  const EVIDENCE_URL = `http://bff.test/api/v1/onboarding-requests/${REQUEST_ID}/identifiers/${IDENTIFIER_ID}/evidence`

  it('uploads a verification document as multipart form data to the identifier evidence endpoint', async () => {
    const evidence = { id: 'ev-1', validationStatus: 'Pending' }
    const stub = stubFetch(jsonResponse(200, evidence))
    const file = new File(['pdf-bytes'], 'volmacht.pdf')

    const result = await dataSource(stub).uploadEvidenceDocument(REQUEST_ID, IDENTIFIER_ID, file)

    expect(result).toEqual(evidence)
    expect(stub.request(0).url).toBe(EVIDENCE_URL)
    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).headers.get('Content-Type')).toMatch(/^multipart\/form-data/)
    const sent = stub.request(0).formData!.get('file')
    expect(sent).toBeInstanceOf(File)
    expect((sent as File).name).toBe('volmacht.pdf')
    expect(stub.request(0).formData!.has('kind')).toBe(false)
  })

  it('sends the upload kind as its own form part when one is given', async () => {
    const stub = stubFetch(jsonResponse(200, { id: 'ev-2', type: 'RegisterExtractDocument' }))

    await dataSource(stub).uploadEvidenceDocument(
      REQUEST_ID,
      IDENTIFIER_ID,
      new File(['pdf-bytes'], 'uittreksel.pdf'),
      'register-extract',
    )

    expect(stub.request(0).formData!.get('kind')).toBe('register-extract')
    expect((stub.request(0).formData!.get('file') as File).name).toBe('uittreksel.pdf')
  })

  it('maps an upload the caller does not own (403) onto ForbiddenError', async () => {
    const stub = stubFetch(emptyResponse(403))

    await expect(
      dataSource(stub).uploadEvidenceDocument(REQUEST_ID, IDENTIFIER_ID, new File([''], 'x.pdf')),
    ).rejects.toThrow(ForbiddenError)
  })
})

describe('api data source — the caller\'s own participants', () => {
  const PARTICIPANT_ID = '00000000-0000-4000-8000-000000000f01'
  const SUMMARY = { participantId: PARTICIPANT_ID, legalName: 'CompanyA Logistics B.V.', status: 'Active' }
  const PROFILE = {
    participantId: PARTICIPANT_ID,
    status: 'Active',
    legalEntity: { primaryLegalName: 'CompanyA Logistics B.V.', countryCode: 'NL', verified: true },
    identifiers: [],
    contacts: [],
    linkedSystems: { endpoints: [], m2mClients: [] },
  }

  it('lists the participants the caller holds from GET /v1/participants/mine', async () => {
    const stub = stubFetch(jsonResponse(200, [SUMMARY]))

    const participants = await dataSource(stub).listMyParticipants()

    expect(participants).toEqual([SUMMARY])
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/participants/mine')
    expect(stub.request(0).method).toBe('GET')
  })

  it('lists every participant (admin) from GET /v1/participants, exactly once', async () => {
    const stub = stubFetch(jsonResponse(200, [SUMMARY]))

    const participants = await dataSource(stub).listAllParticipants()

    expect(participants).toEqual([SUMMARY])
    expect(stub.calls).toHaveLength(1)
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/participants')
    expect(stub.request(0).method).toBe('GET')
  })

  it('reads one participant profile by id', async () => {
    const stub = stubFetch(jsonResponse(200, PROFILE))

    const profile = await dataSource(stub).getParticipantProfile(PARTICIPANT_ID)

    expect(profile).toEqual(PROFILE)
    expect(stub.request(0).url).toBe(`http://bff.test/api/v1/participants/${PARTICIPANT_ID}`)
  })

  it('answers undefined for a participant id that does not exist (404)', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    const profile = await dataSource(stub).getParticipantProfile('unknown')

    expect(profile).toBeUndefined()
  })

  it('answers undefined for a participant the caller does not hold (403), same as unknown', async () => {
    // OwnParticipantGuard refuses an unparseable/empty claim with 403; to this
    // caller that means the same thing as 404 — no such participant of theirs.
    const stub = stubFetch(jsonResponse(403, problem(403, 'Forbidden')))

    const profile = await dataSource(stub).getParticipantProfile(PARTICIPANT_ID)

    expect(profile).toBeUndefined()
  })

  it("lists a participant's activity feed (COMP-977/COMP-978)", async () => {
    const stub = stubFetch(
      jsonResponse(200, [
        {
          kind: 'suspended',
          actor: '11111111-1111-1111-1111-111111111111',
          actorName: 'Jane Admin',
          occurredAt: '2026-07-06T12:00:00Z',
          reason: 'Repeated late settlement of connectivity fees.',
        },
      ]),
    )

    const events = await dataSource(stub).listParticipantActivity(PARTICIPANT_ID)

    expect(stub.request(0).method).toBe('GET')
    expect(stub.request(0).url).toBe(`http://bff.test/api/v1/participants/${PARTICIPANT_ID}/activities`)
    expect(events).toHaveLength(1)
    expect(events[0].kind).toBe('suspended')
    expect(events[0].actorName).toBe('Jane Admin')
  })

  // COMP-481: the dedicated systems collection read, replacing the old
  // per-participant-profile fetch the systems list screen used only to reach
  // linkedSystems.m2mClients.
  it("lists a participant's systems from GET /v1/systems?participantId=", async () => {
    const stub = stubFetch(
      jsonResponse(200, [
        { id: 'sys-1', participantId: PARTICIPANT_ID, name: 'System 1', keycloakClientId: 'client-1', archived: false },
      ]),
    )

    const systems = await dataSource(stub).listMySystems(PARTICIPANT_ID)

    expect(stub.request(0).method).toBe('GET')
    expect(stub.request(0).url).toBe(`http://bff.test/api/v1/systems?participantId=${PARTICIPANT_ID}`)
    expect(systems).toHaveLength(1)
    expect(systems?.[0].name).toBe('System 1')
  })

  it('sends the reason as the body of the suspend request', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).suspendMySystem('sys-1', 'maintenance window')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/systems/sys-1/suspend')
    expect(JSON.parse(stub.request(0).body ?? 'null')).toEqual({ reason: 'maintenance window' })
  })

  it('sends the reason as the body of the archive request', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).archiveMySystem('sys-1', 'decommissioned')

    expect(stub.request(0).method).toBe('DELETE')
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/systems/sys-1')
    expect(JSON.parse(stub.request(0).body ?? 'null')).toEqual({ reason: 'decommissioned' })
  })

  it('sends the reason as the body of the unsuspend request', async () => {
    const stub = stubFetch(emptyResponse(204))

    await dataSource(stub).unsuspendMySystem('sys-1', 'issue resolved')

    expect(stub.request(0).method).toBe('POST')
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/systems/sys-1/unsuspend')
    expect(JSON.parse(stub.request(0).body ?? 'null')).toEqual({ reason: 'issue resolved' })
  })

  it('answers undefined for a participantId that does not exist (404)', async () => {
    const stub = stubFetch(jsonResponse(404, problem(404, 'Not Found')))

    const systems = await dataSource(stub).listMySystems('unknown')

    expect(systems).toBeUndefined()
  })

  it('answers undefined for a participant the caller does not hold (403), same as unknown', async () => {
    const stub = stubFetch(jsonResponse(403, problem(403, 'Forbidden')))

    const systems = await dataSource(stub).listMySystems(PARTICIPANT_ID)

    expect(systems).toBeUndefined()
  })
})

describe('api data source — onboarding lifecycle settings', () => {
  it('resolves the Overdue threshold from GET /v1/onboarding/settings', async () => {
    const stub = stubFetch(jsonResponse(200, { overdueThresholdDays: 7 }))

    const settings = await dataSource(stub).getOnboardingSettings()

    expect(settings).toEqual({ overdueThresholdDays: 7 })
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding/settings')
    expect(stub.request(0).method).toBe('GET')
  })

  it('passes the per-status threshold map through unmodified', async () => {
    const byStatus = { Created: 7, InProgress: 7, SentBack: 14, NeedsReview: 3 }
    const stub = stubFetch(jsonResponse(200, { overdueThresholdDays: 7, overdueThresholdDaysByStatus: byStatus }))

    const settings = await dataSource(stub).getOnboardingSettings()

    expect(settings.overdueThresholdDaysByStatus).toEqual(byStatus)
  })

  it('throws when the settings call answers with a body-less response', async () => {
    const stub = stubFetch(new Response(null, { status: 200 }))

    await expect(dataSource(stub).getOnboardingSettings()).rejects.toThrow(ApiError)
  })

  it('throws ApiError when the settings call is refused (403)', async () => {
    const stub = stubFetch(jsonResponse(403, problem(403, 'Forbidden')))

    await expect(dataSource(stub).getOnboardingSettings()).rejects.toThrow(ApiError)
  })
})
