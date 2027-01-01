import type { SystemAuditEntry } from '../data'

/** The little of a system audit record its row needs to say what happened. */
type SystemAuditFacts = Pick<SystemAuditEntry, 'action' | 'payload'>

/** One edited field, as the backend writes it: the value before and after. */
export interface FieldChange {
  from: string | null
  to: string | null
}

/** The payload of a `Modified` system audit record: only the fields that changed. */
export interface SystemEditPayload {
  name?: FieldChange
  note?: FieldChange
}

/** The payload of an `Added` system audit record: the name the system was registered under. */
export interface SystemAddedPayload {
  name: string
}

/** The payload of a reason-carrying lifecycle record (`Deleted`, `Suspended`, `Unsuspended`). */
export interface SystemReasonPayload {
  reason: string
}

/** Every payload shape the backend writes on a system audit record. */
export type SystemAuditPayload = SystemEditPayload | SystemAddedPayload | SystemReasonPayload

/**
 * A payload as an audit record carries it. The generated `JsonNode` type describes Jackson's node bean, not the JSON
 * it holds, so a real payload never fits it; this is the one place that says so.
 */
export function systemAuditPayload(payload: SystemAuditPayload): SystemAuditEntry['payload'] {
  return payload as SystemAuditEntry['payload']
}

const ACTION_KEY_PREFIX = 'systemAudit.actions'

const LIFECYCLE_KEY: Record<string, string> = {
  Added: 'added',
  Deleted: 'deleted',
  Suspended: 'suspended',
  Unsuspended: 'unsuspended',
}

/**
 * The i18n key naming a system audit record, the same in both portals so an action reads alike to the admin and to
 * the participant. An edit (`Modified`) is named by the fields its payload says changed, and by a plain "updated"
 * when it names neither, so it never claims a change that did not happen. An unknown action has no key.
 */
export function systemAuditActionKey(record: SystemAuditFacts): string | undefined {
  const action = record.action
  if (action === 'Modified') return `${ACTION_KEY_PREFIX}.${editKey(record.payload)}`
  return action && Object.prototype.hasOwnProperty.call(LIFECYCLE_KEY, action)
    ? `${ACTION_KEY_PREFIX}.${LIFECYCLE_KEY[action]}`
    : undefined
}

/**
 * The label of a system audit record in the reader's language: its {@link systemAuditActionKey}, or a generic
 * "system event" when that has no key, so a backend action this build has never heard of never leaks its raw
 * identifier into a localized screen.
 */
export function systemAuditActionLabel(record: SystemAuditFacts, t: (key: string) => string): string {
  return t(systemAuditActionKey(record) ?? `${ACTION_KEY_PREFIX}.unknown`)
}

function editKey(payload: SystemAuditEntry['payload']): string {
  const changes = asSystemEditPayload(payload)
  if (changes.name && changes.note) return 'nameAndNoteUpdated'
  if (changes.name) return 'nameUpdated'
  if (changes.note) return 'noteUpdated'
  return 'systemUpdated'
}

/**
 * The fields an edit payload says changed; anything not shaped like a {@link FieldChange} is left out. A record
 * written before per-field diffs carries the name's bare `{ from, to }` on every edit, a note-only one included, so it
 * says the name changed only when the two differ.
 */
function asSystemEditPayload(payload: unknown): SystemEditPayload {
  const raw = isRecord(payload) ? payload : {}
  if (isLegacyNameChange(raw)) return raw.from === raw.to ? {} : { name: asFieldChange(raw) }
  const edit: SystemEditPayload = {}
  if (isFieldChange(raw.name)) edit.name = asFieldChange(raw.name)
  if (isFieldChange(raw.note)) edit.note = asFieldChange(raw.note)
  return edit
}

function isLegacyNameChange(raw: Record<string, unknown>): boolean {
  return !('name' in raw) && !('note' in raw) && !('field' in raw) && 'from' in raw && 'to' in raw
}

/** A field change, even one whose null side was left out of the JSON. */
function isFieldChange(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && ('from' in value || 'to' in value)
}

function asFieldChange(value: Record<string, unknown>): FieldChange {
  return { from: asText(value.from), to: asText(value.to) }
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** The reason an action was taken, when its payload carries a non-blank one. */
export function auditReason(record: Pick<SystemAuditEntry, 'payload'>): string | undefined {
  const payload: unknown = record.payload
  const reason = isRecord(payload) ? payload.reason : undefined
  return typeof reason === 'string' && reason.trim() !== '' ? reason : undefined
}

const LIFECYCLE_DOT: Record<string, string> = {
  Added: 'bg-status-approved',
  Modified: 'bg-accent',
  Suspended: 'bg-status-review',
  Unsuspended: 'bg-status-approved',
  Deleted: 'bg-line-strong',
}

/**
 * The `ActivityCard` dot colour of a system audit record, the same in both portals so the admin's system pop-up and
 * the participant's System details read alike. An unknown action gets the neutral dot.
 */
export function systemAuditDot(record: Pick<SystemAuditEntry, 'action'>): string {
  const action = record.action
  return action && Object.prototype.hasOwnProperty.call(LIFECYCLE_DOT, action) ? LIFECYCLE_DOT[action] : 'bg-line-strong'
}
