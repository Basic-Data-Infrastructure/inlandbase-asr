import { onMounted, ref, type Ref } from 'vue'
import { useRoute } from 'vue-router'

import { isMockBuild } from '@/data/dataSource'
import type { WizardForm } from './wizardForm'

/**
 * Where the business-register lookup on Step 1 stands.
 *
 * - `off`: no lookup for this request (Germany, or a build with no lookup behind it); Step 1 keeps its plain form.
 * - `checking`: the register is being asked; its fields wait.
 * - `found`: the register knows the number; its legal name and address are shown as checked.
 * - `unchecked`: the applicant changed the number since the last check; the old answer no longer counts.
 * - `wrong-format`, `not-found`, `inactive`: the number cannot be registered; Next stays blocked and the applicant
 *   corrects the number.
 * - `participant`: the number belongs to an Active or Suspended participant; Next stays blocked.
 * - `unavailable`: the register is down or too slow; the applicant types the legal name, unchecked, and can still
 *   submit. An ASR admin checks the register before the request can be approved.
 */
export type RegisterLookupState =
  | 'off'
  | 'checking'
  | 'found'
  | 'unchecked'
  | 'wrong-format'
  | 'not-found'
  | 'inactive'
  | 'participant'
  | 'unavailable'

/** The states in which the number cannot be registered, so Next stays blocked. */
export const BLOCKING_LOOKUP_STATES: readonly RegisterLookupState[] = [
  'wrong-format',
  'not-found',
  'inactive',
  'participant',
]

/** What the register returns for a number it knows. */
export interface RegisterRecord {
  readonly legalName: string
  readonly street: string
  readonly houseNumber: string
  readonly addition: string
  readonly postalCode: string
  readonly city: string
}

/** The countries whose register is looked up: NL (KvK) and BE (KBO). Germany is always typed by hand. */
const LOOKUP_COUNTRIES = new Set(['NL', 'BE'])

/** How long the mock register takes to answer, so the checking state is visible. */
const MOCK_LOOKUP_DELAY_MS = 1200

/** The record the mock register returns for the seeded request: the KvK's for a Dutch one, the KBO's for a Belgian one. */
const MOCK_RECORDS: Record<string, RegisterRecord> = {
  NL: {
    legalName: 'Rotterdam Trade B.V.',
    street: 'Wilhelminakade',
    houseNumber: '909',
    addition: '',
    postalCode: '3072 AP',
    city: 'Rotterdam',
  },
  BE: {
    legalName: 'Scheldt Freight NV',
    street: 'Noorderlaan',
    houseNumber: '147',
    addition: 'bus 3',
    postalCode: '2030',
    city: 'Antwerpen',
  },
}

const MOCK_OUTCOMES: readonly RegisterLookupState[] = [
  'checking',
  'found',
  'wrong-format',
  'not-found',
  'inactive',
  'participant',
  'unavailable',
]

function isLookupState(value: unknown): value is RegisterLookupState {
  return typeof value === 'string' && (MOCK_OUTCOMES as readonly string[]).includes(value)
}

const ADDRESS_FIELDS = ['street', 'houseNumber', 'addition', 'postalCode', 'city'] as const

/**
 * The register lookup Step 1 runs when it opens. Design stage: only the mock build has a register behind it, and the
 * mock toolbar picks its answer with `?kvk=<state>` (default `found`). Every other build reports `off`, so Step 1
 * keeps its plain form until the backend lookup exists.
 *
 * A found record fills the registry legal name and the address fields the applicant left empty; a typed address is
 * never overwritten, the register's address is offered next to it instead. The name the applicant gave at intake
 * becomes the trading name.
 *
 * The applicant can change the number at any time: that clears the old answer (`unchecked`) until {@link check} asks
 * the register about the new one.
 */
export function useRegisterLookup(form: Ref<WizardForm>, countryCode: () => string, number: () => string) {
  const route = useRoute()
  const state = ref<RegisterLookupState>('off')
  const record = ref<RegisterRecord | null>(null)
  const tradingName = ref('')
  /** The number the request opened with; the mock toolbar's answer is about this one. */
  let openingNumber = ''
  /** Whether the register has answered once since Step 1 opened. */
  let answered = false

  function apply(outcome: RegisterLookupState): void {
    const first = !answered
    answered = true
    state.value = outcome
    if (outcome === 'found') {
      // A request that already holds its address (sent back, or past Step 1) is a company the register knows as
      // that: the mock answers with the request's own name and address, not the seeded company's.
      const seeded = MOCK_RECORDS[countryCode()] ?? MOCK_RECORDS.NL!
      const own = first && form.value.street.trim() !== '' && form.value.street !== seeded.street
      const found: RegisterRecord = own
        ? {
            legalName: form.value.legalName,
            street: form.value.street,
            houseNumber: form.value.houseNumber,
            addition: form.value.addition,
            postalCode: form.value.postalCode,
            city: form.value.city,
          }
        : seeded
      record.value = found
      form.value.legalName = found.legalName
      for (const field of ADDRESS_FIELDS) {
        if (form.value[field].trim() === '') form.value[field] = found[field]
      }
    } else if (outcome === 'unavailable' && first) {
      // The intake name is the trading name, not the registry legal name: the applicant types that one. Asked again
      // later, a legal name the applicant typed stays.
      form.value.legalName = ''
    }
  }

  function askedOutcome(): RegisterLookupState {
    const asked = route.query.kvk
    return isLookupState(asked) ? asked : 'found'
  }

  /**
   * Design stage: the mock answers the toolbar's pick for the number the request opened with. A corrected number is
   * one the register knows, so the applicant can see the fix go through. A register that was down is back when asked
   * again, so the applicant can see that too.
   */
  function mockOutcome(): RegisterLookupState {
    const asked = askedOutcome()
    if (state.value === 'unavailable') return 'found'
    if (number().trim() === openingNumber) return asked
    return 'found'
  }

  onMounted(() => {
    if (!isMockBuild(import.meta.env) || !LOOKUP_COUNTRIES.has(countryCode())) return
    tradingName.value = form.value.legalName
    openingNumber = number().trim()
    const outcome = askedOutcome()
    state.value = 'checking'
    if (outcome === 'checking') return
    setTimeout(() => apply(outcome), MOCK_LOOKUP_DELAY_MS)
  })

  /**
   * The applicant changed the number: the register's answer was about the old one, so it no longer counts, and the
   * legal name it supplied goes with it. A register that is down stays down: there is no answer to clear.
   */
  function numberChanged(): void {
    if (state.value === 'off' || state.value === 'unavailable' || state.value === 'checking') return
    if (state.value === 'found') form.value.legalName = ''
    record.value = null
    state.value = 'unchecked'
  }

  /**
   * Asks the register about the number as it stands now: after a correction, or again when it was down. A number
   * in the wrong format is refused without asking. Resolves with the answer once it is in.
   */
  function check(formatValid: boolean): Promise<RegisterLookupState> {
    if (!formatValid) {
      if (state.value === 'found') form.value.legalName = ''
      record.value = null
      state.value = 'wrong-format'
      return Promise.resolve(state.value)
    }
    const outcome = mockOutcome()
    state.value = 'checking'
    return new Promise((resolve) => {
      setTimeout(() => {
        apply(outcome)
        resolve(outcome)
      }, MOCK_LOOKUP_DELAY_MS)
    })
  }

  return { state, record, tradingName, numberChanged, check }
}
