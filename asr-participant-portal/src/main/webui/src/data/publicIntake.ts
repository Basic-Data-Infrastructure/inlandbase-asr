/**
 * The public registration's anonymous intake client (COMP-256, D5).
 *
 * Deliberately NOT the authenticated `onboardingDataSource` seam: a public
 * registration has no session, no bearer and no openapi-fetch client. It is a
 * plain `fetch` POST to the @PermitAll no-token BFF proxy
 * (AnonymousIntakeProxyResource). Keeping the anonymous path
 * off the authenticated seam makes it structurally impossible to attach a token
 * here.
 *
 * The result is normalised into the RFC 9457 subset the form needs: per-field
 * violations (bare property names in errors[].field) for inline rendering,
 * problem.detail for the form-level banner (notably the 409 duplicate), and
 * problem.type so the form can tell one kind of refusal from another.
 */

/** One field-level violation; `field` is the bare property name (e.g. "kvkNumber"). */
export interface FieldViolation {
  readonly field: string
  /** The backend's English message; kept for diagnostics, never shown. */
  readonly message: string
  /** The message-template key the form words the violation by, when the backend sent one. */
  readonly key?: string
  /** The values the violation names (`max`, ...), for the catalog sentence to fill in. */
  readonly params?: Readonly<Record<string, string>>
}

/** The intake was created (2xx). */
export interface IntakeSuccess {
  readonly ok: true
  /** The created request id, when the intake returned one. */
  readonly id?: string
  /** The applicant account's Keycloak `sub`, when the intake returned one. */
  readonly applicantUserId?: string
}

/** The intake was rejected; carries everything the form maps onto the UI. */
export interface IntakeFailure {
  readonly ok: false
  readonly status: number
  /**
   * problem.type — the refusal's kind (e.g. `urn:asr:problem:active-participant-exists`),
   * or undefined when the body names none.
   */
  readonly type?: string
  /** The problem code: `type`'s segment after its last `:`, the key into the `errors.<code>.default` catalog. */
  readonly code?: string
  /** problem.detail — the form-level banner text (409 duplicate especially). */
  readonly detail?: string
  /** errors[] with bare property names, for 1:1 inline field mapping. */
  readonly fieldErrors: readonly FieldViolation[]
}

export type IntakeResult = IntakeSuccess | IntakeFailure

/** The RFC 9457 subset asr-service answers registration failures with. */
interface ProblemBody {
  type?: string
  detail?: string
  title?: string
  errors?: { field?: string; message?: string; key?: string; params?: Record<string, string> }[]
}

/**
 * The problem code: the type URN's segment after its last `:`. Undefined for no type or `about:blank`,
 * matching portal-shared's seam rule, so an untyped problem falls to the generic sentence.
 */
function problemCode(type: string | undefined): string | undefined {
  if (!type || type === 'about:blank') return undefined
  return type.slice(type.lastIndexOf(':') + 1) || undefined
}

/**
 * POSTs the registration payload to the country's no-token BFF intake endpoint.
 * Never throws for a non-2xx answer — a rejection is returned as an
 * {@link IntakeFailure} so the form renders it; only a transport failure
 * (network down) rejects.
 */
export async function submitRegistration(
  endpoint: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<IntakeResult> {
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    // The marker is what the BFF's cross-site check (CrossSiteRequestFilter)
    // accepts from the SPA, whichever origin the portal is served on.
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'JavaScript',
    },
    body: JSON.stringify(payload),
  })

  if (response.ok) {
    const body = await response.json().catch(() => null)
    return { ok: true, id: body?.request?.id, applicantUserId: body?.request?.applicantUserId }
  }

  const problem = ((await response.json().catch(() => ({}))) ?? {}) as ProblemBody
  const fieldErrors: FieldViolation[] = (problem.errors ?? [])
    .filter((violation): violation is typeof violation & { field: string } => !!violation.field)
    .map((violation) => ({
      field: violation.field,
      message: violation.message ?? '',
      ...(violation.key ? { key: violation.key } : {}),
      ...(violation.params ? { params: violation.params } : {}),
    }))
  return {
    ok: false,
    status: response.status,
    type: problem.type,
    code: problemCode(problem.type),
    detail: problem.detail ?? problem.title,
    fieldErrors,
  }
}
