import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

import { installWizardDraftHygiene } from '../wizardDraftHygiene'
import { useAuthStore } from '@/stores/auth'
import { WIZARD_DRAFT_SIGN_OUT_KEY, allowWizardDraftWrites, writeWizardDraft } from '@/lib/wizardDraftStorage'

const DRAFT = { base: 't', form: {} as never, termsAccepted: false }

describe('installWizardDraftHygiene', () => {
  let uninstall: () => void
  let link: HTMLAnchorElement

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    allowWizardDraftWrites()
    uninstall = installWizardDraftHygiene()
    link = document.createElement('a')
    link.href = '/logout'
    // jsdom does not navigate, it only reports that it cannot; a preventDefault here would read as a
    // cancelled sign-out.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    document.body.appendChild(link)
    writeWizardDraft('u', 'r1', DRAFT)
  })

  afterEach(() => {
    uninstall()
    link.remove()
    allowWizardDraftWrites()
    localStorage.clear()
    vi.restoreAllMocks()
  })

  /** The wizard entries stored, leaving out the sign-out signal. */
  const entries = () => Object.keys(localStorage).filter((key) => key.startsWith('asr.wizardDraft.v1:')).length

  /** Clicks the link and lets the hook act, which it does once the dispatch is over. */
  const click = async (init: MouseEventInit = {}) => {
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }))
    await new Promise((resolve) => setTimeout(resolve))
  }

  it('clears every entry on a plain click on any /logout link, and holds off writes the page flushes as it goes', async () => {
    await click()

    expect(entries()).toBe(0)
    writeWizardDraft('u', 'r1', DRAFT)
    expect(entries()).toBe(0)
  })

  it('reads the click before a handler on the way that stops its propagation', async () => {
    const menu = document.createElement('div')
    menu.addEventListener('click', (e) => e.stopPropagation())
    document.body.appendChild(menu)
    menu.appendChild(link)

    await click()

    expect(entries()).toBe(0)
    menu.remove()
  })

  for (const [what, init] of [
    ['a ctrl-click', { ctrlKey: true }],
    ['a meta-click', { metaKey: true }],
    ['a shift-click', { shiftKey: true }],
    ['a middle click', { button: 1 }],
  ] as const) {
    it(`leaves entries and writes alone on ${what}, which opens sign-out elsewhere while this page lives on`, async () => {
      await click(init)

      expect(entries()).toBe(1)
      writeWizardDraft('u', 'r2', DRAFT)
      expect(entries()).toBe(2)
    })
  }

  it('leaves entries alone for a link opening in another window, or to anywhere but /logout', async () => {
    link.target = '_blank'
    await click()
    link.removeAttribute('target')
    link.href = '/my-requests'
    await click()

    expect(entries()).toBe(1)
  })

  it('clears nothing and keeps mirroring when a handler cancels the sign-out navigation', async () => {
    const confirmStep = (e: Event) => e.preventDefault()
    link.addEventListener('click', confirmStep)

    await click()

    expect(entries()).toBe(1)
    writeWizardDraft('u', 'r2', DRAFT)
    expect(entries()).toBe(2)
  })

  it('tells the other tabs, and a sign-out heard from another tab clears and holds off writes here', async () => {
    await click()
    expect(localStorage.getItem(WIZARD_DRAFT_SIGN_OUT_KEY)).not.toBeNull()

    allowWizardDraftWrites()
    writeWizardDraft('u', 'r1', DRAFT)
    window.dispatchEvent(new StorageEvent('storage', { key: WIZARD_DRAFT_SIGN_OUT_KEY, newValue: '1' }))

    expect(entries()).toBe(0)
    writeWizardDraft('u', 'r1', DRAFT)
    expect(entries()).toBe(0)
  })

  it('lets a page restored from the back-forward cache mirror again', async () => {
    await click()
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))

    writeWizardDraft('u', 'r1', DRAFT)
    expect(entries()).toBe(1)
  })

  it('removes every other user entry once the identity is known, and keeps that user own', async () => {
    writeWizardDraft('previous@example.com', 'r9', DRAFT)
    writeWizardDraft('me@example.com', 'r1', DRAFT)

    useAuthStore().user = { name: 'Me', email: 'me@example.com', roles: [] }
    await nextTick()

    expect(entries()).toBe(1)
    expect(localStorage.key(0)).toContain(encodeURIComponent('me@example.com'))
  })
})
