// @vitest-environment node
// (jsdom's FormData/File are not the undici classes fetch's Request accepts;
// the api client meets one consistent fetch implementation, like in a browser)
import { describe, expect, it, vi } from 'vitest'

import { UpstreamTimeoutError, ValidationError } from '@/data'
import { createApiCtnOnboarding, type OnboardingIntake } from '@/data/ctnOnboarding'

/**
 * The CTN association's admin-on-behalf create, tested at its own interface with the process boundary — fetch —
 * stubbed: each test states the HTTP exchange the committed contract prescribes and asserts only what a caller sees.
 */

const CREATED_ID = '11111111-1111-1111-1111-111111111111'

const NL_INTAKE = {
  country: 'NL',
  request: {
    legalName: 'Waalhaven Stevedoring B.V.',
    applicantName: 'Mia Visser',
    applicantEmail: 'mia@waalhaven.example',
    kvkNumber: '68750110',
  },
} as const satisfies OnboardingIntake

const BE_INTAKE = {
  country: 'BE',
  request: {
    legalName: 'Antwerp Port Services NV',
    applicantName: 'Mia Visser',
    applicantEmail: 'mia@aps.example',
    enterpriseNumber: '0314.595.843',
  },
} satisfies OnboardingIntake

const DE_INTAKE = {
  country: 'DE',
  request: {
    legalName: 'Hamburger Hafen GmbH',
    applicantName: 'Mia Visser',
    applicantEmail: 'mia@hh.example',
    registerCourt: 'Amtsgericht Hamburg',
    registerType: 'HRB',
    registerNumber: '71145',
  },
} satisfies OnboardingIntake

/** The BE/DE bodies are real per-country requests; the routing tests assert they travel unchanged. */
const COUNTRY_INTAKES = { BE: BE_INTAKE, DE: DE_INTAKE } as const

function jsonResponse(status: number, body: unknown, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': contentType },
  })
}

/** RFC 9457 body exactly as asr-service's ProblemDetails emits it. */
function problem(
  status: number,
  title: string,
  detail?: string,
  errors?: { field: string; message: string; key?: string }[],
  type = 'about:blank',
) {
  return { type, title, status, ...(detail && { detail }), ...(errors && { errors }) }
}

/** The BFF's answer when it stopped waiting on the backend: the request may still have been processed. */
const upstreamTimeout = () =>
  jsonResponse(
    504,
    problem(504, 'Gateway Timeout', 'The backend did not answer in time', undefined, 'urn:asr:problem:upstream-timeout'),
    'application/problem+json',
  )

interface RecordedRequest {
  url: string
  method: string
  body: string | null
}

/** Records every request and answers from the given queue, in order. */
function stubFetch(...responses: Response[]) {
  const calls: RecordedRequest[] = []
  const fetchStub = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init)
    calls.push({
      url: request.url,
      method: request.method,
      body: request.body === null ? null : await request.clone().text(),
    })
    const next = responses.shift()
    if (!next) throw new Error(`No stubbed response left for ${request.method} ${request.url}`)
    return next
  })
  return { fetchStub, calls, request: (index: number) => calls[index] }
}

function ctnOnboarding(stub: ReturnType<typeof stubFetch>) {
  return createApiCtnOnboarding({
    baseUrl: 'http://bff.test/api',
    fetch: stub.fetchStub as unknown as typeof fetch,
    onSessionExpired: () => {},
  })
}

describe('CTN onboarding api — admin-on-behalf intake', () => {
  it('creates through the association-admin endpoint, never the anonymous intake', async () => {
    const created = { id: CREATED_ID, warning: 'Another request is open for this KvK' }
    const stub = stubFetch(jsonResponse(201, created))

    const result = await ctnOnboarding(stub).createOnboardingRequestAsAdmin(NL_INTAKE)

    expect(result).toEqual(created)
    expect(stub.request(0).url).toBe('http://bff.test/api/v1/onboarding-requests/single/ctn-nl')
    expect(stub.calls.some((call) => call.url.includes('/v1/onboarding/ctn-'))).toBe(false)
    expect(JSON.parse(stub.request(0).body!)).toEqual(NL_INTAKE.request)
  })

  it.each([
    ['BE', 'http://bff.test/api/v1/onboarding-requests/single/ctn-be'],
    ['DE', 'http://bff.test/api/v1/onboarding-requests/single/ctn-de'],
  ] as const)('routes an admin %s create to its own endpoint', async (country, expectedUrl) => {
    const stub = stubFetch(jsonResponse(201, { id: CREATED_ID }))

    await ctnOnboarding(stub).createOnboardingRequestAsAdmin(COUNTRY_INTAKES[country])

    expect(stub.request(0).url).toBe(expectedUrl)
    expect(JSON.parse(stub.request(0).body!)).toEqual(COUNTRY_INTAKES[country].request)
  })

  it('maps a bare-field 400 onto ValidationError blockers, the identifiers list onto the identifier input', async () => {
    const stub = stubFetch(
      jsonResponse(
        400,
        problem(400, 'Validation failed', undefined, [
          { field: 'applicantEmail', message: 'must be a well-formed email address' },
          { field: 'identifiers', message: 'at least one identifier is required' },
        ]),
        'application/problem+json',
      ),
    )

    const failure = ctnOnboarding(stub).createOnboardingRequestAsAdmin(NL_INTAKE)

    await expect(failure).rejects.toThrow(ValidationError)
    await expect(failure).rejects.toSatisfy((error: ValidationError) => {
      expect(error.blockers.map((blocker) => blocker.checkId)).toEqual(['applicantEmail', 'kvkNumber'])
      return true
    })
  })

  it('rejects with the upstream-timeout error when the BFF gave up waiting on the create', async () => {
    const stub = stubFetch(upstreamTimeout())

    const failure = ctnOnboarding(stub).createOnboardingRequestAsAdmin(NL_INTAKE)

    await expect(failure).rejects.toBeInstanceOf(UpstreamTimeoutError)
    await expect(failure).rejects.toSatisfy(
      (error: UpstreamTimeoutError) => error.status === 504 && error.code === 'upstream-timeout',
    )
  })
})
