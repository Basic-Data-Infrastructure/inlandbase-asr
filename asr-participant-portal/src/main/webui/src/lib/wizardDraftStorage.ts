import type { CurrentUser } from '@/auth'
import type { WizardForm } from '@/views/applicant/wizard/wizardForm'

/**
 * A per-user, per-request mirror of the application wizard's unsaved answers,
 * so a refresh or a closed tab does not lose them. Browser storage
 * is a convenience only: every access is guarded, and a storage that throws
 * behaves like an empty one, leaving the wizard exactly as it was without it.
 *
 * An entry carries the server's `updatedAt` it was typed against (its `base`).
 * It is restored only while that still matches the server's copy; a stale one is
 * discarded on read, so it can never overwrite a newer save from another device.
 *
 * The entries hold address and phone data, so none outlives its use for long:
 * sign-out removes them all, the next identity on the device removes every other
 * user's ({@link pruneWizardDrafts}), and an entry older than
 * {@link WIZARD_DRAFT_MAX_AGE_MS} is dropped wherever it is met — which covers a
 * session that simply expired or a browser that was just closed.
 */
export interface WizardDraft {
  base: string
  form: WizardForm
  termsAccepted: boolean
}

interface StoredDraft extends WizardDraft {
  /** Epoch milliseconds of the write, for the age limit. */
  savedAt: number
}

/** How long an unsaved entry is kept: long enough to come back after a weekend, short enough not to linger. */
export const WIZARD_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

const PREFIX = 'asr.wizardDraft.v1:'

const userPrefix = (userKey: string) => `${PREFIX}${encodeURIComponent(userKey)}:`
const entryKey = (userKey: string, requestId: string) => `${userPrefix(userKey)}${encodeURIComponent(requestId)}`

/**
 * The key a signed-in identity's entries are stored under: its email, the one unique handle the
 * portal is given. Empty, and so never mirrored, without one — a display name is shared by
 * different people, who would then read each other's answers.
 */
export function wizardDraftUserKey(user: CurrentUser | null | undefined): string {
  return user?.email ?? ''
}

/**
 * Written on sign-out, outside the entry prefix. Other tabs of the portal hear it through the
 * `storage` event and stop mirroring too, or a wizard open there would write its answers back.
 */
export const WIZARD_DRAFT_SIGN_OUT_KEY = 'asr.wizardDraft.signedOutAt'

/**
 * Set by a sign-out that navigates this page away. The logout link is a full-page navigation that
 * fires `pagehide`, on which a mounted wizard flushes its unsaved answers; without this they would
 * be written straight back. Cleared when a wizard mounts, or the page comes back from the
 * back-forward cache, i.e. for a page still in use.
 */
let suspended = false

export function suspendWizardDraftWrites(): void {
  suspended = true
}

export function allowWizardDraftWrites(): void {
  suspended = false
}

/**
 * Stores `draft`. Its age counts from when these answers were last changed: rewriting the same
 * answers (a restored draft flushed again) keeps the age, so an untouched entry still expires.
 */
export function writeWizardDraft(userKey: string, requestId: string, draft: WizardDraft): void {
  if (suspended) return
  try {
    const key = entryKey(userKey, requestId)
    const content = (d: Partial<WizardDraft>) => JSON.stringify([d.base, d.form, d.termsAccepted === true])
    const previous = parseEntry(localStorage.getItem(key))
    const savedAt =
      previous && typeof previous.savedAt === 'number' && content(previous) === content(draft)
        ? previous.savedAt
        : Date.now()
    const stored: StoredDraft = { ...draft, savedAt }
    localStorage.setItem(key, JSON.stringify(stored))
  } catch {
    // Storage unavailable or full: the draft just is not mirrored.
  }
}

function parseEntry(raw: string | null): Partial<StoredDraft> | null {
  if (raw === null) return null
  try {
    return JSON.parse(raw) as Partial<StoredDraft> | null
  } catch {
    return null
  }
}

const isExpired = (savedAt: unknown) =>
  typeof savedAt !== 'number' || Date.now() - savedAt > WIZARD_DRAFT_MAX_AGE_MS

/** The stored draft when its base is the server's `base`; otherwise null, a stale or expired entry being removed. */
export function readWizardDraft(userKey: string, requestId: string, base: string): WizardDraft | null {
  try {
    const key = entryKey(userKey, requestId)
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const parsed = parseEntry(raw)
    if (
      !parsed ||
      parsed.base !== base ||
      isExpired(parsed.savedAt) ||
      typeof parsed.form !== 'object' ||
      parsed.form === null
    ) {
      localStorage.removeItem(key)
      return null
    }
    return { base, form: parsed.form, termsAccepted: parsed.termsAccepted === true }
  } catch {
    return null
  }
}

export function clearWizardDraft(userKey: string, requestId: string): void {
  try {
    localStorage.removeItem(entryKey(userKey, requestId))
  } catch {
    // Nothing to clear against an unavailable storage.
  }
}

/** Removes every wizard entry whose key `drop` selects. */
function removeWizardEntries(drop: (key: string) => boolean): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(PREFIX) && drop(key)) keys.push(key)
    }
    keys.forEach((key) => localStorage.removeItem(key))
  } catch {
    // As above.
  }
}

/** Removes every wizard entry, whoever's and whichever request's: sign-out leaves nothing behind. */
export function clearAllWizardDrafts(): void {
  removeWizardEntries(() => true)
}

/** Tells the portal's other tabs that this one signed out (see {@link WIZARD_DRAFT_SIGN_OUT_KEY}). */
export function announceWizardDraftSignOut(): void {
  try {
    localStorage.setItem(WIZARD_DRAFT_SIGN_OUT_KEY, String(Date.now()))
  } catch {
    // Other tabs then fall back to the prune and the age limit.
  }
}

/**
 * Keeps only `userKey`'s unexpired entries. Run once an identity is known: whoever used the device
 * before and left without signing out through the portal leaves nothing for the next user. A
 * corrupt entry of their own goes too.
 */
export function pruneWizardDrafts(userKey: string): void {
  const own = userPrefix(userKey)
  removeWizardEntries((key) => {
    if (!key.startsWith(own)) return true
    try {
      return isExpired(parseEntry(localStorage.getItem(key))?.savedAt)
    } catch {
      return true
    }
  })
}
