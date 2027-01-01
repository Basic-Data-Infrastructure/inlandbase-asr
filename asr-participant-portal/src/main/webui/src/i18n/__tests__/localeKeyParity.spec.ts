import { describe, expect, it } from 'vitest'

import deDE from '@/i18n/locales/de-DE.json'
import enGB from '@/i18n/locales/en-GB.json'
import nlNL from '@/i18n/locales/nl-NL.json'

/**
 * CI key-parity gate (ADR-00016): every supported locale catalog must expose
 * exactly the same set of message keys, so no locale silently misses a string.
 * This spec runs inside `./mvnw verify` via the Quinoa `test` script, so a
 * divergence fails the build — no separate workflow step is needed.
 *
 * The catalogs are centralized per-locale JSON files (not SFC <i18n> blocks) so
 * they round-trip through external translation tooling (ADR-00016 RdN note).
 */

type MessageTree = { [key: string]: string | MessageTree }

/** Recursively collect dotted key paths for every leaf (string) message. */
function flattenKeys(tree: MessageTree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return typeof value === 'string' ? [path] : flattenKeys(value, path)
  })
}

const catalogs: Record<string, MessageTree> = {
  'en-GB': enGB,
  'nl-NL': nlNL,
  'de-DE': deDE,
}

describe('locale catalog key parity', () => {
  const referenceLocale = 'en-GB'
  const referenceKeys = flattenKeys(catalogs[referenceLocale]).sort()

  it.each(
    Object.keys(catalogs).filter((locale) => locale !== referenceLocale),
  )('%s exposes exactly the same message keys as %s', (locale) => {
    const localeKeys = flattenKeys(catalogs[locale]).sort()

    const missing = referenceKeys.filter((key) => !localeKeys.includes(key))
    const extra = localeKeys.filter((key) => !referenceKeys.includes(key))

    expect(
      missing,
      `${locale} is missing keys present in ${referenceLocale}`,
    ).toEqual([])
    expect(
      extra,
      `${locale} has keys absent from ${referenceLocale}`,
    ).toEqual([])
  })
})

/**
 * bdi-core/portal-shared/design/DESIGN.md § Tabs keeps the review-queue TAB and
 * the `ARCHIVED` STATUS apart — "Archive" is the tab, "Archived" is the status.
 * Key parity above compares key sets only, so it cannot see a locale whose two
 * labels collapse into one word (de-DE read "Archiviert" for both).
 */
describe('locale catalog value contracts', () => {
  it.each(Object.keys(catalogs))(
    '%s labels the archive tab differently from the ARCHIVED status',
    (locale) => {
      const catalog = catalogs[locale] as unknown as {
        requests: { tabs: { archived: string } }
        status: { Archived: string }
      }

      expect(
        catalog.requests.tabs.archived,
        `${locale} collapses the Archive tab into the ARCHIVED status label`,
      ).not.toBe(catalog.status.Archived)
    },
  )
})

/**
 * The evidence modal's footer note used to end with a claim that closing the window changes no
 * stored answer. The modal is not read-only — a restatable row's evidence verdict and a check's
 * judgement are both written from inside it — so that sentence invited the reader to believe
 * the opposite of what the screen does, and the design drop's own copy is simply "Every decision
 * is logged." Checked against the exact stale sentence in each catalogue's own language, not
 * just en-GB: a fix that only landed in one would leave the claim standing in the other two.
 */
const STALE_CLOSING_CLAIM: Record<string, string> = {
  'en-GB': 'Closing this window does not change any stored answer.',
  'nl-NL': 'Dit venster sluiten wijzigt geen opgeslagen antwoord.',
  'de-DE': 'Das Schließen dieses Fensters ändert keine gespeicherte Antwort.',
}

describe('evidence modal logging note no longer claims closing changes no stored answer', () => {
  it.each(Object.keys(catalogs))('%s drops the stale claim', (locale) => {
    const catalog = catalogs[locale] as unknown as { details: { evidenceModal: { logged: string } } }

    expect(catalog.details.evidenceModal.logged).not.toContain(STALE_CLOSING_CLAIM[locale])
  })
})

/**
 * A request the account holder refused has its own wording next to the withdrawal wording. Key parity above cannot see
 * a holder key that dropped or renamed a placeholder its withdrawal sibling carries, so each pair is compared too.
 */
const HOLDER_DECLINED_KEYS: Record<string, string> = {
  'details.outcome.holderDeclined.byOn': 'details.outcome.cancelled.byOn',
  'details.outcome.holderDeclined.on': 'details.outcome.cancelled.on',
  'details.outcome.holderDeclined.plain': 'details.outcome.cancelled.plain',
  'details.outcome.holderDeclined.title': 'details.outcome.cancelled.title',
  'details.banner.holderDeclined.title': 'details.banner.cancelled.title',
  'details.banner.holderDeclined.text': 'details.banner.cancelled.text',
  'applicant.appStatus.HolderDeclined.headline': 'applicant.appStatus.Cancelled.headline',
  'applicant.appStatus.HolderDeclined.body': 'applicant.appStatus.Cancelled.body',
}

function messageAt(catalog: MessageTree, path: string): string | undefined {
  let node: string | MessageTree | undefined = catalog
  for (const segment of path.split('.')) {
    if (typeof node !== 'object') return undefined
    node = node[segment]
  }
  return typeof node === 'string' ? node : undefined
}

const placeholdersOf = (message: string) => [...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

describe('holder-declined copy exists in every locale with its withdrawal sibling placeholders', () => {
  const cases = Object.keys(catalogs).flatMap((locale) =>
    Object.entries(HOLDER_DECLINED_KEYS).map(([key, sibling]) => [locale, key, sibling] as const),
  )

  it.each(cases)('%s: %s', (locale, key, sibling) => {
    const message = messageAt(catalogs[locale], key)
    const siblingMessage = messageAt(catalogs[locale], sibling)

    expect(message, `${locale} lacks ${key}`).toBeTruthy()
    expect(siblingMessage, `${locale} lacks ${sibling}`).toBeTruthy()
    expect(placeholdersOf(message ?? '')).toEqual(placeholdersOf(siblingMessage ?? ''))
  })
})

/**
 * `onboarding.validation.website.url` is the backend's refusal of a website, shown as-is wherever no screen maps it to
 * a sentence of its own. The backend accepts a scheme-less website, so the copy names both accepted forms and never
 * claims a scheme is required. It keeps the message style of its `onboarding.validation.*` neighbours: lower-case,
 * no full stop.
 */
const WEBSITE_URL_MESSAGE: Record<string, string> = {
  'en-GB': 'must be a web address such as www.example.com or https://example.com',
  'nl-NL': 'moet een webadres zijn, zoals www.voorbeeld.nl of https://voorbeeld.nl',
  'de-DE': 'muss eine Webadresse sein, z. B. www.beispiel.de oder https://beispiel.de',
}

describe('website refusal message names both accepted forms', () => {
  it.each(Object.keys(catalogs))('%s', (locale) => {
    const message = messageAt(catalogs[locale], 'onboarding.validation.website.url')

    expect(message).toBe(WEBSITE_URL_MESSAGE[locale])
    expect(message).not.toContain('http://')
  })
})
