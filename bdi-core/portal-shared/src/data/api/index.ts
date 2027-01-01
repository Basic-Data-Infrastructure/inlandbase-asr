import createClient from 'openapi-fetch'

import { isSessionGone } from '../../auth'
import { parseRowAddress } from '../../lib/bulkImportOutcome'

import type { paths } from '../api-types.gen'
import type { FieldOption, IntakeCountry, IntakeDescriptor, OnboardingDataSource } from '..'
import { ImportFileError, ImportValidationError, type ImportRowError } from '../importErrors'
import type {
  AdminOnboardingRequest,
  AdmissionSummary,
  CheckOverride,
  EnrichmentRun,
  Evaluation,
  BackgroundTask,
  Evidence,
  EvidenceUploadKind,
  ImportAccepted,
  OnboardingActivity,
  OnboardingNote,
  OnboardingRequest,
  OnboardingSettings,
  ParticipantAssessment,
  ParticipantActivity,
  ParticipantTermination,
  ParticipantProfile,
  ParticipantSummary,
  RecentActivity,
  TermsAndConditions,
  System,
  SystemDetails,
  SystemAuditEntry,
  Judgement,
  JudgementVerdict,
  UserListItem,
  ParticipantUsers,
} from '../types'

/**
 * TDR-CORE-0010 Phase 3: the real seam implementation — a typed openapi-fetch
 * client over the committed contract, calling asr-service through the BFF's
 * /api/v1/* proxy (ADR-00027/00028). The browser authenticates with the
 * session cookie only; the X-Requested-With marker makes the BFF answer a
 * lost session with a session-gone status instead of a cross-origin redirect
 * — which statuses those are is `SESSION_GONE_STATUSES` in src/auth/, not a
 * list repeated here. The BFF's CrossSiteRequestFilter also refuses any
 * POST/PUT/PATCH/DELETE without the marker unless its origin is configured,
 * so this client must send it on every call.
 */

/** The BFF session is gone; onSessionExpired has been asked to re-login. */
export class SessionExpiredError extends Error {
  constructor() {
    super('The session has expired; re-authenticating')
    this.name = 'SessionExpiredError'
  }
}

/** Any non-2xx answer the seam has no richer vocabulary for. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /**
     * The RFC 9457 `type` URN's segment after its last `:`, e.g.
     * `marker-already-applied` for `urn:asr:problem:marker-already-applied`.
     * Undefined when the problem body carries no `type`, or `about:blank`
     * (the shared default for every problem this ticket did not touch).
     */
    readonly code?: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** The problem code the BFF gives a relay it stopped waiting on (`urn:asr:problem:upstream-timeout`). */
const UPSTREAM_TIMEOUT_CODE = 'upstream-timeout'

/**
 * The BFF (or the ingress in front of it) stopped waiting for the backend's
 * answer (504). Unlike an unreachable backend, the request did arrive: it may
 * still have been processed, so the outcome is unknown rather than failed.
 */
export class UpstreamTimeoutError extends ApiError {
  constructor(message: string) {
    super(504, message, UPSTREAM_TIMEOUT_CODE)
    this.name = 'UpstreamTimeoutError'
  }
}

/** asr-service refused the caller outright (403) — a role problem, not a session problem. */
export class ForbiddenError extends ApiError {
  constructor(message: string) {
    super(403, message)
    this.name = 'ForbiddenError'
  }
}

/**
 * One named submit-blocking requirement (COMP-346): asr-service's submit/
 * resubmit guard surfaces each failing check as its own RFC 9457 `errors[]`
 * entry instead of a single UUID-bearing sentence. `messageKey` is present
 * whenever the backend sent one; the UI falls back to `message` (the check's
 * own default text) for any checkId it does not recognise (COMP-347).
 */
export interface SubmitBlocker {
  checkId: string
  messageKey?: string
  message: string
  /** The values the backend's message names (`max`, `identifier`, ...), for a catalog sentence to fill in. */
  params?: Record<string, string>
}

/**
 * A refusal whose problem body named the individual things that are wrong
 * instead of only summarising them. asr-service produces this same RFC 9457
 * `errors[]` shape from two places — the submit/resubmit guard's 409
 * (COMP-346) and Bean Validation's 400 on the edit PUT — so the UI can render
 * both identically. Callers that care only about "was it a conflict" keep
 * matching {@link ConflictError}.
 */
export class NamedProblemError extends ApiError {
  constructor(
    status: number,
    message: string,
    readonly blockers: SubmitBlocker[] = [],
    code?: string,
  ) {
    super(status, message, code)
    this.name = 'NamedProblemError'
  }
}

