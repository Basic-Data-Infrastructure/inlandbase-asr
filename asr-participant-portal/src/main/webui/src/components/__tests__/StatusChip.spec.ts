import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import StatusChip from '@/components/StatusChip.vue'
import { compiledUtilityCss } from '@/__tests__/tailwindCss'
import { i18n } from '@/i18n'
import type { OnboardingStatus } from '@/data'

function mountChip(
  status: OnboardingStatus | 'Active' | 'Archived' | 'Suspended',
  size?: 'default' | 'large',
) {
  return mount(StatusChip, {
    props: { status, size },
    global: { plugins: [i18n] },
  })
}

describe('StatusChip', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  it.each([
    ['NeedsReview', 'Needs review'],
    ['SentBack', 'Sent back'],
    ['Approved', 'Approved'],
    ['Declined', 'Declined'],
    ['Cancelled', 'Cancelled'],
  ] as const)('labels %s with its canonical name', (status, label) => {
    expect(mountChip(status).text()).toBe(label)
  })

  it.each([
    ['NeedsReview', 'bg-status-review-soft', 'text-status-review'],
    ['SentBack', 'bg-status-sentback-soft', 'text-status-sentback'],
    ['Approved', 'bg-status-approved-soft', 'text-status-approved'],
    ['Declined', 'bg-status-rejected-soft', 'text-status-rejected'],
    ['Cancelled', 'bg-status-cancelled-soft', 'text-status-cancelled'],
    // Created and InProgress reach their colours through the tone assignment
    // in requestQueue.ts's STATUS_META, so a remap there silently repaints
    // this chip; these two rows pin the colours that remap must not change.
    ['Created', 'bg-accent-soft', 'text-accent'],
    ['InProgress', 'bg-accent-soft', 'text-accent'],
    // 'Active'/'Archived' are presentation-only labels handled by
    // StatusChip's own toneOf, not by STATUS_META — pinned separately since
    // they aren't `OnboardingStatus` members.
    ['Active', 'bg-status-approved-soft', 'text-status-approved'],
    ['Archived', 'bg-status-archived-soft', 'text-status-archived'],
    ['Suspended', 'bg-status-review-soft', 'text-status-review'],
  ] as const)('colors %s with its theme token pair', (status, bg, text) => {
    const classes = mountChip(status).classes()
    expect(classes).toContain(bg)
    expect(classes).toContain(text)
  })

  // The class-string table above is NOT the proof. A Tailwind colour utility
  // whose `@theme` token is undefined generates no rule at all, so the chip
  // renders unstyled while every class-name assertion still passes. These two
  // assert the PAINT by compiling the app's real main.css and reading the
  // resolved style back.
  describe('with the real utility CSS compiled in', () => {
    let style: HTMLStyleElement

    beforeAll(async () => {
      style = document.createElement('style')
      style.textContent = await compiledUtilityCss([
        'bg-surface',
        'bg-surface-muted',
        'bg-accent-soft',
        'text-accent',
        'text-ink-secondary',
      ])
      document.head.appendChild(style)
    })

    afterAll(() => style.remove())

    it('paints the active tone with a real fill, not nothing', () => {
      const chip = mountChip('Created')
      document.body.appendChild(chip.element)

      const painted = getComputedStyle(chip.element).backgroundColor
      expect(painted).not.toBe('')
      expect(painted).not.toBe('transparent')
      expect(painted).not.toBe('rgba(0, 0, 0, 0)')

      chip.element.remove()
    })

    it('paints a card carrying bg-surface with a real fill, not nothing', () => {
      const card = document.createElement('div')
      card.className = 'bg-surface'
      document.body.appendChild(card)

      const painted = getComputedStyle(card).backgroundColor
      expect(painted).not.toBe('')
      expect(painted).not.toBe('transparent')
      expect(painted).not.toBe('rgba(0, 0, 0, 0)')

      card.remove()
    })
  })

  it('uses the design chip metrics without extra letter-spacing', () => {
    const classes = mountChip('Approved').classes().join(' ')
    expect(classes).toContain('font-mono')
    expect(classes).toContain('uppercase')
    expect(classes).not.toContain('tracking')
  })

  it('translates the label with the active locale', () => {
    i18n.global.locale.value = 'nl-NL'
    expect(mountChip('Declined').text()).toBe('Afgewezen')
  })

  it('renders the large variant at 34px/11px/0.06em for the details header, distinct from the list-row default', () => {
    const large = mountChip('Approved', 'large')
    expect(large.classes()).toEqual(
      expect.arrayContaining(['h-[34px]', 'px-[14px]', 'text-[11px]', 'tracking-[0.06em]']),
    )

    const listRow = mountChip('Approved')
    expect(listRow.classes()).not.toContain('h-[34px]')
    expect(listRow.classes()).not.toContain('tracking-[0.06em]')
  })
})
