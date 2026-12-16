import type { AttributeValidationStatus, Evidence, NameResolution, OnboardingStatus } from '../data'
import { actorNaming, type ActorRef } from './actorLabel'
import { formatDateTime } from './format'
import { TERMINAL_STATUSES } from './requestQueue'

/**
 * A minimal, schema-agnostic translate function shape — just enough to call
 * `t(key)` / `t(key, values)`. Deliberately narrower than vue-i18n's
 * `ComposerTranslation<Schema, Locale>`: that type is parameterized on the
 * exact locale union a given i18n instance was created with, so a caller
 * holding `i18n.global.t` (locale-typed) and a caller holding a component's
 * `useI18n().t` (untyped/generic) would otherwise be structurally
 * incompatible with each other for no reason this module cares about.
 */
export type Translate = (key: string, values?: Record<string, unknown>) => string

/**
 * The one evidence vocabulary, shared by the admin request-details view and
 * the participant's own profile (COMP-397, hoisted from COMP-386/D5's
 * prototype).
 *
 * 1. NAMESPACE — lives at the neutral top-level `evidence.*`, not the admin
 *    request-details `details.*` namespace. A participant screen reading
 *    admin-namespaced keys would couple two surfaces that have no reason to
 *    move together.
 *
 * 2. ALL 14 known evidence type constants have keys, including `OnboardingApproval`
 *    ("Accepted by the register" / "Geaccepteerd door het register").
 *
 * 3. VOICE — status and type read identically to both audiences (one set of
 *    strings). Only `source` forks: `evidence.source.*` (register-side voice)
 *    and `evidence.sourceSelf.*` ("Provided by you"). An admin's evidence reads
 *    "Added by admin" in both voices.
 *
 * The unmapped-type fallback is not hypothetical: the evidence type is a
 * free-form String core does not enumerate exhaustively — a marketplace or
 * country plugin can record a kind with no key here. What that fallback
 * should SAY depends on the audience, which is why {@link evidenceTypeLabel}
 * takes the same {@link EvidenceVoice} the
 * source line does — see its own comment.
 */

/**
 * Whose voice a label is written in — the register talking about a participant
 * (`register`, the admin views) or the register talking TO that participant
 * (`self`, the own-organisation profile).
 */
export type EvidenceVoice = 'register' | 'self'

/**
 * The label for an evidence type. The unmapped fallback forks on voice, and
 * deliberately so:
 *   - `self` renders the neutral `evidence.type.unknown`, because leaking an
 *     internal constant like `OnboardingApproval` at a participant is noise
 *     they cannot act on.
 *   - `register` renders the RAW constant, because an admin triaging an
 *     unmapped type needs to know which one it was; substituting "Verification
 *     record" there would destroy the only clue on screen.
 */
export function evidenceTypeLabel(
  t: Translate,
  te: (key: string) => boolean,
  type: string | undefined,
  voice: EvidenceVoice,
): string {
  if (type && te(`evidence.type.${type}`)) return t(`evidence.type.${type}`)
  return voice === 'self' ? t('evidence.type.unknown') : (type ?? '')
}

/**
 * The label for one evidence `details` field, from the catalog `namespace` the
 * surface owns: `evidenceDetails.fields` for the evidence details modal,
 * `details.evidenceModal.field` for the admin check evidence modal. The two
 * word some fields differently. An unknown field (a plugin's own) is humanized
 * from its camelCase name rather than shown as a raw identifier, under either
 * namespace.
 */