/** The request collided with current state (409): illegal transition, duplicate intake. */
export class ConflictError extends NamedProblemError {
  constructor(message: string, blockers: SubmitBlocker[] = [], code?: string) {
    super(409, message, blockers, code)
    this.name = 'ConflictError'
  }
}

/**
 * The payload failed the register's own field constraints (400). Its `detail`
 * is only ever "Validation failed"; the individual field violations are the
 * part worth showing, which is why they are parsed out here rather than left
 * inside an opaque message.
 */
export class ValidationError extends NamedProblemError {
  constructor(message: string, blockers: SubmitBlocker[] = []) {
    super(400, message, blockers)
    this.name = 'ValidationError'
  }
}

/** The subset of RFC 9457 ProblemDetails (asr-service's only error body) the UI uses. */
interface ProblemBody {
  type?: string
  title?: string
  detail?: string
  errors?: { field?: string; message?: string; key?: string; column?: string; params?: Record<string, string> }[]
  [key: string]: unknown
}

/**
 * The intake descriptor's option sets as the portals hold them. `code` is `null` on the wire for
 * a value no identifier writes (every option outside DE's register courts) and left off here,
 * where an absent code means the same.
 */
function toFieldOptions(
  raw: Record<string, { value: string; label: string; code: string | null }[]>,
): Readonly<Record<string, readonly FieldOption[]>> {
  return Object.fromEntries(
    Object.entries(raw).map(([field, options]) => [
      field,
      options.map(({ value, label, code }) => (code ? { value, label, code } : { value, label })),
    ]),
  )
}

/** The problem code the ASR gives an oversized import upload; its i18n key lives under `errors.`. */
const TOO_LARGE_IMPORT_CODE = 'bulk-import-upload-too-large'

export interface ApiDataSourceOptions {
  /** Proxy prefix; the default is the BFF origin the SPA is served from. */
  baseUrl?: string
  /** Injection point for tests; the browser's fetch otherwise. */
  fetch?: typeof fetch
  /** Called when the BFF reports the session gone — see `isSessionGone` in src/auth/. */
  onSessionExpired?: () => void
}

/**
 * The typed openapi-fetch client every BFF call goes through: same-origin cookie, and the X-Requested-With marker the
 * BFF needs to answer a lost session with a status and to accept a write. Generic over the contract, so an
 * association's own endpoints are typed from its own OpenAPI.
 */
export function createBffClient<P extends object>(options: ApiDataSourceOptions = {}) {
  return createClient<P>({
    baseUrl: options.baseUrl ?? '/api',
    fetch: options.fetch,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'JavaScript' },
  })
}

/** Maps a BFF answer onto the seam's error vocabulary; shared by the Core data source and an association's own calls. */
export interface ProblemMapper {
  problemMessage(response: Response, error: unknown): string
  problemCode(error: unknown): string | undefined
  importErrorFrom(response: Response, error: unknown): Error
  blockersFrom(error: unknown): SubmitBlocker[]
  /** Throws the seam error for any non-2xx answer; callers handle their expected statuses first. */
  fail(response: Response, error: unknown): never
}

