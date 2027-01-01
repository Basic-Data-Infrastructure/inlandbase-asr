import { watch } from 'vue'
import { createI18n } from 'vue-i18n'

import deDE from './locales/de-DE.json'
import enGB from './locales/en-GB.json'
import nlNL from './locales/nl-NL.json'
import supportedLocales from './supported-locales.json'

/**
 * App-wide i18n instance (ADR-00016): default and fallback locale en-GB, with
 * nl-NL and de-DE as the other supported locales. Composition API mode
 * (`legacy: false`) so components use `useI18n()` / `$t` under Vue 3
 * <script setup>.
 *
 * Messages come from centralized per-locale JSON catalogs under ./locales, never
 * from SFC <i18n> custom blocks, so they round-trip through external translation
 * tooling. The CI key-parity gate (localeKeyParity.spec.ts) keeps the catalogs
 * in lock-step.
 */
const MESSAGES = {
  'en-GB': enGB,
  'nl-NL': nlNL,
  'de-DE': deDE,
}

export type SupportedLocale = keyof typeof MESSAGES

/**
 * The locales the portals offer, read from supported-locales.json: asr-service
 * bundles the same file to decide which locale an intake or a locale switch may
 * send, so the two can never drift. Each entry needs a catalog in MESSAGES; the
 * supportedLocales spec holds the file and the catalogs together.
 */
export const SUPPORTED_LOCALES = supportedLocales as readonly SupportedLocale[]

export const DEFAULT_LOCALE: SupportedLocale = 'en-GB'

/**
 * Detects the best matching locale from the browser's language settings (TDR-CORE-0038).
 * Matches exact tags first, then falls back to matching the base language.
 */
export function detectLocale(): SupportedLocale {
  const browserLanguages = navigator.languages || [navigator.language]
  for (const lang of browserLanguages) {
    const match = matchSupported(lang)
    if (match) return match
  }
  return DEFAULT_LOCALE
}

/** The supported locale a language tag asks for: exact tag first, then base language. */
function matchSupported(tag: string | null | undefined): SupportedLocale | undefined {
  if (!tag) return undefined
  if ((SUPPORTED_LOCALES as readonly string[]).includes(tag)) return tag as SupportedLocale
  const baseLang = tag.split('-')[0]
  return SUPPORTED_LOCALES.find((supported) => supported.startsWith(`${baseLang}-`))
}

/**
 * Which locale to show, for every entry point in the app (COMP-667). One
 * resolver, three arms in order:
 *
 *   1. the locale the user chose before, carried on their token;
 *   2. the browser's preferred languages;
 *   3. English.
 *
 * An unsupported or stale token locale falls THROUGH rather than winning: a
 * hand-edited Keycloak attribute must not strand someone on a locale with no
 * catalog behind it. Public, anonymous surfaces pass nothing and therefore
 * always start at arm 2.
 */
export function resolveLocale(tokenLocale?: string | null): SupportedLocale {
  return matchSupported(tokenLocale) ?? detectLocale()
}

/**
 * How a locale selector offers the supported locales: in display order, each
 * with its short button label and its endonym for the accessible name. Kept
 * beside the catalogs rather than derived from the tag, so adding a regional
 * variant (de-AT next to de-DE) can't silently produce two "de" buttons.
 */
export const LOCALE_OPTIONS: readonly {
  locale: SupportedLocale
  label: string
  name: string
}[] = [
  { locale: 'nl-NL', label: 'nl', name: 'Nederlands' },
  { locale: 'en-GB', label: 'en', name: 'English' },
  { locale: 'de-DE', label: 'de', name: 'Deutsch' },
]

export const i18n = createI18n({
  legacy: false,
  // No token yet at module load: the resolver falls through to arm 2. Going
  // through it anyway keeps ONE answer to "which locale" in the codebase.
  locale: resolveLocale(),
  fallbackLocale: DEFAULT_LOCALE,
  messages: MESSAGES,
})

/**
 * Keeps the document's `lang` and `title` on the active locale, now and on every later switch. index.html is static
 * and keeps `lang="en"` and an English title only as the pre-JS fallback. It watches the global locale rather than
 * hooking the selector, because the locale is also written when a signed-in user's stored choice arrives. Returns
 * the function that stops following.
 *
 * @param titleKey message key of the portal's document title
 */
export function followLocaleInDocument(titleKey: string): () => void {
  const apply = () => {
    document.documentElement.lang = i18n.global.locale.value
    document.title = i18n.global.t(titleKey)
  }
  apply()
  return watch(() => i18n.global.locale.value, apply)
}
