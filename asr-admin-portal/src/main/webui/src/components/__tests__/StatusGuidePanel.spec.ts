import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'

import StatusGuidePanel from '@basic-data-infrastructure/admin-portal/components/StatusGuidePanel.vue'
import { i18n } from '@/i18n'
import { STATUS_GUIDE_KEYS } from '@/lib/requestQueue'
import { isListStatus } from '@/lib/requestFilters'

let currentWrapper: VueWrapper | null = null

function mountPanel(open: boolean) {
  currentWrapper = mount(StatusGuidePanel, {
    props: { open },
    global: { plugins: [i18n, PrimeVue], stubs: { transition: false } },
    attachTo: document.body,
  })
  return currentWrapper
}

// Dialog's enter/leave are real Vue <Transition>s that resolve via a double
// requestAnimationFrame even with no CSS transition declared
// (@vue/runtime-dom's nextFrame) — a 0ms setTimeout can resolve before
// jsdom's rAF callbacks fire, so this needs a real macrotask delay, not just
// a microtask flush.
async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 50))
  await flushPromises()
}

// StatusGuidePanel is a PrimeVue Dialog, which teleports its content to
// <body> — `wrapper.find` cannot see across a Teleport boundary, but a plain
// DOM query can.
const panel = () => document.querySelector<HTMLElement>('[data-testid="status-guide-panel"]')
const closeButton = () => document.querySelector<HTMLElement>('[data-testid="status-guide-close"]')
const entry = (key: string) => document.querySelector<HTMLElement>(`[data-testid="status-guide-entry-${key}"]`)
const overlay = () => document.querySelector<HTMLElement>('[data-testid="status-guide-overlay"]')