export function createProblemMapper(options: Pick<ApiDataSourceOptions, 'onSessionExpired'> = {}): ProblemMapper {
  const onSessionExpired = options.onSessionExpired ?? (() => {})

  function problemMessage(response: Response, error: unknown): string {
    const body = (typeof error === 'object' ? error : null) as ProblemBody | null
    return body?.detail ?? body?.title ?? `The request failed with HTTP ${response.status}`
  }

  /**
   * The problem `code`: the RFC 9457 `type` URN's segment after its last `:`,
   * e.g. `marker-already-applied`. Undefined for a body with no `type`, or
   * `about:blank` (every problem this ticket did not give a dedicated type).
   */
  function problemCode(error: unknown): string | undefined {
    const body = (typeof error === 'object' ? error : null) as ProblemBody | null
    const type = body?.type
    if (!type || type === 'about:blank') return undefined
    const lastColon = type.lastIndexOf(':')
    return lastColon === -1 ? type : type.slice(lastColon + 1)
  }

  /**
   * Maps every non-2xx answer onto the seam's error vocabulary. Callers handle
   * their own expected statuses (404 → undefined) before falling through here.
   */
  /**
   * The all-or-nothing import addresses row failures as `errors[].field =
   * "row[N].<column>"` (asr-service GlobalExceptionMapper); a 400 without row
   * errors is a whole-file rejection (unreadable workbook, missing header).
   */
  function importErrorFrom(response: Response, error: unknown): Error {
    const body = (typeof error === 'object' ? error : null) as ProblemBody | null
    const rowErrors: ImportRowError[] = (body?.errors ?? [])
      .flatMap((violation) => {
        const address = parseRowAddress(violation.field ?? '')
        if (!address) return []
        return [
          {
            row: address.row,
            column: violation.column ?? address.field,
            message: violation.message,
            key: violation.key,
            params: violation.params,
          },
        ]
      })
    if (rowErrors.length > 0) return new ImportValidationError(rowErrors)
    // A 413 with no problem type was refused before it reached the ASR — the
    // ingress answers an oversized body with its own HTML page — so it can only
    // mean the file is too large.
    const code = problemCode(error) ?? (response.status === 413 ? TOO_LARGE_IMPORT_CODE : undefined)
    const detail = typeof body?.detail === 'string' ? body.detail.trim() : undefined
    const params: Record<string, unknown> = {}
    if (body) {
      for (const [key, value] of Object.entries(body)) {
        if (!['type', 'title', 'detail', 'status', 'instance', 'errors'].includes(key) && value !== undefined) {
          params[key] = value
        }
      }
    }
    return new ImportFileError(
      problemMessage(response, error),
      detail || undefined,
      code,
      Object.keys(params).length > 0 ? params : undefined,
    )
  }

  /**
   * The named entries a problem body carries: submit-blocking checks on a 409
   * (COMP-346) and field violations on a validation 400, which share one wire
   * shape. Only entries with both a field and a message qualify, so a body with
   * an empty or unrelated `errors[]` yields none and the UI falls back to plain
   * message rendering (COMP-347).
   */
  function blockersFrom(error: unknown): SubmitBlocker[] {
    const body = (typeof error === 'object' ? error : null) as ProblemBody | null
    return (body?.errors ?? [])
      .filter((violation) => (violation.field ?? '').trim() !== '' && (violation.message ?? '').trim() !== '')
      .map((violation) => ({
        checkId: violation.field!,
        messageKey: violation.key,
        message: violation.message!,
        params: violation.params,
      }))
  }

  function fail(response: Response, error: unknown): never {
    if (isSessionGone(response.status)) {
      onSessionExpired()
      throw new SessionExpiredError()
    }
    const message = problemMessage(response, error)
    if (response.status === 403) throw new ForbiddenError(message)
    // Any 504 is a timeout, whether the BFF named it or the ingress answered with its own HTML page.
    if (response.status === 504) throw new UpstreamTimeoutError(message)
    if (response.status === 409) throw new ConflictError(message, blockersFrom(error), problemCode(error))
    // The bulk import handles its own row-shaped 400 before reaching here.
    if (response.status === 400) throw new ValidationError(message, blockersFrom(error))
    throw new ApiError(response.status, message, problemCode(error))
  }

  return { problemMessage, problemCode, importErrorFrom, blockersFrom, fail }
}

