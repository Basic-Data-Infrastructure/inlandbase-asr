import { expect } from 'vitest'
import type { DOMWrapper } from '@vue/test-utils'

import { buildNavEntries, type SidebarEntry } from '@/composables/useNavEntries'

type Shape = { tag: string; attrs: Record<string, string> }

const rect = (x: string, y: string, width: string, height: string, rx?: string): Shape => ({
  tag: 'rect',
  attrs: { x, y, width, height, ...(rx ? { rx } : {}) },
})
const path = (d: string): Shape => ({ tag: 'path', attrs: { d } })

/** The three 16px entry glyphs, by icon identity, as the design drop draws them. */
export const NAV_GLYPHS: Record<SidebarEntry['icon'], Shape[]> = {
  overview: [rect('3', '3', '7', '9'), rect('14', '3', '7', '5'), rect('14', '12', '7', '9'), rect('3', '16', '7', '5')],
  organisation: [path('M3 21h18M6 21V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v17M15 9h3a1 1 0 0 1 1 1v11M9 7h3M9 11h3M9 15h3')],
  systems: [rect('2', '4', '20', '7', '2'), rect('2', '14', '20', '7', '2'), path('M6 8h.01M6 18h.01')],
}

export const NAV_LABELS = { overview: 'Overview', profile: 'Organisation', systems: 'Systems' } as const

type EntryKey = SidebarEntry['key']

/** The icon identity each entry key carries, read from the entries the shell really builds. */
const ENTRY_ICONS = Object.fromEntries(
  buildNavEntries({ participantCount: 1, awaitingAnswerCount: 0 }).sidebarEntries.map((e) => [e.key, e.icon]),
) as Record<EntryKey, SidebarEntry['icon']>

/** Asserts one entry row carries its decorative glyph before the label, per the drop. */
export function expectEntryIcon(row: Pick<DOMWrapper<Element>, 'element' | 'classes'>, key: EntryKey, active: boolean): void {
  const el = row.element as HTMLElement
  expect(row.classes()).toEqual(expect.arrayContaining(['flex', 'items-center', 'gap-[11px]']))
  expect(el.querySelectorAll('svg')).toHaveLength(1)
  const svg = el.firstElementChild as SVGElement
  expect(svg.tagName.toLowerCase()).toBe('svg')
  expect(el.firstChild).toBe(svg)
  const attr = (n: string) => svg.getAttribute(n)
  expect(attr('width')).toBe('16')
  expect(attr('height')).toBe('16')
  expect(attr('viewBox')).toBe('0 0 24 24')
  expect(attr('stroke')).toBe('currentColor')
  expect(attr('stroke-width')).toBe('2')
  expect(attr('fill')).toBe('none')
  expect(attr('aria-hidden')).toBe('true')
  expect(attr('focusable')).toBe('false')
  expect(attr('style')).toBeNull()
  expect(attr('color')).toBeNull()
  expect(Array.from(svg.classList).filter((c) => /^(text-|stroke-)/.test(c))).toEqual([])
  const shapes = Array.from(svg.children).map((c) => ({
    tag: c.tagName.toLowerCase(),
    attrs: Object.fromEntries(
      Array.from(c.attributes)
        .filter((a) => !['stroke-linecap', 'stroke-linejoin'].includes(a.name))
        .map((a) => [a.name, a.value]),
    ),
  }))
  expect(shapes).toEqual(NAV_GLYPHS[ENTRY_ICONS[key]])
  expect(el.textContent?.trim()).toBe(NAV_LABELS[key])
  expect(row.classes().includes('text-accent')).toBe(active)
}
