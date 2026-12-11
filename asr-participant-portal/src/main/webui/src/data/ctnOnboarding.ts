import {
  ApiError,
  bffSession,
  ConflictError,
  createBffClient,
  createProblemMapper,
  dataSourceKind,
  type ApiDataSourceOptions,
  type ProblemMapper,
  type Identifier,
  type OnboardingRequest,
  ValidationError,
} from '@/data'
import { MOCK_REGISTER_COURTS, mockRequestQueue } from '@/data/mock'
import type { components, paths } from '@/data/ctn-api-types.gen'

/**
 * The CTN association's own onboarding endpoints (/v1/onboarding/ctn-nl|-be|-de): one body per country, so they live in
 * this application and not in the shared Core seam. Errors arrive as the seam's error classes.
 */

/** The applicant edit bodies; the register identifier is optional and re-minted while Created or InProgress only. */
export type EditNlOnboardingRequest = components['schemas']['EditNlOnboardingReq']
export type EditBeOnboardingRequest = components['schemas']['EditBeOnboardingReq']
export type EditDeOnboardingRequest = components['schemas']['EditDeOnboardingReq']

/** The anonymous self-service intake bodies: legal name, the register identifier and the applicant's e-mail only. */
export type AnonymousNlIntakeRequest = components['schemas']['AnonymousNlIntakeReq']
export type AnonymousBeIntakeRequest = components['schemas']['AnonymousBeIntakeReq']
export type AnonymousDeIntakeRequest = components['schemas']['AnonymousDeIntakeReq']

/** An applicant edit, discriminated by the request's own intake country so each body is checked against its endpoint. */
export type OnboardingEdit =
  | { country: 'NL'; request: EditNlOnboardingRequest }
  | { country: 'BE'; request: EditBeOnboardingRequest }
  | { country: 'DE'; request: EditDeOnboardingRequest }

/** An anonymous intake, discriminated by country like {@link OnboardingEdit}. */
export type AnonymousIntake =
  | { country: 'NL'; request: AnonymousNlIntakeRequest }
  | { country: 'BE'; request: AnonymousBeIntakeRequest }
  | { country: 'DE'; request: AnonymousDeIntakeRequest }

export interface CtnOnboarding {
  /**
   * Applicant edit of the caller's own request (PUT /v1/onboarding/ctn-{nl,be,de}/{requestId}); allowed while Created,
   * InProgress or SentBack, otherwise a 409.
   */
  editMyOnboardingRequest(requestId: string, edit: OnboardingEdit): Promise<void>
  /** Anonymous single intake through the country's public intake endpoint (self-service account). */
  createOnboardingRequest(intake: AnonymousIntake): Promise<OnboardingRequest>
}

export function createApiCtnOnboarding(options: ApiDataSourceOptions = {}): CtnOnboarding {
  const client = createBffClient<paths>(options)
  const problems = createProblemMapper(options)
  // Annotated, so a call narrows like a throw statement does.
  const fail: ProblemMapper['fail'] = problems.fail
  return {
    async editMyOnboardingRequest(requestId, edit) {
      // One typed call per country: the discriminated union keeps each body checked against ITS endpoint's schema.
      const params = { path: { requestId } }
      const { error, response } =
        edit.country === 'NL'
          ? await client.PUT('/v1/onboarding/ctn-nl/{requestId}', { params, body: edit.request })
          : edit.country === 'BE'
            ? await client.PUT('/v1/onboarding/ctn-be/{requestId}', { params, body: edit.request })
            : await client.PUT('/v1/onboarding/ctn-de/{requestId}', { params, body: edit.request })
      if (!response.ok) fail(response, error)
    },

    async createOnboardingRequest(intake) {
      const { data, error, response } =
        intake.country === 'NL'
          ? await client.POST('/v1/onboarding/ctn-nl', { body: intake.request })
          : intake.country === 'BE'
            ? await client.POST('/v1/onboarding/ctn-be', { body: intake.request })
            : await client.POST('/v1/onboarding/ctn-de', { body: intake.request })
      if (!response.ok) fail(response, error)
      if (!data?.request) {
        throw new ApiError(response.status, 'The intake answered 201 without the created request')
      }
      return data.request
    },
  }
}

