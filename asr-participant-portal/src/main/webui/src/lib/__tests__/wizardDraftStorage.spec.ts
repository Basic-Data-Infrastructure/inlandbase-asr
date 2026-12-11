import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  WIZARD_DRAFT_MAX_AGE_MS,
  allowWizardDraftWrites,
  wizardDraftUserKey,
  clearAllWizardDrafts,
  clearWizardDraft,
  pruneWizardDrafts,
  readWizardDraft,
  suspendWizardDraftWrites,
  writeWizardDraft,
} from '../wizardDraftStorage'
import type { WizardForm } from '@/views/applicant/wizard/wizardForm'

const form = (legalName: string): WizardForm => ({
  legalName,
  street: '',
  houseNumber: '',
  addition: '',
  postalCode: '',
  city: '',
  representativeName: '',
  representativeRole: '',
  representativePhone: '',
  website: '',
  identifier: {},
})

describe('wizardDraftStorage', () => {
  beforeEach(() => {
    localStorage.clear()
    allowWizardDraftWrites()
  })
  afterEach(() => vi.restoreAllMocks())

  it('round-trips a draft by user and request', () => {
    writeWizardDraft('a@x', 'r1', { base: 't1', form: form('Acme'), termsAccepted: true })
    expect(readWizardDraft('a@x', 'r1', 't1')).toEqual({ base: 't1', form: form('Acme'), termsAccepted: true })
  })

  it('keeps two requests apart', () => {
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('One'), termsAccepted: false })
    writeWizardDraft('a@x', 'r2', { base: 't', form: form('Two'), termsAccepted: false })
    expect(readWizardDraft('a@x', 'r1', 't')?.form.legalName).toBe('One')
    expect(readWizardDraft('a@x', 'r2', 't')?.form.legalName).toBe('Two')
  })

  it('never reads another user entry', () => {
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('Mine'), termsAccepted: false })
    expect(readWizardDraft('b@x', 'r1', 't')).toBeNull()
  })

  it('ignores and removes an entry whose base differs', () => {
    writeWizardDraft('a@x', 'r1', { base: 'old', form: form('Stale'), termsAccepted: false })
    expect(readWizardDraft('a@x', 'r1', 'new')).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('clears one entry, and clearAll removes only wizard keys', () => {
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('One'), termsAccepted: false })
    writeWizardDraft('b@x', 'r2', { base: 't', form: form('Two'), termsAccepted: false })
    localStorage.setItem('other', 'keep')
    clearWizardDraft('a@x', 'r1')
    expect(readWizardDraft('a@x', 'r1', 't')).toBeNull()
    clearAllWizardDrafts()
    expect(localStorage.length).toBe(1)
    expect(localStorage.getItem('other')).toBe('keep')
  })

  it('clearing all entries alone does not stop later writes', () => {
    clearAllWizardDrafts()
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('One'), termsAccepted: false })
    expect(localStorage.length).toBe(1)
  })

  it('refuses writes while suspended by a sign-out, until writes are allowed again', () => {
    suspendWizardDraftWrites()
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('One'), termsAccepted: false })
    expect(localStorage.length).toBe(0)
    allowWizardDraftWrites()
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('One'), termsAccepted: false })
    expect(localStorage.length).toBe(1)
  })

  it('drops an entry older than the age limit on read', () => {
    vi.useFakeTimers()
    try {
      writeWizardDraft('a@x', 'r1', { base: 't', form: form('Old'), termsAccepted: false })
      vi.advanceTimersByTime(WIZARD_DRAFT_MAX_AGE_MS + 1)
      expect(readWizardDraft('a@x', 'r1', 't')).toBeNull()
      expect(localStorage.length).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('prune keeps only the given user unexpired entries, and wizard keys only', () => {
    vi.useFakeTimers()
    try {
      writeWizardDraft('a@x', 'old', { base: 't', form: form('Old'), termsAccepted: false })
      vi.advanceTimersByTime(WIZARD_DRAFT_MAX_AGE_MS + 1)
      writeWizardDraft('a@x', 'r1', { base: 't', form: form('Mine'), termsAccepted: false })
      writeWizardDraft('b@x', 'r1', { base: 't', form: form('Theirs'), termsAccepted: false })
      localStorage.setItem('other', 'keep')

      pruneWizardDrafts('a@x')

      expect(readWizardDraft('a@x', 'r1', 't')?.form.legalName).toBe('Mine')
      expect(localStorage.length).toBe(2)
      expect(localStorage.getItem('other')).toBe('keep')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps an entry age when the same answers are written again, and restarts it when they change', () => {
    vi.useFakeTimers()
    try {
      const draft = { base: 't', form: form('Same'), termsAccepted: false }
      writeWizardDraft('a@x', 'r1', draft)
      vi.advanceTimersByTime(WIZARD_DRAFT_MAX_AGE_MS - 1000)
      writeWizardDraft('a@x', 'r1', draft) // a restored draft, flushed again on the next visit
      vi.advanceTimersByTime(2000)
      expect(readWizardDraft('a@x', 'r1', 't')).toBeNull()

      writeWizardDraft('a@x', 'r1', draft)
      vi.advanceTimersByTime(WIZARD_DRAFT_MAX_AGE_MS - 1000)
      writeWizardDraft('a@x', 'r1', { ...draft, form: form('Changed') })
      vi.advanceTimersByTime(2000)
      expect(readWizardDraft('a@x', 'r1', 't')?.form.legalName).toBe('Changed')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keys a user by email alone: no email, no key, as a display name is shared by different people', () => {
    expect(wizardDraftUserKey({ name: 'Jan Jansen', email: 'jan@x', roles: [] })).toBe('jan@x')
    expect(wizardDraftUserKey({ name: 'Jan Jansen', roles: [] })).toBe('')
    expect(wizardDraftUserKey(null)).toBe('')
  })

  it('prune also drops an own entry that is corrupt', () => {
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('x'), termsAccepted: false })
    localStorage.setItem(localStorage.key(0)!, '{not json')
    pruneWizardDrafts('a@x')
    expect(localStorage.length).toBe(0)
  })

  it('treats a corrupt entry as absent', () => {
    writeWizardDraft('a@x', 'r1', { base: 't', form: form('x'), termsAccepted: false })
    localStorage.setItem(localStorage.key(0)!, '{not json')
    expect(readWizardDraft('a@x', 'r1', 't')).toBeNull()
  })

  it('does not throw when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => writeWizardDraft('a@x', 'r1', { base: 't', form: form('x'), termsAccepted: false })).not.toThrow()
    expect(readWizardDraft('a@x', 'r1', 't')).toBeNull()
    expect(() => clearWizardDraft('a@x', 'r1')).not.toThrow()
    expect(() => clearAllWizardDrafts()).not.toThrow()
  })
})