export function evidenceFieldLabel(
  t: Translate,
  te: (key: string) => boolean,
  namespace: string,
  field: string,
): string {
  const key = `${namespace}.${field}`
  if (te(key)) return t(key)
  const spaced = field.replace(/([A-Z])/g, ' $1').replace(/[-_]/g, ' ').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/**
 * The reason to show for an evidence row: the translation of its `reasonCode`
 * when this portal knows the code, otherwise the backend's own readable
 * `reason`. Only the code is ever looked up as a message key — `reason` is
 * free text (an admin's rationale, a register's summary) and renders verbatim,
 * so text that happens to look like a key is never swapped for UI copy.
 */
export function evidenceReasonLabel(
  t: Translate,
  te: (key: string) => boolean,
  evidence: Pick<Evidence, 'reason' | 'reasonCode'>,
): string | undefined {
  const key = evidence.reasonCode ? `evidence.reasonCode.${evidence.reasonCode}` : undefined
  if (key && te(key)) return t(key)
  return evidence.reason ?? undefined
}

/**
 * The reason an evidence panel heads its fields with, or undefined when there
 * is none or the evidence's own `details` already show that text — an admin
 * judgement's details provider repeats `reason` as `details.rationale`, and
 * the same words twice is noise. A row with a reason is worth opening even
 * when its `details` are empty, as a register extract the register rejected is.
 */
export function evidenceReasonRow(
  t: Translate,
  te: (key: string) => boolean,
  evidence: Pick<Evidence, 'reason' | 'reasonCode' | 'details'>,
): string | undefined {
  const details = evidence.details as Record<string, unknown> | undefined
  if (evidence.reason && details && Object.values(details).includes(evidence.reason)) return undefined
  return evidenceReasonLabel(t, te, evidence)
}

/** The label for how the evidence was obtained, in the reader's own voice; "Added by admin" in either voice. */
export function evidenceSourceLabel(
  t: Translate,
  source: string | undefined,
  voice: EvidenceVoice,
): string {
  if (!source) return ''
  const selfVoiced = voice === 'self' && source !== 'ByAdmin'
  return t(`${selfVoiced ? 'evidence.sourceSelf' : 'evidence.source'}.${source}`)
}

/**
 * The actor an evidence `details` value names, or undefined when it names none. A details provider names an
 * actor (`judgedBy`, `signedBy`, …) as one `{id, name, resolution}` object — the same shape as an evidence's
 * `createdBy` — so any field of that shape reads as an actor, with no list of actor keys to keep in step.
 */
export function evidenceDetailActor(value: unknown): ActorRef | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const { id, name, resolution } = value as Record<string, unknown>
  if (typeof id !== 'string' || typeof resolution !== 'string') return undefined
  return { id, name: typeof name === 'string' ? name : null, resolution: resolution as NameResolution }
}

/**
 * Whether `key` is only another actor's id over again: the actor field already carries that id, and names the
 * actor by it when there is no name — so `signerUserId` beside `signedBy` would show the same id twice. Only an
 * actor that is shown counts: when the actor cannot be named (say, a resolution this portal does not know yet), its
 * row is left out, and the id is then the only trace of who acted, so it stays.
 */
export function isActorIdEcho(details: Record<string, unknown>, key: string): boolean {
  const value = details[key]
  if (typeof value !== 'string') return false
  return Object.entries(details).some(([other, candidate]) => {
    if (other === key) return false
    const actor = evidenceDetailActor(candidate)
    return actor?.id === value && actorNaming(actor) !== undefined
  })
}

/**
 * Who provided the evidence, in the register's voice: the user who recorded it
 * (`createdBy`) — "Uploaded by" for a participant's document, "Accepted by" for a T&C
 * signature, whose signer accepted the terms rather than uploading a file, "Added by"
 * for evidence an association admin recorded — by name, or by id as a former user, or by id
 * with the name unavailable while the identity provider does not answer; otherwise the
 * source label. Only an admin sees names: the backend leaves out `createdBy` for every
 * other reader, who reads the source label ("Added by admin" for admin-recorded evidence).
 */
export function evidenceProvenanceLabel(t: Translate, evidence: Evidence): string {
  const key = creatorKey(evidence)
  // The same naming decision actorLabel makes; only the wording is this line's own, because "Uploaded by former
  // user (…)" needs its own grammar in each language.
  const naming = key && evidence.createdBy ? actorNaming(evidence.createdBy) : undefined
  if (!key || !naming) {
    return evidenceSourceLabel(t, evidence.source, 'register')
  }
  if (naming.kind === 'name') return t(key, { name: naming.name })
  return t(`${key}${naming.kind}`, { id: naming.id })
}

/**
 * Who provided the evidence and when it was recorded, as one line every evidence
 * surface shows the same way ("Automatic · 12 Oct 2026, 10:04 CET"). A part the
 * evidence lacks is left out, with no dangling separator.
 */
export function evidenceProvenanceLine(t: Translate, evidence: Evidence, locale: string): string {
  return [evidenceProvenanceLabel(t, evidence), evidence.createdAt ? formatDateTime(evidence.createdAt, locale) : '']
    .filter((part) => part !== '')
    .join(' · ')
}

