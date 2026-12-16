import { isMockBuild } from '@/data/dataSource'
import {
  addMockRevokedSignatory,
  mockCancelledBy,
  mockRevokedSignatories,
  mockSignatoryInvitation,
  setMockSignatoryInvitation,
} from '@/data/mock'

/**
 * Where an invitation stands: open until the signatory accepts it, or until it runs out. A withdrawn invitation is
 * gone, so it has no status here.
 */
export type InvitationStatus = 'pending' | 'accepted' | 'expired'

/** The signatory a requestor invited to check, sign and submit the request. */
export interface SignatoryInvitation {
  fullName: string
  email: string
  /** Absent means open (pending). */
  status?: InvitationStatus
}

/**
 * The invitation the requestor sent for this request, or null. MOCK DESIGN: the backend will carry it on the request
 * (backend ask); until then only the mock knows it, so a real build always reads null.
 */
export function signatoryInvitationOf(requestId: string | undefined): SignatoryInvitation | null {
  return isMockBuild(import.meta.env) ? mockSignatoryInvitation(requestId) : null
}

/**
 * MOCK DESIGN: remembers the sent invitation, so the status page and the list can say the request waits for it.
 * Choosing someone else, or signing yourself, ends the old signatory's access to the request; sending again to the
 * same address does not.
 */
export function rememberSignatoryInvitation(requestId: string, invitation: SignatoryInvitation | null): void {
  if (!isMockBuild(import.meta.env)) return
  const before = mockSignatoryInvitation(requestId)
  const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  if (before && (!invitation || !sameAddress(before.email, invitation.email))) {
    addMockRevokedSignatory(requestId, { ...pick(before), reason: 'replaced', at: new Date().toISOString() })
  }
  setMockSignatoryInvitation(requestId, invitation)
}

/** A signatory who lost access to a request: replaced by the requestor, or they would not sign. */
export interface RevokedSignatory {
  fullName: string
  email: string
  reason: 'replaced' | 'refused'
  /** When they lost access, ISO date-time. */
  at: string
  /** Why they would not sign, when they said so: optional. */
  note?: string
}

/** The signatories who lost access to this request, newest first. MOCK DESIGN: the backend will carry them (backend ask). */
export function revokedSignatoriesOf(requestId: string | undefined): readonly RevokedSignatory[] {
  return isMockBuild(import.meta.env) ? mockRevokedSignatories(requestId) : []
}

/**
 * The signatory will not sign: they lose access, the request stays open and the requestor picks someone else.
 * MOCK DESIGN: the backend will do this (backend ask).
 */
export function refuseToSign(requestId: string, note = ''): void {
  if (!isMockBuild(import.meta.env)) return
  const invited = mockSignatoryInvitation(requestId)
  if (!invited) return
  addMockRevokedSignatory(requestId, {
    ...pick(invited),
    reason: 'refused',
    at: new Date().toISOString(),
    ...(note ? { note } : {}),
  })
  setMockSignatoryInvitation(requestId, null)
}

function pick({ fullName, email }: SignatoryInvitation): { fullName: string; email: string } {
  return { fullName, email }
}

/**
 * The name of the other person who cancelled this request (the signatory, seen by the requestor, or the other way
 * round), or null when the viewer cancelled it. MOCK DESIGN: the backend will carry it (backend ask).
 */
export function cancelledByOf(requestId: string | undefined): string | null {
  return isMockBuild(import.meta.env) ? mockCancelledBy(requestId) : null
}
