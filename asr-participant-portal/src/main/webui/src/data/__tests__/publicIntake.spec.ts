import { afterEach, describe, expect, it, vi } from 'vitest'

import { onboardingDataSource } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { registerApplicant, submitRegistration } from '../publicIntake'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('submitRegistration', () => {
  it('POSTs JSON to the given endpoint and reports success with the request and applicant user ids', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(201, { request: { id: 'req-42', applicantUserId: 'sub-7' } }))

    const result = await submitRegistration(
      '/api/v1/onboarding/ctn-nl',
      { legalName: 'Acme B.V.' },
      fetchMock,
    )

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/onboarding/ctn-nl')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ legalName: 'Acme B.V.' })
    expect(result).toEqual({ ok: true, id: 'req-42', applicantUserId: 'sub-7' })
  })

  it('marks the POST as the SPA\'s own, which the BFF demands of a state-changing request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, {}))

    await submitRegistration('/api/v1/onboarding/ctn-nl', {}, fetchMock)

    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ 'X-Requested-With': 'JavaScript' })
  })

  it('derives no code from an untyped about:blank problem', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(500, { type: 'about:blank', detail: 'boom' }))

    const result = await submitRegistration('/api/v1/onboarding/ctn-nl', {}, fetchMock)

    expect(result).toMatchObject({ ok: false, code: undefined })
  })

  it('normalises a 400 into per-field violations with bare property names', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(400, {
        detail: 'Validation failed',
        errors: [
          { field: 'kvkNumber', message: 'must be 8 digits' },
          { field: 'applicantEmail', message: 'not an email' },
        ],
      }),
    )

    const result = await submitRegistration('/api/v1/onboarding/ctn-nl', {}, fetchMock)

    expect(result).toEqual({
      ok: false,
      status: 400,
      detail: 'Validation failed',
      fieldErrors: [
        { field: 'kvkNumber', message: 'must be 8 digits' },
        { field: 'applicantEmail', message: 'not an email' },
      ],
    })
  })

  it('surfaces a 409 duplicate as a form-level detail with no field errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(409, { detail: 'An application is already in progress.' }))

    const result = await submitRegistration('/api/v1/onboarding/ctn-be', {}, fetchMock)

    expect(result).toEqual({
      ok: false,
      status: 409,
      detail: 'An application is already in progress.',
      fieldErrors: [],
    })
  })

  it('carries the problem type through, so the form can recognise a refusal by kind', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(409, {
        type: 'urn:asr:problem:active-participant-exists',
        detail: 'A participant already exists for business register identifier 49158372.',
      }),
    )

    const result = await submitRegistration('/api/v1/onboarding/ctn-nl', {}, fetchMock)

    expect(result).toMatchObject({
      ok: false,
      status: 409,
      type: 'urn:asr:problem:active-participant-exists',
    })
  })

  it('reports no type when the problem body names none', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(409, { detail: 'Conflict.' }))

    const result = await submitRegistration('/api/v1/onboarding/ctn-nl', {}, fetchMock)

    expect(result.ok).toBe(false)
    expect(result.ok === false && result.type).toBeUndefined()
  })

  it('keeps each violation\'s key and params and derives the problem code from the type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(400, {
        type: 'urn:asr:problem:validation-failed',
        errors: [{ field: 'kvkNumber', message: 'x', key: 'onboarding.validation.kvkNumber.pattern', params: { max: '8' } }],
      }),
    )

    const result = await submitRegistration('/api/v1/onboarding/ctn-nl', {}, fetchMock)

    expect(result).toMatchObject({
      code: 'validation-failed',
      fieldErrors: [{ field: 'kvkNumber', key: 'onboarding.validation.kvkNumber.pattern', params: { max: '8' } }],
    })
  })
})

// Vitest binds the mock data source, so the registration lands in the mock instead of POSTing.
describe('registerApplicant on the mock', () => {
  afterEach(() => resetMockOnboardingData())

  it('creates the request from the country intake and continues in the signed-in session', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const result = await registerApplicant('DE', '/api/v1/onboarding/ctn-de', {
      legalName: 'Nieuwe Handel GmbH',
      applicantEmail: 'a@nieuwehandel.example',
      locale: 'de',
      registerCourt: 'München',
      registerType: 'HRB',
      registerNumber: '12345',
    })

    expect(result).toMatchObject({ ok: true, alreadySignedIn: true })
    const created = result.ok ? await onboardingDataSource.getOnboardingRequest(result.id!) : undefined
    expect(created).toMatchObject({ legalName: 'Nieuwe Handel GmbH', intakeCountry: 'DE', status: 'Created' })
    expect(created?.identifiers?.[0]?.identifierUri?.value).toBe('DED2601V.HRB12345')
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
