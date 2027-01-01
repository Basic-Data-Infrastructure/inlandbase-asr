import { DESIGN_SUSPENSION } from './participantDetailFixtures'

/**
 * The design participant's assessments (North Sea): its admission, a reassessment in September, and the one the mock
 * toolbar puts on screen. Fixed ids, so a toolbar state always opens the same page.
 */

/** The reassessment moments the mock toolbar can put on screen. */
export const ASSESSMENT_SCENARIOS = [
  'running',
  'changes',
  'incomplete',
  'no-changes',
  'info-requested',
  'info-answered',
  'finished',
  'suspended-changes',
  'finished-incomplete',
  'failed-check',
  'still-fails',
  'new-check',
  'extract-expired',
  'extract-missing',
] as const
export type AssessmentScenario = (typeof ASSESSMENT_SCENARIOS)[number]

export const DESIGN_ASSESSMENT = {
  admission: '00000000-0000-4000-8000-0000000a5000',
  september: '00000000-0000-4000-8000-0000000a5001',
  current: '00000000-0000-4000-8000-0000000a5002',
} as const

/** The review records of the two reassessments: the participant's data with that run's check results. */
export const DESIGN_ASSESSMENT_REVIEW = {
  september: 'aaaa5001-0000-4000-8000-000000000001',
  current: 'aaaa5002-0000-4000-8000-000000000002',
} as const

/** The admin who decided the admission and the September reassessment. */
export const ASSESSOR_NAME = DESIGN_SUSPENSION.actorName

export const SEPTEMBER_REASSESSMENT = {
  startedAt: '2026-09-15T09:10:00Z',
  decidedAt: '2026-09-15T10:30:00Z',
  reason: 'Gegevens ongewijzigd, geen signalen.',
} as const

/** The address the register gave at admission, and the one it gives now. */
export const ADMISSION_ADDRESS = 'Havenweg 12 B, 3089 JB Rotterdam'
export const MOVED_ADDRESS = 'Havenweg 40, 3089 JB Rotterdam'

/** The btw number the service checks since the last review: the check that is new in the design participant's run. */
export const NEW_VAT_NUMBER = 'NL001234567B01'

/** The LEI was invalid at admission; the admin admitted the participant anyway. */
export const LEI_OVERRIDE = {
  by: ASSESSOR_NAME,
  at: '2026-03-12T13:50:00Z',
  reason: 'LEI wordt vernieuwd bij GLEIF; geen bezwaar voor toelating.',
} as const

/** The day the register says the company was struck off, in the suspended participant's reassessment. */
export const DEREGISTERED_ON = '2026-12-01'

/** The countries a reassessment is shown for: each has its own participant, register and story. */
export type AssessmentCountry = 'NL' | 'BE' | 'DE'

/**
 * One reassessment story per country: the company moved. The KvK and the KBO are queried, so the check finds the new
 * address; Germany's register is not, so the admin finds it by hand. The admin asks for a document that shows it, the
 * participant answers with one and says what it is.
 */
export interface AssessmentStory {
  readonly participantId: string
  readonly assessmentId: string
  readonly reviewId: string
  /** The register the service queries; none in Germany. */
  readonly register?: string
  /** The address the register gives now. */
  readonly movedAddress: string
  readonly question: string
  readonly answer: {
    readonly text: string
    readonly by: string
    readonly document: { readonly name: string; readonly kind: string; readonly title: string; readonly lines: readonly string[] }
  }
  /** The reason the admin closes it with. */
  readonly outcomeReason: string
}

export const ASSESSMENT_STORY: Record<AssessmentCountry, AssessmentStory> = {
  NL: {
    participantId: '00000000-0000-4000-8000-000000000f01',
    assessmentId: DESIGN_ASSESSMENT.current,
    reviewId: DESIGN_ASSESSMENT_REVIEW.current,
    register: 'KvK',
    movedAddress: MOVED_ADDRESS,
    question:
      'Uw adres in het KvK-handelsregister is gewijzigd. Klopt het nieuwe vestigingsadres? Stuur een document mee waaruit dat blijkt.',
    answer: {
      text: 'Klopt, we zijn per 1 december verhuisd naar Havenweg 40, 3089 JB Rotterdam.',
      by: 'Arda Yilmaz',
      document: {
        name: 'huurovereenkomst-havenweg-40.pdf',
        kind: 'other',
        title: 'Huurovereenkomst bedrijfsruimte',
        lines: ['Synthetisch demonstratiedocument.', 'Huurder: North Sea Logistics B.V.', 'Adres: Havenweg 40, 3089 JB Rotterdam', 'Ingangsdatum: 1 december 2026'],
      },
    },
    outcomeReason: 'Verhuizing bevestigd met huurovereenkomst.',
  },
  BE: {
    participantId: '00000000-0000-4000-8000-000000000f03',
    assessmentId: '00000000-0000-4000-8000-0000000b5002',
    reviewId: 'bbbb5002-0000-4000-8000-000000000002',
    register: 'KBO',
    movedAddress: 'Noorderlaan 147, 2030 Antwerpen',
    question: 'Uw adres in de KBO is gewijzigd. Klopt het nieuwe adres? Stuur een document mee waaruit dat blijkt.',
    answer: {
      text: 'Dat klopt. Onze zetel is sinds 1 december gevestigd op Noorderlaan 147, 2030 Antwerpen.',
      by: 'Wouter Janssens',
      document: {
        name: 'huurovereenkomst-noorderlaan-147.pdf',
        kind: 'other',
        title: 'Huurovereenkomst bedrijfsruimte',
        lines: ['Synthetisch demonstratiedocument.', 'Huurder: Berendrecht Container Services NV', 'Adres: Noorderlaan 147, 2030 Antwerpen', 'Ingangsdatum: 1 december 2026'],
      },
    },
    outcomeReason: 'Verhuizing bevestigd met huurovereenkomst.',
  },
  DE: {
    participantId: '00000000-0000-4000-8000-000000000f04',
    assessmentId: '00000000-0000-4000-8000-0000000d5002',
    reviewId: 'dddd5002-0000-4000-8000-000000000002',
    movedAddress: 'Am Sandtorpark 8, 20457 Hamburg',
    question:
      'Im Handelsregister steht eine neue Anschrift: Am Sandtorpark 8, 20457 Hamburg. Ist sie korrekt? Bitte senden Sie ein Dokument mit, das dies belegt.',
    answer: {
      text: 'Ja, wir sind zum 1. Dezember umgezogen. Der Mietvertrag ist beigefügt.',
      by: 'Henrik Albers',
      document: {
        name: 'mietvertrag-am-sandtorpark-8.pdf',
        kind: 'other',
        title: 'Mietvertrag Gewerberaum',
        lines: ['Synthetisches Beispieldokument.', 'Mieter: Elbtor Container Logistik GmbH', 'Anschrift: Am Sandtorpark 8, 20457 Hamburg', 'Mietbeginn: 1. Dezember 2026'],
      },
    },
    outcomeReason: 'Umzug mit Mietvertrag bestätigt.',
  },
}

/** The story of a participant that has one. */
export const storyOf = (participantId: string): AssessmentStory | undefined =>
  Object.values(ASSESSMENT_STORY).find((story) => story.participantId === participantId)
