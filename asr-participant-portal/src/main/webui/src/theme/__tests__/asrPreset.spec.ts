import { describe, expect, it } from 'vitest'

import { AsrPreset } from '@/theme/asrPreset'

// The preset is the one-time translation of the Claude Design export
// (design/2026-07-15-onboarding, tweakable-theme block). These specs pin the
// design-pinned anchor values so theme edits can't silently drift from the
// designer's tokens.
describe('AsrPreset design tokens', () => {
  const primitive = AsrPreset.primitive as Record<string, Record<string, string>>
  const semantic = AsrPreset.semantic as {
    primary: Record<string, string>
    colorScheme: { light: { surface: Record<string, string> }; dark?: unknown }
  }

  it('anchors the primary ramp on the design accent #2f3ee0 with its soft tint', () => {
    expect(primitive.indigo[600]).toBe('#2f3ee0')
    expect(primitive.indigo[50]).toBe('#eef0fe')
    expect(semantic.primary[600]).toBe('{indigo.600}')
  })

  it('maps the design neutrals onto the surface ramp (canvas, hairlines, ink, sidebar)', () => {
    const surface = semantic.colorScheme.light.surface
    expect(surface[50]).toBe('#f7f8fa') // canvas "Cool grey"
    expect(surface[200]).toBe('#eceef2') // hairline
    expect(surface[600]).toBe('#667085') // secondary ink
    expect(surface[800]).toBe('#2b2f3a') // primary ink
    expect(surface[950]).toBe('#14161c') // sidebar
  })

  it('uses the same radii as tokens.css: 8px controls, 12px cards, 16px modals', () => {
    expect(primitive.borderRadius.md).toBe('8px')
    expect(primitive.borderRadius.lg).toBe('12px')
    expect(primitive.borderRadius.xl).toBe('16px')
  })

  it('mirrors tokens.css`s semantic radius slots', () => {
    expect(primitive.borderRadius.xs).toBe('4px')
    expect(primitive.borderRadius.icon).toBe('8px')
    expect(primitive.borderRadius.tile).toBe('8px')
    expect(primitive.borderRadius.row).toBe('12px')
    expect(primitive.borderRadius.card).toBe('12px')
    expect(primitive.borderRadius.modal).toBe('16px')
  })
})