/** The "… by {name}" key for the evidence's source; none for automatic evidence, which names no one. */
function creatorKey(evidence: Evidence): string | undefined {
  switch (evidence.source) {
    case 'ByParticipant':
      return isTermsSignatureEvidence(evidence) ? 'evidence.acceptedBy' : 'evidence.uploadedBy'
    case 'ByAdmin':
      return 'evidence.addedBy'
    default:
      return undefined
  }
}

/**
 * An evidence row's own verdict (`Evidence.validationStatus`:
 * Pending/Approved/Rejected/Expired). Derived from the generated contract, not
 * restated, so a new backend constant is a compile error here rather than an
 * `undefined` class at runtime (TDR-CORE-0010).
 */
export type EvidenceValidationStatus = NonNullable<Evidence['validationStatus']>

/** Text colour per EVIDENCE validation status — the same four families the status chips use. */
export const EVIDENCE_STATUS_TEXT: Record<EvidenceValidationStatus, string> = {
  Approved: 'text-status-approved',
  Pending: 'text-status-review',
  Rejected: 'text-status-rejected',
  Expired: 'text-ink-secondary',
}

/** Soft-tinted pill classes per EVIDENCE validation status, for chip-shaped presentations. */
export const EVIDENCE_STATUS_CHIP: Record<EvidenceValidationStatus, string> = {
  Approved: 'bg-status-approved-soft text-status-approved',
  Pending: 'bg-status-review-soft text-status-review',
  Rejected: 'bg-status-rejected-soft text-status-rejected',
  Expired: 'bg-surface-muted text-ink-secondary',
}

/** One per-evidence-item admin verdict (COMP-524), mirroring the backend's `EvidenceLifecycleAction`. */
export type EvidenceVerdict = 'approve' | 'reject' | 'expire'

/**
 * The verdicts legal from `status`, mirroring `EvidenceLifecycle`'s edge table on the backend exactly (Pending ->
 * approve/reject, Approved -> expire; Rejected and Expired are terminal — no edge leaves them). Kept here rather than
 * re-derived per call site, so the admin UI's enabled/disabled affordances can never drift from the backend's own
 * 409 boundary.
 */
export const LEGAL_EVIDENCE_VERDICTS: Record<EvidenceValidationStatus, readonly EvidenceVerdict[]> = {
  Pending: ['approve', 'reject'],
  Approved: ['expire'],
  Rejected: [],
  Expired: [],
}

/** Whether `evidence` is the applicant's T&C signature. */
export function isTermsSignatureEvidence(evidence: Evidence): boolean {
  return evidence.type === 'TermsAndConditionsSignature'
}

/**
 * The verdicts the admin UI offers on `evidence`, from its own status: none on a superseded row or one without a
 * status, and a T&C signature is only approved or rejected out of Pending — its `expire` is not offered. A closed
 * request (`requestStatus` terminal) is read-only for evidence verdicts, mirroring the backend's 409 not-editable, so
 * it offers none.
 */
export function legalEvidenceVerdicts(evidence: Evidence, requestStatus?: OnboardingStatus): readonly EvidenceVerdict[] {
  if (requestStatus && TERMINAL_STATUSES.includes(requestStatus)) return []
  if (evidence.supersededAt || !evidence.validationStatus) return []
  const verdicts = LEGAL_EVIDENCE_VERDICTS[evidence.validationStatus]
  return isTermsSignatureEvidence(evidence) ? verdicts.filter((verdict) => verdict !== 'expire') : verdicts
}

/**
 * Soft-tinted pill classes per ATTRIBUTE validation status
 * (`AttributeWithEvidence.Status`: Pending/Verified/Rejected) — the verdict on
 * an IDENTIFIER or the T&C signature, a DIFFERENT enum from an evidence row's
 * own `validationStatus` above. The key type is what stops the two being
 * confused: this map cannot be written with 'Approved'/'Expired'.
 */
export const ATTRIBUTE_STATUS_CHIP: Record<AttributeValidationStatus, string> = {
  Verified: 'bg-status-approved-soft text-status-approved',
  Pending: 'bg-status-review-soft text-status-review',
  Rejected: 'bg-status-rejected-soft text-status-rejected',
}