describe('StatusGuidePanel', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    currentWrapper?.unmount()
    currentWrapper = null
    document.body.innerHTML = ''
  })

  it('renders nothing when closed', () => {
    mountPanel(false)
    expect(panel()).toBeNull()
  })

  // The admin-portal design drop's copy, typed out here on purpose: reading it back from the locale file would
  // pass whatever the file says. The drop has no WAITING guide line, so the WAITING string pins the copy from
  // DELTA-2026086 instead. Seven of the other eight are verbatim from the 2026-09-21 drop. The chip label (the <dt>)
  // is outside the description under test.
  const DROP_DESCRIPTIONS: Record<string, string> = {
    Created: 'The request has been created and needs to be confirmed by an activated account.',
    InProgress: 'The applicant is still completing the request — review can’t start yet.',
    WAITING:
      'Milestone 2 — waiting for another person (the signatory) to legally sign the terms and conditions. Not live yet.',
    SentBack: 'Returned to the applicant with a question or document request. Your note travels with it.',
    NeedsReview: 'Submitted and ready for you to assess.',
    Approved: 'Accepted — the organisation is now a participant in the register.',
    Declined: 'The request did not meet the acceptance criteria.',
    // The drop words Cancelled as a withdrawal only; a request the account holder refused is cancelled too, so the
    // entry names both ways.
    Cancelled:
      'Cancelled by the applicant before a decision, or not recognised by the account holder it was filed against. A new application can be started.',
    Archived: 'Parked by an admin, out of the active queue. Nothing is deleted.',
  }

  it('words every status entry exactly as the pinned drop copy does', async () => {
    mountPanel(true)
    await settle()
    expect(Object.keys(DROP_DESCRIPTIONS).sort()).toEqual([...STATUS_GUIDE_KEYS].sort())
    for (const key of STATUS_GUIDE_KEYS.filter(isListStatus)) {
      const description = document.querySelector<HTMLElement>(`[data-testid="status-guide-description-${key}"]`)
      expect(description?.textContent?.trim(), key).toBe(DROP_DESCRIPTIONS[key])
    }
  })

  // A request is cancelled either by the applicant or by the account holder not recognising it; the
  // guide's Cancelled entry names both, in every locale.
  it.each([
    ['en-GB', 'Cancelled by the applicant', 'not recognised'],
    ['nl-NL', 'geannuleerd', 'niet herkend'],
    ['de-DE', 'storniert', 'nicht anerkannt'],
  ] as const)('%s: the Cancelled entry names both ways a request is cancelled', async (locale, withdrawal, holder) => {
    i18n.global.locale.value = locale
    mountPanel(true)
    await settle()
    const description = document.querySelector<HTMLElement>('[data-testid="status-guide-description-Cancelled"]')
    expect(description?.textContent).toContain(withdrawal)
    expect(description?.textContent).toContain(holder)
  })

  it('lists every status, including SentBack, Cancelled and Archived', async () => {
    mountPanel(true)
    await settle()
    // Driven by the single status source of truth, not a literal list here.
    for (const key of STATUS_GUIDE_KEYS.filter(isListStatus)) {
      expect(entry(key)).not.toBeNull()
    }
  })

  it('explains the New marker', async () => {
    mountPanel(true)
    await settle()
    expect(document.querySelector('[data-testid="status-guide-marker-entry-new"]')).not.toBeNull()
  })

  it('explains responsibility without check-outcome categories or future statuses', async () => {
    mountPanel(true)
    await settle()
    expect(entry('WAITING')).toBeNull()
    expect(entry('Approved')).toBeNull()
    const admin = document.querySelector('[data-testid="status-guide-owner-entry-admin"]')
    const applicant = document.querySelector('[data-testid="status-guide-owner-entry-applicant"]')
    expect(admin?.textContent).toContain('you assess the full request')
    expect(applicant?.textContent).toContain('even when it is overdue')
    expect(document.querySelector('[data-testid^="status-guide-waiting-entry-"]')).toBeNull()
  })

  // COMP-788: the title carries the named `text-modal-title` token, not the
  // arbitrary `text-[18px]` literal swept off this file.
  it('renders the title with the named type-scale token, not the arbitrary literal', async () => {
    mountPanel(true)
    await settle()
    const title = panel()!.querySelector('h2')!
    expect(title.className).toContain('text-modal-title')
    expect(title.className).not.toContain('text-[18px]')
  })

  it('emits close when the close control is clicked', async () => {
    const wrapper = mountPanel(true)
    await settle()
    closeButton()!.click()
    await flushPromises()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  describe('modal dialog contract, via PrimeVue Dialog', () => {
    it('moves focus onto the close control when opened', async () => {
      mountPanel(true)
      await settle()
      expect(document.activeElement).toBe(closeButton())
    })

    it('emits close on Escape', async () => {
      const wrapper = mountPanel(true)
      await settle()
      // PrimeVue's Escape handler is bound on `document` and matches on
      // `event.code`, not `event.key` alone (primevue/dialog's onKeyDown).
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
      )
      await flushPromises()
      expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('emits close on a click on the mask itself (dismissable-mask)', async () => {
      const wrapper = mountPanel(true)
      await settle()

      overlay()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      overlay()!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      overlay()!.click()
      await flushPromises()

      expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('wires the focus-trap directive to the dialog root', async () => {
      mountPanel(true)
      await settle()
      expect(panel()!.getAttribute('data-pd-focustrap')).toBe('true')
    })

    // PrimeVue's FocusTrap traps Tab with two hidden, tabbable sentinel spans
    // bracketing the dialog content: a browser's Tab out of the last control
    // lands on a sentinel, whose focus handler bounces focus back inside.
    // jsdom does not move focus on a synthetic Tab keydown, but it does run
    // focus handlers, so focusing a sentinel directly exercises the very
    // bounce a real Tab triggers.
    describe('Tab trap', () => {
      const headSentinel = () => panel()!.firstElementChild as HTMLElement
      const tailSentinel = () => panel()!.lastElementChild as HTMLElement

      it('brackets the dialog content with tabbable sentinels, so Tab reaches them', async () => {
        mountPanel(true)
        await settle()

        for (const sentinel of [headSentinel(), tailSentinel()]) {
          expect(sentinel.tagName).toBe('SPAN')
          expect(sentinel.tabIndex).toBe(0)
        }
        expect(headSentinel().getAttribute('data-pc-section')).toBe('firstfocusableelement')
        expect(tailSentinel().getAttribute('data-pc-section')).toBe('lastfocusableelement')
      })

      it('bounces focus back inside when Tab runs past the last control', async () => {
        mountPanel(true)
        await settle()
        closeButton()!.focus()

        tailSentinel().focus()

        expect(panel()!.contains(document.activeElement)).toBe(true)
        expect(document.activeElement).toBe(closeButton())
      })

      it('bounces focus back inside when Shift+Tab runs past the first control', async () => {
        mountPanel(true)
        await settle()
        closeButton()!.focus()

        headSentinel().focus()

        expect(panel()!.contains(document.activeElement)).toBe(true)
        expect(document.activeElement).toBe(closeButton())
      })
    })

    // jsdom has no layout or hit testing, so that the mask actually swallows a
    // pointer click aimed at a queue row behind it is not provable here — only
    // that the mask is rendered. The stronger claim, that the background is
    // unreachable at all, is `#app`'s `inert` below.
    it('renders a click-blocking overlay while open', async () => {
      mountPanel(true)
      await settle()
      expect(overlay()).not.toBeNull()
    })

    it('renders no overlay when never opened', () => {
      mountPanel(false)
      expect(overlay()).toBeNull()
    })

    it('returns focus to whichever element opened it once unmounted, e.g. a route change', async () => {
      const trigger = document.createElement('button')
      document.body.appendChild(trigger)
      trigger.focus()

      const wrapper = mountPanel(true)
      await settle()
      expect(document.activeElement).toBe(closeButton())

      wrapper.unmount()
      currentWrapper = null

      expect(document.activeElement).toBe(trigger)
    })

    // PrimeVue's modal mask only blocks pointer clicks on the background; it
    // leaves `#app` reachable to a screen reader or sequential (Shift+Tab)
    // focus. #app's `inert` is therefore this component's own responsibility,
    // and not something PrimeVue's Dialog can be relied on for.
    describe('background inertness', () => {
      let appRoot: HTMLElement

      beforeEach(() => {
        appRoot = document.createElement('div')
        appRoot.id = 'app'
        document.body.appendChild(appRoot)
      })

      it('inerts #app while the panel is open', async () => {
        mountPanel(true)
        await settle()
        expect(appRoot.hasAttribute('inert')).toBe(true)
      })

      it('is not inert when never opened', () => {
        mountPanel(false)
        expect(appRoot.hasAttribute('inert')).toBe(false)
      })

      it('removes inert once closed', async () => {
        const wrapper = mountPanel(true)
        await settle()
        expect(appRoot.hasAttribute('inert')).toBe(true)

        await wrapper.setProps({ open: false })
        await settle()

        expect(appRoot.hasAttribute('inert')).toBe(false)
      })

      it('removes inert if unmounted while still open, e.g. a route change', async () => {
        const wrapper = mountPanel(true)
        await settle()
        expect(appRoot.hasAttribute('inert')).toBe(true)

        wrapper.unmount()
        currentWrapper = null

        expect(appRoot.hasAttribute('inert')).toBe(false)
      })
    })
  })
})