export function createApiOnboardingDataSource(
  options: ApiDataSourceOptions = {},
): OnboardingDataSource {
  const client = createBffClient<paths>(options)
  const problems = createProblemMapper(options)
  const { importErrorFrom } = problems
  // Annotated, so a call narrows like a throw statement does.
  const fail: ProblemMapper['fail'] = problems.fail

  return {
    async listOnboardingRequests(): Promise<AdminOnboardingRequest[]> {
      const { data, error, response } = await client.GET('/v1/onboarding-requests')
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async getOnboardingRequest(requestId: string): Promise<AdminOnboardingRequest | undefined> {
      // Called only from admin screens, so the reader is always an association
      // admin: the backend's byId dispatches on that role and answers with the
      // admin shape. `getMyOnboardingRequest` below hits the same endpoint as
      // the owning requestor and asserts the other member instead.
      const { data, error, response } = await client.GET('/v1/onboarding-requests/{requestId}', {
        params: { path: { requestId } },
      })
      if (response.status === 404) return undefined
      if (!response.ok) fail(response, error)
      return data as AdminOnboardingRequest | undefined
    },

    async listMyOnboardingRequests(): Promise<OnboardingRequest[]> {
      const { data, error, response } = await client.GET('/v1/onboarding-requests/mine')
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async getMyOnboardingRequest(requestId: string): Promise<OnboardingRequest | undefined> {
      // Same owner-scoped by-id endpoint the admin read uses; the backend serves
      // the owning requestor their own request and refuses anyone else's. For
      // THIS "my" read, a 403 (not the caller's) is indistinguishable from a 404
      // (unknown) — both mean "you don't have this application" — so both surface
      // as undefined rather than leaking existence or blanking the page.
      //
      // Called only from the applicant's own screens, so the reader is always
      // the owning requestor: the backend answers with the applicant shape,
      // never the admin one `getOnboardingRequest` above asserts.
      const { data, error, response } = await client.GET('/v1/onboarding-requests/{requestId}', {
        params: { path: { requestId } },
      })
      if (response.status === 404 || response.status === 403) return undefined
      if (!response.ok) fail(response, error)
      return data as OnboardingRequest | undefined
    },

    async lookupIntakeEntry(country: IntakeCountry): Promise<string> {
      // @PermitAll on asr-service, relayed token-free by the BFF's anonymous
      // intake proxy — safe to call from the unauthenticated landing page.
      const { data, error, response } = await client.GET('/v1/onboarding/intake', {
        params: { query: { country } },
      })
      if (!response.ok) fail(response, error)
      if (!data?.entryUrl) {
        throw new ApiError(response.status, 'The intake descriptor answered without an entryUrl')
      }
      return data.entryUrl
    },

    async lookupIntakeDescriptor(country: IntakeCountry): Promise<IntakeDescriptor> {
      // Same endpoint as lookupIntakeEntry, kept as a separate call rather than
      // widening that one's return shape: most callers (the country switcher)
      // want only entryUrl, and this one field-options half is asked for by a
      // single caller (the DE register-court dropdown, COMP-810).
      const { data, error, response } = await client.GET('/v1/onboarding/intake', {
        params: { query: { country } },
      })
      if (!response.ok) fail(response, error)
      if (!data?.entryUrl) {
        throw new ApiError(response.status, 'The intake descriptor answered without an entryUrl')
      }
      return { entryUrl: data.entryUrl, fieldOptions: toFieldOptions(data.fieldOptions) }
    },

    async lookupEditRoute(country: IntakeCountry): Promise<string> {
      const { data, error, response } = await client.GET('/v1/onboarding/edit', {
        params: { query: { country } },
      })
      if (!response.ok) fail(response, error)
      if (!data?.editUrl) {
        throw new ApiError(response.status, 'The edit descriptor answered without an editUrl')
      }
      return data.editUrl
    },

    async submitMyOnboardingRequest(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/submit',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async resubmitMyOnboardingRequest(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/resubmit',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async cancelMyOnboardingRequest(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/cancel',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async confirmHolderOnboardingRequest(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/confirm-holder',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async declineHolderOnboardingRequest(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/decline-holder',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async uploadEvidenceDocument(
      requestId: string,
      identifierId: string,
      file: File,
      kind?: EvidenceUploadKind,
    ): Promise<Evidence> {
      const { data, error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence',
        {
          params: { path: { requestId, identifierId } },
          // The generated type names the part; the serializer produces the real
          // multipart body (fetch adds the boundary itself), exactly as the bulk
          // import upload does.
          body: { file: '' },
          bodySerializer: () => {
            const form = new FormData()
            form.append('file', file)
            if (kind) form.append('kind', kind)
            return form
          },
        },
      )
      if (!response.ok) fail(response, error)
      if (!data) {
        throw new ApiError(response.status, 'The evidence upload answered 200 without the evidence')
      }
      return data
    },

    async getCurrentTerms(locale?: string): Promise<TermsAndConditions> {
      const current = await client.GET('/v1/terms-and-conditions/current', {
        params: { query: { lang: locale } },
      })
      if (!current.response.ok) fail(current.response, current.error)
      if (!current.data) {
        throw new ApiError(current.response.status, 'The Terms & Conditions lookup answered without a result')
      }
      return current.data
    },

    async getCurrentTermsDocument(locale?: string): Promise<Blob> {
      // Two hops: the current-version metadata carries the backing document
      // id, then the document endpoint serves the PDF bytes. Both are readable
      // by any authenticated user.
      const current = await this.getCurrentTerms(locale)
      const documentId = current.documentId
      if (!documentId) {
        // A 2xx with no current version (no documentId) is not an HTTP failure —
        // it is an empty catalogue. Signal it as its own condition rather than
        // an ApiError, whose contract is a non-2xx status.
        throw new Error('No current Terms & Conditions version is set')
      }
      const { data, error, response } = await client.GET('/v1/documents/{id}', {
        params: { path: { id: documentId } },
        // The document endpoint serves application/octet-stream by contract; ask
        // for the PDF explicitly, exactly as the demo does.
        headers: { Accept: 'application/pdf, */*' },
        parseAs: 'blob',
      })
      if (!response.ok) fail(response, error)
      if (!(data instanceof Blob)) {
        throw new ApiError(response.status, 'The Terms & Conditions download answered without a document')
      }
      // Re-type the bytes as a PDF so the browser renders them in the new tab
      // instead of downloading an octet-stream (the demo does the same).
      return new Blob([data], { type: 'application/pdf' })
    },

    async downloadDocument(id: string): Promise<Blob> {
      const { data, error, response } = await client.GET('/v1/documents/{id}', {
        params: { path: { id } },
        headers: { Accept: 'application/pdf, */*' },
        parseAs: 'blob',
      })
      if (!response.ok) fail(response, error)
      if (!(data instanceof Blob)) {
        throw new ApiError(response.status, 'The document download answered without bytes')
      }
      // Unlike getCurrentTermsDocument (always a PDF), a generic document can be
      // anything an applicant uploaded. Fetch already sets the blob's type from
      // the response's real Content-Type header (which DocumentResource sets from
      // the stored document's own contentType), so pass it through as-is instead
      // of forcing application/pdf — the preview modal relies on this type to
      // decide between an inline render and a download-only degrade.
      return data
    },

    async listTermsAndConditions(): Promise<TermsAndConditions[]> {
      const { data, error, response } = await client.GET('/v1/terms-and-conditions')
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async createTermsAndConditions(
      version: string,
      locale: string,
      file: File,
    ): Promise<TermsAndConditions> {
      const { data, error, response } = await client.POST('/v1/terms-and-conditions', {
        body: { version: '', locale: '', file: '' },
        bodySerializer: () => {
          const form = new FormData()
          form.append('version', version)
          form.append('locale', locale)
          form.append('file', file)
          return form
        },
      })
      if (!response.ok) fail(response, error)
      if (!data) throw new ApiError(response.status, 'The T&C creation answered without the result')
      return data
    },

    async updateTermsAndConditions(id: string, version: string): Promise<TermsAndConditions> {
      const { data, error, response } = await client.PUT('/v1/terms-and-conditions/{id}', {
        params: { path: { id } },
        body: { version: '' },
        bodySerializer: () => {
          const form = new FormData()
          form.append('version', version)
          return form
        },
      })
      if (!response.ok) fail(response, error)
      if (!data) throw new ApiError(response.status, 'The T&C update answered without the result')
      return data
    },

    async setCurrentTermsAndConditions(id: string): Promise<void> {
      const { error, response } = await client.POST('/v1/terms-and-conditions/{id}/current', {
        params: { path: { id } },
      })
      if (!response.ok) fail(response, error)
    },

    async getEvaluation(requestId: string): Promise<Evaluation | undefined> {
      const { data, error, response } = await client.GET(
        '/v1/onboarding-requests/{requestId}/evaluation',
        { params: { path: { requestId } } },
      )
      if (response.status === 404) return undefined
      if (!response.ok) fail(response, error)
      return data
    },

    async importOnboardingRequests(file: File): Promise<ImportAccepted> {
      const { data, error, response } = await client.POST('/v1/onboarding-requests/import', {
        // The generated type names the part; the serializer produces the real
        // multipart body (fetch adds the boundary itself).
        body: { file: '' },
        bodySerializer: () => {
          const form = new FormData()
          form.append('file', file)
          return form
        },
      })
      if (response.status === 400 || response.status === 413) throw importErrorFrom(response, error)
      if (!response.ok) fail(response, error)
      if (!data) throw new ApiError(response.status, 'The bulk import answered without its task')
      // The upload is answered once every row passed its checks; the rows are
      // committed by a Background Task (TDR-CORE-0085), which the caller follows
      // through listBackgroundTasks.
      return data
    },

    async listBackgroundTasks(): Promise<BackgroundTask[]> {
      const { data, error, response } = await client.GET('/v1/background-tasks')
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async downloadImportTemplate(): Promise<Blob> {
      // The response is a binary .xlsx, not JSON: parseAs 'blob' hands us the
      // workbook bytes for the browser to save.
      const { data, error, response } = await client.GET(
        '/v1/onboarding-requests/import/template',
        { parseAs: 'blob' },
      )
      if (!response.ok) fail(response, error)
      if (!(data instanceof Blob)) {
        throw new ApiError(response.status, 'The template download answered without a workbook')
      }
      return data
    },

    async approve(
      requestId: string,
      reason: string,
      overrides: CheckOverride[] = [],
    ): Promise<AdmissionSummary> {
      const { data, error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/approve',
        { params: { path: { requestId } }, body: { reason, overrides } },
      )
      if (!response.ok) fail(response, error)
      // Approve is the one lifecycle verb answering a body: the admission
      // summary the details screen confirms with.
      return data as AdmissionSummary
    },

    async reject(requestId: string, note: string): Promise<void> {
      const { error, response } = await client.POST('/v1/onboarding-requests/{requestId}/reject', {
        params: { path: { requestId } },
        body: { note },
      })
      if (!response.ok) fail(response, error)
    },

    async sendBack(requestId: string, note?: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/send-back',
        { params: { path: { requestId } }, body: { note } },
      )
      if (!response.ok) fail(response, error)
    },

    async archive(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/archive',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async flag(requestId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST('/v1/onboarding-requests/{requestId}/flag', {
        params: { path: { requestId } },
        body: { reason },
      })
      if (!response.ok) fail(response, error)
    },

    async unflag(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/unflag',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async verifyIdentifier(requestId: string, identifierId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify',
        { params: { path: { requestId, identifierId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    async rejectIdentifier(requestId: string, identifierId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/reject',
        { params: { path: { requestId, identifierId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    async verifyDecision(requestId: string, decisionId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/decisions/{decisionId}/verify',
        { params: { path: { requestId, decisionId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    async rejectDecision(requestId: string, decisionId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/decisions/{decisionId}/reject',
        { params: { path: { requestId, decisionId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    async approveEvidence(requestId: string, evidenceId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve',
        { params: { path: { requestId, evidenceId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    async rejectEvidence(requestId: string, evidenceId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/reject',
        { params: { path: { requestId, evidenceId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    async expireEvidence(requestId: string, evidenceId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/expire',
        { params: { path: { requestId, evidenceId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    async recordJudgement(
      requestId: string,
      checkId: string,
      verdict: JudgementVerdict,
      rationale: string,
      examinedEvidenceId?: string,
    ): Promise<Judgement> {
      const { data, error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/checks/{checkId}/judgement',
        {
          params: { path: { requestId, checkId } },
          body: { verdict, rationale, examinedEvidenceId },
        },
      )
      if (!response.ok) fail(response, error)
      return data as Judgement
    },

    async expireJudgement(requestId: string, checkId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/checks/{checkId}/judgement/expire',
        { params: { path: { requestId, checkId } }, body: { reason } },
      )
      if (!response.ok) fail(response, error)
    },

    // No endpoint for an administrator's own upload, nor for linking documents to a review answer, yet.
    async uploadAdminDocument(): Promise<Evidence> {
      throw new Error('Uploading a document as an administrator is not available on the service yet.')
    },

    async reopenDecision(): Promise<void> {
      throw new Error('Reopening an answered review step is not available on the service yet.')
    },

    async listReviewDocumentLinks(): Promise<Record<string, string[]>> {
      return {}
    },

    async linkReviewDocuments(): Promise<void> {
      throw new Error('Linking documents to a review answer is not available on the service yet.')
    },

    async enrichNow(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/enrich',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async getLatestEnrichmentRun(requestId: string): Promise<EnrichmentRun | undefined> {
      const { data, error, response } = await client.GET(
        '/v1/onboarding-requests/{requestId}/enrichment-run',
        { params: { path: { requestId } } },
      )
      if (response.status === 404) return undefined
      if (!response.ok) fail(response, error)
      return data
    },

    async listNotes(requestId: string): Promise<OnboardingNote[]> {
      const { data, error, response } = await client.GET(
        '/v1/onboarding-requests/{requestId}/notes',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async addNote(requestId: string, text: string): Promise<OnboardingNote> {
      const { data, error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/notes',
        { params: { path: { requestId } }, body: { text } },
      )
      if (!response.ok || !data) fail(response, error)
      return data
    },

    async listActivity(requestId: string): Promise<OnboardingActivity[]> {
      const { data, error, response } = await client.GET(
        '/v1/onboarding-requests/{requestId}/activity',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async listRecentActivity(limit: number): Promise<RecentActivity[]> {
      const { data, error, response } = await client.GET(
        '/v1/onboarding-requests/activity',
        { params: { query: { limit } } },
      )
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async sendReminder(requestId: string): Promise<void> {
      const { error, response } = await client.POST(
        '/v1/onboarding-requests/{requestId}/remind',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async deleteRequest(requestId: string): Promise<void> {
      const { error, response } = await client.DELETE(
        '/v1/onboarding-requests/{requestId}',
        { params: { path: { requestId } } },
      )
      if (!response.ok) fail(response, error)
    },

    async listMyParticipants(): Promise<ParticipantSummary[]> {
      const { data, error, response } = await client.GET('/v1/participants/mine')
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async listAllParticipants(): Promise<ParticipantSummary[]> {
      const { data, error, response } = await client.GET('/v1/participants')
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async getParticipantProfile(participantId: string): Promise<ParticipantProfile | undefined> {
      // OwnParticipantGuard answers an unknown id and another organization's id
      // identically (404) — a path id that exists but belongs to someone else is
      // indistinguishable from one that does not exist. A 403 (unparseable/empty
      // claim) means the same thing to this caller: no such participant of theirs.
      //
      // Collapsing 403 and 404 here is DELIBERATE and must stay (COMP-408): telling
      // them apart in the browser would leak whether a participant id exists. Do not
      // "fix" this by surfacing the status.
      //
      // The cost is diagnostic, so pay it in the right place: the distinction is
      // asserted on the API instead, in ParticipantResourceTest
      // (byId_callerWithNoOrganizationClaim_failsWith403_notWith404 and its list
      // counterpart). When a not-found page is lying to you — most often because
      // admission never seated the caller in a Keycloak organization — read the HTTP
      // status there rather than guessing from the rendered page. Diagnosing that
      // from the UI alone once cost hours and produced a wrong root cause (COMP-397).
      const { data, error, response } = await client.GET('/v1/participants/{participantId}', {
        params: { path: { participantId } },
      })
      if (response.status === 404 || response.status === 403) return undefined
      if (!response.ok) fail(response, error)
      return data
    },

    async getParticipantProfileForAdmin(participantId: string): Promise<ParticipantProfile | undefined> {
      // Same endpoint as getParticipantProfile — the backend's own role check
      // is what admits an association-admin to a participant they do not
      // hold, not anything client-side. A 404 here means the id is unknown;
      // an unauthorised caller cannot reach this method's only caller.
      const { data, error, response } = await client.GET('/v1/participants/{participantId}', {
        params: { path: { participantId } },
      })
      if (response.status === 404) return undefined
      if (!response.ok) fail(response, error)
      return data
    },

    async suspendParticipant(participantId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST('/v1/participants/{participantId}/suspend', {
        params: { path: { participantId } },
        body: { reason },
      })
      if (!response.ok) fail(response, error)
    },

    async reactivateParticipant(participantId: string, reason: string, motivation: string): Promise<void> {
      const { error, response } = await client.POST('/v1/participants/{participantId}/reactivate', {
        params: { path: { participantId } },
        body: { reason, motivation },
      })
      if (!response.ok) fail(response, error)
    },

    terminateParticipant(): Promise<void> {
      return Promise.reject(new Error('No terminate endpoint yet: terminating a participant is a backend ask'))
    },

    cancelParticipantTermination(): Promise<void> {
      return Promise.reject(new Error('No terminate endpoint yet: cancelling a termination is a backend ask'))
    },

    listParticipantTerminations(): Promise<ParticipantTermination[]> {
      return Promise.resolve([])
    },

    async listParticipantActivity(participantId: string): Promise<ParticipantActivity[]> {
      const { data, error, response } = await client.GET(
        '/v1/participants/{participantId}/activities',
        { params: { path: { participantId } } },
      )
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async getMySystemDetails(systemId: string): Promise<SystemDetails | undefined> {
      const { data, error, response } = await client.GET('/v1/systems/{id}', {
        params: { path: { id: systemId } },
      })
      if (response.status === 404 || response.status === 403) return undefined
      if (!response.ok) fail(response, error)
      return data
    },

    async updateMySystem(systemId: string, name: string, note?: string): Promise<System> {
      const { data, error, response } = await client.PUT('/v1/systems/{id}', {
        params: { path: { id: systemId } },
        body: { name, note },
      })
      if (!response.ok) fail(response, error)
      if (!data) throw new ApiError(response.status, 'The system update answered without the result')
      return data
    },

    async archiveMySystem(systemId: string, reason: string): Promise<void> {
      const { error, response } = await client.DELETE('/v1/systems/{id}', {
        params: { path: { id: systemId } },
        body: { reason },
      })
      if (!response.ok) fail(response, error)
    },

    async suspendMySystem(systemId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST('/v1/systems/{id}/suspend', {
        params: { path: { id: systemId } },
        body: { reason },
      })
      if (!response.ok) fail(response, error)
    },

    async unsuspendMySystem(systemId: string, reason: string): Promise<void> {
      const { error, response } = await client.POST('/v1/systems/{id}/unsuspend', {
        params: { path: { id: systemId } },
        body: { reason },
      })
      if (!response.ok) fail(response, error)
    },

    async createMySystem(participantId: string, name: string, note?: string): Promise<System> {
      const { data, error, response } = await client.POST('/v1/systems', {
        body: { participantId, name, note },
      })
      if (!response.ok) fail(response, error)
      if (!data) throw new ApiError(response.status, 'The system creation answered without the result')
      return data
    },

    async listMySystems(participantId: string): Promise<System[] | undefined> {
      // Same 404/403-collapsing convention as getParticipantProfile: the ownership
      // guard behind this endpoint answers an unknown id and a not-mine id
      // identically, and this caller must not be able to tell them apart.
      const { data, error, response } = await client.GET('/v1/systems', {
        params: { query: { participantId } },
      })
      if (response.status === 404 || response.status === 403) return undefined
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    async listAllSystems(): Promise<System[]> {
      const { data, error, response } = await client.GET('/v1/systems')
      if (!response.ok) fail(response, error)
      return data ?? []
    },

    // No users endpoint exists yet (a backend ask): the users page reads `undefined` as "not available here" and keeps
    // its coming-soon card, so the real stack sends no request and shows no error.
    listAllUsers(): Promise<UserListItem[] | undefined> {
      return Promise.resolve(undefined)
    },

    listMyParticipantUsers(): Promise<ParticipantUsers | undefined> {
      return Promise.resolve(undefined)
    },

    inviteParticipantUser(): Promise<void> {
      return Promise.reject(new Error('No participant users endpoint yet: inviting a user is a backend ask'))
    },

    changeParticipantUser(): Promise<void> {
      return Promise.reject(new Error('No participant users endpoint yet: changing a user is a backend ask'))
    },

    forceUserPasswordReset(): Promise<void> {
      return Promise.reject(new Error('No user-management endpoint yet: a forced password reset is a backend ask'))
    },

    resetUserCredentials(): Promise<void> {
      return Promise.reject(new Error('No user-management endpoint yet: a sign-in method reset is a backend ask'))
    },

    revokeUserAccess(): Promise<void> {
      return Promise.reject(new Error('No user-management endpoint yet: revoking access is a backend ask'))
    },

    resendUserInvitation(): Promise<void> {
      return Promise.reject(new Error('No user-management endpoint yet: resending an invitation is a backend ask'))
    },

    // No endpoint sends these yet (a backend ask): the participant detail leaves their rows out.
    getParticipantDetailAsks(): Promise<undefined> {
      return Promise.resolve(undefined)
    },

    listParticipantUserActivity() {
      return Promise.resolve([])
    },

    refetchParticipantRegister(): Promise<void> {
      return Promise.reject(new Error('No participant register refetch endpoint yet: a backend ask'))
    },

    // No assessment endpoints yet (a backend ask): a participant shows its admission only, and nothing starts.
    listParticipantAssessments(): Promise<ParticipantAssessment[]> {
      return Promise.resolve([])
    },

    getParticipantAssessment(): Promise<undefined> {
      return Promise.resolve(undefined)
    },

    startReassessment(): Promise<ParticipantAssessment> {
      return Promise.reject(new Error('No reassessment endpoint yet: a backend ask'))
    },

    resumeReassessment(): Promise<void> {
      return Promise.reject(new Error('No reassessment endpoint yet: a backend ask'))
    },

    requestAssessmentInformation(): Promise<void> {
      return Promise.reject(new Error('No reassessment endpoint yet: a backend ask'))
    },

    getMyInformationRequest(): Promise<undefined> {
      return Promise.resolve(undefined)
    },

    answerMyInformationRequest(): Promise<void> {
      return Promise.reject(new Error('No reassessment endpoint yet: a backend ask'))
    },

    closeReassessment(): Promise<void> {
      return Promise.reject(new Error('No reassessment endpoint yet: a backend ask'))
    },

    async getOnboardingSettings(): Promise<OnboardingSettings> {
      const { data, error, response } = await client.GET('/v1/onboarding/settings')
      if (!response.ok) fail(response, error)
      if (!data) throw new ApiError(response.status, 'The onboarding settings answered without a body')
      return data
    },

    async getSystemAuditTrail(systemId: string): Promise<SystemAuditEntry[]> {
      const { data, error, response } = await client.GET('/v1/systems/{id}/audit-trail', {
        params: { path: { id: systemId } },
      })
      if (response.status === 404 || response.status === 403) return []
      if (!response.ok) fail(response, error)
      return data ?? []
    },
  }
}
