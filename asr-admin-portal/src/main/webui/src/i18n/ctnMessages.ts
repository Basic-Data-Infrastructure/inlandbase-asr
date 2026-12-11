import { i18n } from '@/i18n'

import deDE from './locales/ctn-de-DE.json'
import enGB from './locales/ctn-en-GB.json'
import nlNL from './locales/ctn-nl-NL.json'

/**
 * The CTN-owned sentences, merged into the core-ui i18n instance. The bulk-import row errors name CTN's register
 * types (KvK, KBO, Registerart) and the enrichment names are CTN's own enrichers, so they live here and not in
 * the library's catalogs. Importing this module merges
 * them once; the portal's entry point and the spec setup file both import it.
 */
const CTN_MESSAGES = {
  'en-GB': enGB,
  'nl-NL': nlNL,
  'de-DE': deDE,
}

for (const [locale, messages] of Object.entries(CTN_MESSAGES)) {
  i18n.global.mergeLocaleMessage(locale, messages)
}
