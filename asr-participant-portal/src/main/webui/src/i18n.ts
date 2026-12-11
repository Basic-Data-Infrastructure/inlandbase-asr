import { i18n } from '@/i18n/index'
import deDE from './i18n/locales/ctn-de-DE.json'
import enGB from './i18n/locales/ctn-en-GB.json'
import nlNL from './i18n/locales/ctn-nl-NL.json'

const ASSOCIATION_MESSAGES = {
  'en-GB': enGB,
  'nl-NL': nlNL,
  'de-DE': deDE,
}

for (const [locale, messages] of Object.entries(ASSOCIATION_MESSAGES)) {
  i18n.global.mergeLocaleMessage(locale, messages)
}

export * from '@/i18n/index'