type IdentifierUri = NonNullable<Identifier['identifierUri']>

/**
 * The identifier an edit re-mints, as the per-country edit DTO does: undefined when the edit carries none, and a 400
 * when it carries one it cannot mint — a blank part, or a German triple with a part missing — because the identifier
 * can be changed but never emptied.
 */
function mintedIdentifierFromEdit(edit: OnboardingEdit): IdentifierUri | undefined {
  const details = edit.request as Record<string, unknown>
  const names =
    edit.country === 'NL'
      ? ['kvkNumber']
      : edit.country === 'BE'
        ? ['enterpriseNumber']
        : ['registerCourt', 'registerType', 'registerNumber']
  const parts = names.map((name) => details[name] as string | null | undefined)
  if (parts.every((part) => part === undefined || part === null)) return undefined
  if (parts.some((part) => !part?.trim())) {
    throw new ValidationError('Validation failed: the register identifier must not be empty')
  }
  const [first, registerType, registerNumber] = parts as string[]
  if (edit.country === 'NL') return { scheme: { value: 'urn:iso6523:0106' }, value: first }
  if (edit.country === 'BE') {
    return { scheme: { value: 'urn:iso6523:0208' }, value: first.replace(/\./g, '') }
  }
  const courtCode = MOCK_REGISTER_COURTS.find((court) => court.value === first)?.code ?? ''
  return {
    scheme: { value: 'urn:bdi:legal-id:euid' },
    value: `DE${courtCode}.${registerType}${registerNumber}`,
  }
}

const EDITABLE_FIELDS = [
  'legalName',
  'applicantName',
  'street',
  'houseNumber',
  'addition',
  'postalCode',
  'city',
  'countryCode',
  'representativeRole',
  'representativePhone',
  'website',
] as const

/** The deterministic in-memory twin over Core's mock queue, mirroring the real endpoints' status rules. */
export const mockCtnOnboarding: CtnOnboarding = {
  editMyOnboardingRequest(requestId, edit) {
    const request = mockRequestQueue.require(requestId)
    if (request.status !== 'Created' && request.status !== 'InProgress' && request.status !== 'SentBack') {
      return Promise.reject(
        new Error(`Illegal edit: a request in status ${request.status} can no longer be changed`),
      )
    }
    // The register identifier is re-minted while Created or InProgress only; a change after that is the service's
    // 409, refusing the whole edit.
    let minted: IdentifierUri | undefined
    try {
      minted = mintedIdentifierFromEdit(edit)
    } catch (error) {
      return Promise.reject(error)
    }
    if (minted && request.status !== 'Created' && request.status !== 'InProgress') {
      return Promise.reject(
        new ConflictError(`The register identifier of a ${request.status} request can no longer be changed`),
      )
    }
    for (const key of EDITABLE_FIELDS) {
      const value = (edit.request as Record<string, unknown>)[key]
      if (value !== undefined) (request as Record<string, unknown>)[key] = value
    }
    if (minted && request.identifiers?.[0]) {
      request.identifiers[0].identifierUri = minted
      request.identifiers[0].label = minted.value
    }
    request.updatedAt = new Date().toISOString()
    return Promise.resolve()
  },

  createOnboardingRequest(intake) {
    // Intake lands in Created, mirroring the real backend; submittedAt stays null until the applicant submits.
    return Promise.resolve(
      mockRequestQueue.add({
        status: 'Created',
        legalName: intake.request.legalName,
        applicantEmail: intake.request.applicantEmail,
        intakeCountry: intake.country,
        updatedAt: new Date().toISOString(),
        rollup: 'WAITING',
      }),
    )
  },
}

/** The active implementation, chosen by the same build-time rule as the Core seam. */
export const ctnOnboarding: CtnOnboarding =
  dataSourceKind(import.meta.env) === 'mock' ? mockCtnOnboarding : createApiCtnOnboarding(bffSession)
