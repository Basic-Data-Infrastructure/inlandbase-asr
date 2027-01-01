import { describe, expect, it } from 'vitest'

import type { SystemAuditEntry } from '@/data'
import { i18n } from '@/i18n'
import {
  auditReason,
  systemAuditActionKey,
  systemAuditActionLabel,
  systemAuditPayload,
  type SystemEditPayload,
} from '@/lib/systemAuditPresentation'

const KEY = 'systemAudit.actions'

describe('systemAuditActionKey', () => {
  it('names a lifecycle action by the action alone', () => {
    expect(systemAuditActionKey({ action: 'Added', payload: null })).toBe(`${KEY}.added`)
    expect(systemAuditActionKey({ action: 'Deleted', payload: null })).toBe(`${KEY}.deleted`)
    expect(systemAuditActionKey({ action: 'Suspended', payload: null })).toBe(`${KEY}.suspended`)
    expect(systemAuditActionKey({ action: 'Unsuspended', payload: null })).toBe(`${KEY}.unsuspended`)
  })

  it('names an edit by the fields its payload says changed', () => {
    const edit = (changes: SystemEditPayload) =>
      systemAuditActionKey({ action: 'Modified', payload: systemAuditPayload(changes) })

    expect(edit({ name: { from: 'Old', to: 'New' } })).toBe(`${KEY}.nameUpdated`)
    expect(edit({ note: { from: null, to: 'PO-42' } })).toBe(`${KEY}.noteUpdated`)
    expect(edit({ note: { from: 'PO-42', to: null } })).toBe(`${KEY}.noteUpdated`)
    expect(edit({ name: { from: 'Old', to: 'New' }, note: { from: null, to: 'PO-42' } })).toBe(
      `${KEY}.nameAndNoteUpdated`,
    )
  })

  it('falls back to a plain "updated" for an edit whose payload names no field it knows, never claiming the name changed', () => {
    // Payloads the backend does not write, so they bypass the typed systemAuditPayload on purpose.
    const edit = (payload: unknown) =>
      systemAuditActionKey({ action: 'Modified', payload: payload as SystemAuditEntry['payload'] })

    expect(edit(undefined)).toBe(`${KEY}.systemUpdated`)
    expect(edit({})).toBe(`${KEY}.systemUpdated`)
    expect(edit({ field: 'name', from: 'Old', to: 'New' })).toBe(`${KEY}.systemUpdated`)
  })

  it('reads a record written before per-field diffs, a bare { from, to } of the name, as a rename only when the name changed', () => {
    // The shape SystemServiceImpl.update wrote before per-field diffs: on every edit, so a note-only edit kept from === to.
    const legacy = (payload: unknown) =>
      systemAuditActionKey({ action: 'Modified', payload: payload as SystemAuditEntry['payload'] })

    expect(legacy({ from: 'Old', to: 'New' })).toBe(`${KEY}.nameUpdated`)
    expect(legacy({ from: 'Same', to: 'Same' })).toBe(`${KEY}.systemUpdated`)
  })

  it('counts a field change whose null side was left out of the JSON', () => {
    const edit = (payload: unknown) =>
      systemAuditActionKey({ action: 'Modified', payload: payload as SystemAuditEntry['payload'] })

    expect(edit({ note: { to: 'PO-42' } })).toBe(`${KEY}.noteUpdated`)
    expect(edit({ note: { from: 'PO-42' } })).toBe(`${KEY}.noteUpdated`)
    expect(edit({ name: { from: 'Old', to: 'New' }, note: { to: 'PO-42' } })).toBe(`${KEY}.nameAndNoteUpdated`)
  })

  it('has no key for an action it does not know', () => {
    expect(systemAuditActionKey({ action: 'Viewed', payload: null })).toBeUndefined()
  })
})

describe('auditReason', () => {
  it('reads a non-blank reason from the payload', () => {
    expect(auditReason({ payload: systemAuditPayload({ reason: 'Planned maintenance' }) })).toBe('Planned maintenance')
    expect(auditReason({ payload: systemAuditPayload({ reason: '  ' }) })).toBeUndefined()
    expect(auditReason({ payload: systemAuditPayload({ note: { from: null, to: 'x' } }) })).toBeUndefined()
    expect(auditReason({ payload: null })).toBeUndefined()
  })
})

describe('systemAuditActionLabel', () => {
  it('reads a generic label in the reader\'s language for an action it has no key for, never the raw action', () => {
    const t = (key: string) => i18n.global.t(key, {}, { locale: 'nl-NL' })

    expect(systemAuditActionLabel({ action: 'SomethingNew' as SystemAuditEntry['action'], payload: null }, t)).toBe('Systeemgebeurtenis')
  })
})
