/**
 * GET /api/me got no response at all: the fetch itself rejected (a dropped
 * connection, a restarting proxy, a timeout). That says nothing about the
 * session, unlike a server that answered with a failure status.
 */
export class IdentityUnreachableError extends Error {
  readonly cause: unknown

  constructor(cause: unknown) {
    super(`GET /api/me got no response: ${cause instanceof Error ? cause.message : String(cause)}`)
    this.cause = cause
    this.name = 'IdentityUnreachableError'
  }
}
