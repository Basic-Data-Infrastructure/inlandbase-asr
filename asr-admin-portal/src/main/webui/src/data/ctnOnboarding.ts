import {
  ApiError,
  bffSession,
  createBffClient,
  createProblemMapper,
  dataSourceKind,
  ValidationError,
  type ApiDataSourceOptions,
  type ProblemMapper,
  type IntakeCountry,
} from '@/data'
import { mockRequestQueue } from '@/data/mock'
import type { components, paths } from '@/data/ctn-api-types.gen'

/**
 * The CTN association's own admin-on-behalf create (/v1/onboarding-requests/single/ctn-nl|-be|-de): one body per
 * country, so it lives in this application and not in the shared Core seam. Errors arrive as the seam's error classes.
 */

export type CreateNlOnboardingRequest = components['schemas']['CreateNlOnboardingReq']
export type CreateBeOnboardingRequest = components['schemas']['CreateBeOnboardingReq']
export type CreateDeOnboardingRequest = components['schemas']['CreateDeOnboardingReq']

/** An admin single create's answer: the created request's id and its duplicate-open-request warning, if any. */
export type SingleRequestResult = components['schemas']['SingleRequestResultResp']

/** An admin intake, discriminated by country so each body is checked against its own endpoint's schema. */
export type OnboardingIntake =
  | { country: 'NL'; request: CreateNlOnboardingRequest }
  | { country: 'BE'; request: CreateBeOnboardingRequest }
  | { country: 'DE'; request: CreateDeOnboardingRequest }

export interface CtnOnboarding {
  /**
   * Admin-on-behalf single create: runs the one-row bulk intake, so the applicant's account is an admin invitation.
   * A rejected field is a `ValidationError` whose `blockers[].checkId` is the form field's name, never a `row[N].`
   * address.
   */
  createOnboardingRequestAsAdmin(intake: OnboardingIntake): Promise<SingleRequestResult>
}

/** The form input a country's `identifiers` violation belongs to (the DE triple's number stands for all three). */
const IDENTIFIER_FORM_FIELD: Record<IntakeCountry, string> = {
  NL: 'kvkNumber',
  BE: 'enterpriseNumber',
  DE: 'registerNumber',
}

export function createApiCtnOnboarding(options: ApiDataSourceOptions = {}): CtnOnboarding {
  const client = createBffClient<paths>(options)
  const problems = createProblemMapper(options)
  const { problemMessage, blockersFrom } = problems
  // Annotated, so a call narrows like a throw statement does.
  const fail: ProblemMapper['fail'] = problems.fail
  return {
    async createOnboardingRequestAsAdmin(intake) {
      const { data, error, response } =
        intake.country === 'NL'
          ? await client.POST('/v1/onboarding-requests/single/ctn-nl', { body: intake.request })
          : intake.country === 'BE'
            ? await client.POST('/v1/onboarding-requests/single/ctn-be', { body: intake.request })
            : await client.POST('/v1/onboarding-requests/single/ctn-de', { body: intake.request })
      if (response.status === 400) {
        // The one-row gate reports the country-agnostic `identifiers` list; the form has no such field, only the
        // country's own identifier input(s).
        const identifierField = IDENTIFIER_FORM_FIELD[intake.country]
        throw new ValidationError(
          problemMessage(response, error),
          blockersFrom(error).map((blocker) =>
            blocker.checkId === 'identifiers' ? { ...blocker, checkId: identifierField } : blocker,
          ),
        )
      }
      if (!response.ok) fail(response, error)
      if (!data?.id) {
        throw new ApiError(response.status, 'The admin create answered 201 without the created id')
      }
      return data
    },
  }
}

/** The deterministic in-memory twin over Core's mock queue. */
export const mockCtnOnboarding: CtnOnboarding = {
  createOnboardingRequestAsAdmin({ country, request }) {
    const now = new Date().toISOString()
    // Intake lands in Created, mirroring the real backend; submittedAt stays null until the applicant submits.
    const created = mockRequestQueue.add({
      status: 'Created',
      legalName: request.legalName,
      applicantEmail: request.applicantEmail,
      intakeCountry: country,
      createdAt: now,
      updatedAt: now,
      applicantName: request.applicantName ?? null,
      street: request.street ?? null,
      houseNumber: request.houseNumber ?? null,
      addition: request.addition ?? null,
      postalCode: request.postalCode ?? null,
      city: request.city ?? null,
      countryCode: request.countryCode ?? null,
    })
    // The mock finds no duplicate open request, so it answers no warning.
    return Promise.resolve({ id: created.id!, warning: null })
  },
}

/** The active implementation, chosen by the same build-time rule as the Core seam. */
export const ctnOnboarding: CtnOnboarding =
  dataSourceKind(import.meta.env) === 'mock' ? mockCtnOnboarding : createApiCtnOnboarding(bffSession)
