import { describe, expect, it } from 'vitest'

import { i18n } from '@/i18n'

type MessageTree = { [key: string]: string | MessageTree }

const ctnCopy: Record<string, Record<string, string>> = {
  'en-GB': {
    'public.register.marketing.eyebrow': 'Connected Trade Network',
    'public.register.marketing.lead':
      'Register your organisation to securely share and access trade data with verified partners across the network.',
    'participant.overview.leadActive':
      'Your organisation is an active participant in the Connected Trade Network.',
    'participant.overview.leadSuspended':
      "Your organisation's participation in the Connected Trade Network is currently suspended.",
    'participant.overview.tiles.systems.body':
      'Registered systems that interact with the Connected Trade Network.',
    'participant.profile.systemsPage.lead':
      'Registered systems that interact with the Connected Trade Network.',
    'participant.suspendedBanner.body':
      "Your organisation's access to the Connected Trade Network is currently suspended. You are not able to use CTN while the suspension is in place. Contact the ASR team to discuss the next steps for your organisation.",
  },
  'nl-NL': {
    'public.register.marketing.eyebrow': 'Connected Trade Network',
    'public.register.marketing.lead':
      'Registreer uw organisatie om veilig handelsdata te delen en te raadplegen met geverifieerde partners in het netwerk.',
    'participant.overview.leadActive':
      'Uw organisatie is een actieve deelnemer aan het Connected Trade Network.',
    'participant.overview.leadSuspended':
      'De deelname van uw organisatie aan het Connected Trade Network is momenteel geschorst.',
    'participant.overview.tiles.systems.body':
      'Geregistreerde systemen die met het Connected Trade Network communiceren.',
    'participant.profile.systemsPage.lead':
      'Geregistreerde systemen die communiceren met het Connected Trade Network.',
    'participant.suspendedBanner.body':
      'De toegang van uw organisatie tot het Connected Trade Network is momenteel geschorst. U kunt CTN niet gebruiken zolang de schorsing duurt. Neem contact op met het ASR-team om de vervolgstappen voor uw organisatie te bespreken.',
  },
  'de-DE': {
    'public.register.marketing.eyebrow': 'Connected Trade Network',
    'public.register.marketing.lead':
      'Registrieren Sie Ihre Organisation, um Handelsdaten sicher mit geprüften Partnern im Netzwerk auszutauschen und abzurufen.',
    'participant.overview.leadActive':
      'Ihre Organisation ist ein aktiver Teilnehmer am Connected Trade Network.',
    'participant.overview.leadSuspended':
      'Die Teilnahme Ihrer Organisation am Connected Trade Network ist derzeit gesperrt.',
    'participant.overview.tiles.systems.body':
      'Registrierte Systeme, die mit dem Connected Trade Network interagieren.',
    'participant.profile.systemsPage.lead':
      'Registrierte Systeme, die mit dem Connected Trade Network interagieren.',
    'participant.suspendedBanner.body':
      'Der Zugang Ihrer Organisation zum Connected Trade Network ist derzeit gesperrt. Solange die Sperrung besteht, können Sie CTN nicht nutzen. Wenden Sie sich an das ASR-Team, um die nächsten Schritte für Ihre Organisation zu besprechen.',
  },
}

function messageAt(catalog: MessageTree, path: string): string {
  let node: string | MessageTree = catalog
  for (const segment of path.split('.')) {
    if (typeof node === 'string') throw new Error(`Missing message: ${path}`)
    node = node[segment]
    if (node === undefined) throw new Error(`Missing message: ${path}`)
  }
  if (typeof node !== 'string') throw new Error(`Message is not a string: ${path}`)
  return node
}

describe('participant association locale overrides', () => {
  it.each(Object.keys(ctnCopy))('%s keeps the existing CTN wording in the participant app', (locale) => {
    const participant = i18n.global.getLocaleMessage(locale) as MessageTree

    for (const [key, expected] of Object.entries(ctnCopy[locale])) {
      expect(messageAt(participant, key), `${locale} CTN override ${key}`).toBe(expected)
    }
  })
})