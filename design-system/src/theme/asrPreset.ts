import { definePreset } from '@primeuix/themes'
import Aura from '@primeuix/themes/aura'

import { brandScale } from './brandScale'
import tokensCss from './tokens.css?raw'

/**
 * ASR portal theme preset, translated once from the Claude Design export
 * (asr-participant-portal/design/2026-07-15-onboarding, "Tweakable theme" block:
 * accent Indigo, surface Cool grey #f7f8fa, corners Rounded).
 *
 * The portal ships a single fixed scheme exactly as designed — light content
 * surfaces with a dark sidebar zone (see the Tailwind `sidebar-*` tokens in
 * tokens.css, next to this file); there is no user-facing light/dark toggle (ADR-00028,
 * design/DESIGN-FEEDBACK.md).
 */

/**
 * The brand ramp, read from the brand block in tokens.css: that block is the one place a client's colour is set, so
 * the preset holds no copy of it. Slot 600 is the brand colour itself (the design accent), slot 50 its soft tint.
 */
const brand = brandScale(tokensCss)

/**
 * Design neutrals mapped onto the Aura surface ramp: canvas #f7f8fa, card
 * white, border steps #f1f2f5/#eceef2/#d8dbe2, ink steps #8b909e → #2b2f3a,
 * and the sidebar darks #23252e/#14161c at the deep end.
 */
const asrSurface = {
  0: '#ffffff',
  50: '#f7f8fa',
  100: '#f1f2f5',
  200: '#eceef2',
  300: '#d8dbe2',
  400: '#8b909e',
  500: '#6d7280',
  600: '#667085',
  700: '#565a68',
  800: '#2b2f3a',
  900: '#23252e',
  950: '#14161c',
} as const

export const AsrPreset = definePreset(Aura, {
  primitive: {
    // The same radii as tokens.css's semantic tokens, which sit on Tailwind's
    // scale: controls 8px, cards 12px, modals 16px. Aura reads md for form
    // fields and xl for modals, so those carry the control and modal values.
    borderRadius: {
      none: '0',
      xs: '4px',
      sm: '6px',
      md: '8px',
      lg: '12px',
      xl: '16px',
      icon: '8px',
      tile: '8px',
      row: '12px',
      card: '12px',
      modal: '16px',
    },
    brand,
  },
  semantic: {
    primary: {
      50: '{brand.50}',
      100: '{brand.100}',
      200: '{brand.200}',
      300: '{brand.300}',
      400: '{brand.400}',
      500: '{brand.500}',
      600: '{brand.600}',
      700: '{brand.700}',
      800: '{brand.800}',
      900: '{brand.900}',
      950: '{brand.950}',
    },
    focusRing: {
      width: '2px',
      style: 'solid',
      color: '{primary.600}',
      offset: '1px',
    },
    colorScheme: {
      light: {
        surface: asrSurface,
        primary: {
          color: '{primary.600}',
          contrastColor: '#ffffff',
          hoverColor: '{primary.700}',
          activeColor: '{primary.800}',
        },
        highlight: {
          background: '{primary.50}',
          focusBackground: '{primary.100}',
          color: '{primary.600}',
          focusColor: '{primary.700}',
        },
      },
    },
  },
})
