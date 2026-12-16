import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import NewRequestView from '../NewRequestView.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import { resetMockOnboardingData } from '@/data/mock'
import {
  ADOPT_ENDED_WITHIN_MS,
  POLL_INTERVAL_MS,
  SUCCEEDED_DISMISS_MS,
  useImportTask,
} from '@/composables/useImportTask'
import {
  ImportFileError,
  ImportValidationError,
  UpstreamTimeoutError,
  onboardingDataSource,
  type BackgroundTask,
  type ImportRowError,
  type RowWarning,
} from '@/data'

/**
 * COMP-788: the locked-title, drop-title and submit-button text carry the
 * named type-scale tokens (`text-body`, `text-panel-title`) rather than the
 * arbitrary `text-[14.5px]` / `text-[16px]` literals swept off this file.
 * Mounted through `NewRequestView`'s bulk tab, as `BulkUploadView.spec.ts`
 * already does — the panel is not routed to standalone.
 */
let pinia: Pinia
let router: Router
let importSpy: MockInstance<typeof onboardingDataSource.importOnboardingRequests> | undefined
// Every wrapper shares the global i18n instance, so one left mounted would re-render on each later locale write.
const mounted: VueWrapper[] = []

async function mountBulk() {
  router.push('/admin/requests/new?tab=bulk')
  await router.isReady()
  const wrapper = mount(NewRequestView, {
    global: { plugins: [pinia, router, i18n] },
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

async function switchLocale(locale: 'en-GB' | 'nl-NL' | 'de-DE') {
  i18n.global.locale.value = locale
  await flushPromises()
}

describe('BulkUploadPanel', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    // Only this spy: restoreAllMocks would also reset setup.ts's global matchMedia/fetch stubs.
    importSpy?.mockRestore()
    importSpy = undefined
  })

  it('renders the locked title and submit button with named type-scale tokens, not arbitrary literals', async () => {
    const wrapper = await mountBulk()

    const lockedTitle = wrapper.get('[data-testid="upload-locked"]').find('div.text-body')
    expect(lockedTitle.exists()).toBe(true)

    const submit = wrapper.get('[data-testid="bulk-submit"]')
    expect(submit.classes()).toContain('text-body')
    expect(submit.classes()).not.toContain('text-[14.5px]')

    await wrapper.get('[data-testid="bulk-country"]').setValue('NL')

    const dropTitle = wrapper.get('[data-testid="upload-dropzone"]').find('div.text-panel-title')
    expect(dropTitle.exists()).toBe(true)
  })

  describe('row error messages follow the portal language', () => {
    /** Uploads one file the stubbed server rejects with these row errors; returns the mounted panel showing them. */
    async function rejectWith(rowErrors: ImportRowError[]) {
      importSpy = vi
        .spyOn(onboardingDataSource, 'importOnboardingRequests')
        .mockRejectedValue(new ImportValidationError(rowErrors))
      const wrapper = await mountBulk()
      await wrapper.get('[data-testid="bulk-country"]').setValue('NL')
      const input = wrapper.get('[data-testid="file-input"]')
      Object.defineProperty(input.element, 'files', {
        value: [new File(['stub'], 'rows.xlsx')],
        configurable: true,
      })
      await input.trigger('change')
      await wrapper.get('[data-testid="bulk-submit"]').trigger('click')
      await flushPromises()
      return wrapper
    }

    const errorsText = (wrapper: VueWrapper) => wrapper.get('[data-testid="import-errors"]').text()

    it('renders exactly one line for a row carrying a single applicantEmail error', async () => {
      const wrapper = await rejectWith([
        {
          row: 3,
          column: 'applicantEmail',
          message: 'must be a well-formed email address',
          key: 'onboarding.validation.applicantEmail.email',
        },
      ])

      const items = wrapper.findAll('[data-testid="import-error-item"]')
      expect(items).toHaveLength(1)
      expect(items[0]!.text()).toContain('Row 3')
    })

    it('renders known keys in the house wording and re-translates them when the portal language changes', async () => {
      const wrapper = await rejectWith([
        { row: 2, column: 'legalName', message: 'must not be blank', key: 'onboarding.validation.legalName.notBlank' },
        {
          row: 3,
          column: 'applicantName',
          message: 'must not be blank',
          key: 'onboarding.validation.applicantName.notBlank',
        },
        {
          row: 4,
          column: 'applicantEmail',
          message: 'must have a domain with a top-level domain (e.g. name@organisation.com)',
          key: 'onboarding.validation.applicantEmail.domain',
        },
        {
          row: 5,
          column: 'applicantEmail',
          message: 'must be a well-formed email address',
          key: 'onboarding.validation.applicantEmail.email',
        },
        {
          row: 6,
          column: 'countryCode',
          message: 'must be an ISO-3166-1 alpha-2 country code',
          key: 'onboarding.validation.isoCountryCode',
        },
      ])

      const expected = {
        'en-GB': [
          'legalName: This field is required.',
          "applicantName: The representative's name is required.",
          'applicantEmail: Enter an email address with a domain, e.g. name@organisation.com.',
          'applicantEmail: must be a valid email address',
          'countryCode: must be a two-letter ISO country code, e.g. NL',
        ],
        'nl-NL': [
          'legalName: Dit veld is verplicht.',
          'applicantName: De naam van de vertegenwoordiger is verplicht.',
          'applicantEmail: Vul een e-mailadres met domein in, bijv. naam@organisatie.nl.',
          'applicantEmail: moet een geldig e-mailadres zijn',
          'countryCode: moet een ISO-landcode van twee letters zijn, bijv. NL',
        ],
        'de-DE': [
          'legalName: Dieses Feld ist erforderlich.',
          'applicantName: Der Name des Vertreters ist erforderlich.',
          'applicantEmail: Geben Sie eine E-Mail-Adresse mit Domain ein, z. B. name@organisation.de.',
          'applicantEmail: muss eine gültige E-Mail-Adresse sein',
          'countryCode: muss ein zweistelliger ISO-Ländercode sein, z. B. DE',
        ],
      } as const

      // One mount, then live switches: the list already on screen must follow the language.
      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const text = errorsText(wrapper)
        for (const line of expected[locale]) expect(text, locale).toContain(line)
        expect(text, locale).not.toContain('must not be blank')
      }
    })

    it('translates a blank applicant email and the parameterless identifier violations by key, in every language', async () => {
      const wrapper = await rejectWith([
        {
          row: 2,
          column: 'applicantEmail',
          message: 'must not be blank',
          key: 'onboarding.validation.applicantEmail.notBlank',
        },
        { row: 3, column: 'kvkNumber', message: 'must be 8 digits', key: 'onboarding.validation.kvkNumber.pattern' },
        {
          row: 4,
          column: 'registerType',
          message: 'must be one of HRA, HRB, GnR, PR, VR, GsR',
          key: 'onboarding.validation.registerType.pattern',
        },
      ])

      const expected = {
        'en-GB': [
          'applicantEmail: This field is required.',
          'kvkNumber: must be 8 digits',
          'registerType: must be one of HRA, HRB, GnR, PR, VR, GsR',
        ],
        'nl-NL': [
          'applicantEmail: Dit veld is verplicht.',
          'kvkNumber: moet uit 8 cijfers bestaan',
          'registerType: moet een van HRA, HRB, GnR, PR, VR, GsR zijn',
        ],
        'de-DE': [
          'applicantEmail: Dieses Feld ist erforderlich.',
          'kvkNumber: muss aus 8 Ziffern bestehen',
          'registerType: muss einer von HRA, HRB, GnR, PR, VR, GsR sein',
        ],
      } as const

      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const text = errorsText(wrapper)
        for (const line of expected[locale]) expect(text, locale).toContain(line)
      }
    })

    it('renders the backend wording in en-GB and a translation in nl-NL and de-DE for the remaining identifier keys', async () => {
      const rows = [
        ['enterpriseNumber', 'notNull', 'must not be null'],
        ['enterpriseNumber', 'pattern', 'must be 10 digits (dots optional)'],
        ['identifiers', 'notEmpty', 'must name at least one identifier'],
        ['kvkNumber', 'notNull', 'must not be null'],
        ['registerCourt', 'notBlank', 'must not be blank'],
        [
          'registerIdentifier',
          'incomplete',
          'register court, type and number must be given together, none of them blank',
        ],
        ['registerNumber', 'notNull', 'must not be null'],
        ['registerNumber', 'pattern', 'must be digits'],
        ['registerType', 'notNull', 'must not be null'],
      ] as const
      const wrapper = await rejectWith(
        rows.map(([column, rule, message], i) => ({
          row: i + 2,
          column,
          message,
          key: `onboarding.validation.${column}.${rule}`,
        })),
      )

      await switchLocale('en-GB')
      const english = errorsText(wrapper)
      for (const [column, , message] of rows) expect(english).toContain(`${column}: ${message}`)

      for (const locale of ['nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const text = errorsText(wrapper)
        for (const [column, , message] of rows) {
          expect(text, `${locale} ${column}`).toContain(`${column}: `)
          expect(text, `${locale} ${column}`).not.toContain(`${column}: ${message}`)
        }
      }
    })

    it('fills the parameters into the catalog sentence in nl-NL and de-DE, without the backend English', async () => {
      const cases: { error: Omit<ImportRowError, 'row'>; value: string; english: string }[] = [
        {
          error: {
            column: 'legalName',
            message: 'must be at most 127 characters',
            key: 'onboarding.validation.legalName.size',
            params: { min: '0', max: '127' },
          },
          value: '127',
          english: 'must be at most 127 characters',
        },
        {
          error: {
            column: 'website',
            message: 'must be at most 2048 characters',
            key: 'onboarding.validation.website.size',
            params: { min: '0', max: '2048' },
          },
          value: '2048',
          english: 'must be at most 2048 characters',
        },
        {
          error: {
            column: 'KVK',
            message: 'A participant with business register identifier 12345678 already exists',
            key: 'onboarding.request.activeParticipantExists',
            params: { identifier: '12345678' },
          },
          value: '12345678',
          english: 'A participant with',
        },
        {
          error: {
            column: 'identifiers',
            message: 'The Belgian enterprise number 0123456789 is not valid',
            key: 'onboarding.validation.enterpriseNumber.checksum',
            params: { enterpriseNumber: '0123456789' },
          },
          value: '0123456789',
          english: 'The Belgian enterprise number',
        },
        {
          error: {
            column: 'KVK',
            message: 'The KvK number 1234-567 must be 8 digits',
            key: 'onboarding.validation.kvkNumber.patternValue',
            params: { kvkNumber: '1234-567' },
          },
          value: '1234-567',
          english: 'The KvK number',
        },
        {
          error: {
            column: 'Registernummer',
            message: 'The register number HRB 12345 must be digits',
            key: 'onboarding.validation.registerNumber.patternValue',
            params: { registerNumber: 'HRB 12345' },
          },
          value: 'HRB 12345',
          english: 'The register number',
        },
      ]
      const wrapper = await rejectWith(cases.map(({ error }, i) => ({ row: i + 2, ...error })))

      for (const locale of ['nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const text = errorsText(wrapper)
        for (const { value, english } of cases) {
          expect(text, `${locale} ${value}`).toContain(value)
          expect(text, `${locale} ${value}`).not.toContain(english)
        }
      }
    })

    it('names a participant by the identifier cell as entered, under its register-form label', async () => {
      const activeParticipant = (row: number, column: string, identifier: string): ImportRowError => ({
        row,
        column,
        message: `A participant with business register identifier ${identifier} already exists`,
        key: 'onboarding.request.activeParticipantExists',
        params: { identifier },
      })
      const wrapper = await rejectWith([
        activeParticipant(2, 'KVK', '49158372'),
        activeParticipant(3, 'KBO', '0200.065.765'),
        activeParticipant(4, 'Registernummer', 'München HRB 98765'),
      ])
      const expected = {
        'en-GB': [
          'KVK: A participant with KvK number 49158372 already exists.',
          'KBO: A participant with Enterprise number (Ondernemingsnummer) 0200.065.765 already exists.',
          'Registernummer: A participant with register entry München HRB 98765 already exists.',
        ],
        'nl-NL': [
          'KVK: Er bestaat al een deelnemer met KvK-nummer 49158372.',
          'KBO: Er bestaat al een deelnemer met Ondernemingsnummer 0200.065.765.',
          'Registernummer: Er bestaat al een deelnemer met registerinschrijving München HRB 98765.',
        ],
        'de-DE': [
          'KVK: Ein Teilnehmer mit KvK-Nummer 49158372 existiert bereits.',
          'KBO: Ein Teilnehmer mit Unternehmensnummer (Ondernemingsnummer) 0200.065.765 existiert bereits.',
          'Registernummer: Ein Teilnehmer mit Registereintrag München HRB 98765 existiert bereits.',
        ],
      }

      for (const [locale, rows] of Object.entries(expected) as [keyof typeof expected, string[]][]) {
        await switchLocale(locale)
        const items = wrapper.findAll('[data-testid="import-error-item"]').map((item) => item.text())
        rows.forEach((row, i) => expect(items[i], locale).toContain(row))
        expect(errorsText(wrapper), locale).not.toContain('urn:')
      }
    })

    it('words each unmappable-row reason from the catalog, without the backend English, in every language', async () => {
      const english = [
        'Row has no KvK, KBO or register number identifier',
        'German register row has a blank or unknown Registergericht',
        'Row identifier is not a usable register number',
        'German register row has a blank or unknown Registerart',
      ]
      const wrapper = await rejectWith([
        { row: 2, column: 'KVK/KBO/Registernummer', message: english[0], key: 'import.row.noIdentifier' },
        { row: 3, column: 'Registergericht', message: english[1], key: 'import.row.unknownRegistergericht' },
        { row: 4, column: 'KVK', message: english[2], key: 'import.row.identifierRefused' },
        {
          row: 5,
          column: 'Registerart',
          message: english[3],
          key: 'import.row.unknownRegisterart',
          params: { allowedValues: 'HRA, HRB, GnR, PR, VR, GsR' },
        },
      ])
      const expected = {
        'en-GB': [
          'KVK/KBO/Registernummer: The row has no KvK, KBO or register number.',
          "Registergericht: The German register row has no Registergericht, or one we don't recognise.",
          "KVK: The register number in this cell can't be used: it holds no number, or a register number holds a space or a colon.",
          'Registerart: The German row has no Registerart, or one that is not a register type. Use one of: HRA, HRB, GnR, PR, VR, GsR.',
        ],
        'nl-NL': [
          'KVK/KBO/Registernummer: De rij heeft geen KvK-, KBO- of registernummer.',
          'Registergericht: De Duitse registerrij heeft geen Registergericht, of een Registergericht dat we niet herkennen.',
          'KVK: Het registernummer in deze cel is niet bruikbaar: er staat geen nummer in, of een registernummer bevat een spatie of een dubbele punt.',
          'Registerart: De Duitse rij heeft geen Registerart, of een Registerart die geen registersoort is. Kies een van: HRA, HRB, GnR, PR, VR, GsR.',
        ],
        'de-DE': [
          'KVK/KBO/Registernummer: Die Zeile enthält keine KvK-, KBO- oder Registernummer.',
          'Registergericht: Die deutsche Registerzeile hat kein Registergericht oder eines, das wir nicht kennen.',
          'KVK: Die Registernummer in dieser Zelle ist nicht verwendbar: Sie enthält keine Nummer, oder eine Registernummer enthält ein Leerzeichen oder einen Doppelpunkt.',
          'Registerart: Die deutsche Zeile hat keine Registerart oder eine, die keine Registerart ist. Verwenden Sie eine von: HRA, HRB, GnR, PR, VR, GsR.',
        ],
      }

      for (const [locale, rows] of Object.entries(expected) as [keyof typeof expected, string[]][]) {
        await switchLocale(locale)
        const items = wrapper.findAll('[data-testid="import-error-item"]').map((item) => item.text())
        rows.forEach((row, i) => expect(items[i], locale).toContain(row))
        for (const message of english) expect(errorsText(wrapper), locale).not.toContain(message)
      }
    })

    // A key the backend adds before the portal words it must not put the backend's English on a Dutch or German screen.
    it('says the row was rejected, in the portal language, where the catalog has no sentence for the key', async () => {
      const wrapper = await rejectWith([
        { row: 3, column: 'identifier', message: 'unmapped backend text', key: 'test.unknown.key' },
        { row: 5, message: 'A row with no key at all.' },
      ])
      const expected = {
        'en-GB': 'This row was rejected.',
        'nl-NL': 'Deze rij is afgewezen.',
        'de-DE': 'Diese Zeile wurde abgelehnt.',
      }

      for (const [locale, sentence] of Object.entries(expected) as [keyof typeof expected, string][]) {
        await switchLocale(locale)
        const items = wrapper.findAll('[data-testid="import-error-item"]').map((item) => item.text())
        expect(items, locale).toHaveLength(2)
        for (const item of items) expect(item, locale).toContain(sentence)
        expect(errorsText(wrapper), locale).not.toMatch(/unmapped backend text|A row with no key at all/)
      }
    })

    it('renders the errors heading in singular or plural based on row count across locales', async () => {
      // 1 row with 2 distinct errors -> 1 row (singular)
      const singleRowWrapper = await rejectWith([
        { row: 2, column: 'applicantEmail', message: 'invalid email' },
        { row: 2, column: 'countryCode', message: 'invalid country' },
      ])

      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const title = singleRowWrapper.get('[data-testid="import-errors-title"]').text()
        if (locale === 'en-GB') {
          expect(title).toBe('1 row needs attention — nothing was imported')
        } else if (locale === 'nl-NL') {
          expect(title).toBe('1 rij vraagt aandacht — er is niets geïmporteerd')
        } else if (locale === 'de-DE') {
          expect(title).toBe('1 Zeile erfordert Aufmerksamkeit — es wurde nichts importiert')
        }
      }

      singleRowWrapper.unmount()
      importSpy?.mockRestore()

      // 2 rows with errors -> 2 rows (plural)
      const multiRowWrapper = await rejectWith([
        { row: 2, column: 'legalName', message: 'must not be blank' },
        { row: 3, column: 'countryCode', message: 'invalid country' },
      ])

      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const title = multiRowWrapper.get('[data-testid="import-errors-title"]').text()
        if (locale === 'en-GB') {
          expect(title).toBe('2 rows need attention — nothing was imported')
        } else if (locale === 'nl-NL') {
          expect(title).toBe('2 rijen vragen aandacht — er is niets geïmporteerd')
        } else if (locale === 'de-DE') {
          expect(title).toBe('2 Zeilen erfordern Aufmerksamkeit — es wurde nichts importiert')
        }
      }
    })
  })

  // The rows are checked synchronously; the 202 hands the import to a Background Task (TDR-CORE-0085), which the
  // panel follows through the task list until it ends.
  describe('the import the upload started', () => {
    const TASK_ID = 'task-1'
    /** The client clock in this block; tasks start ten minutes before it. */
    const NOW = new Date('2026-10-26T10:10:00Z')
    const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
    const JUST_NOW = ago(60_000)
    let listSpy: MockInstance<typeof onboardingDataSource.listBackgroundTasks> | undefined

    function task(state: BackgroundTask['state'], overrides: Partial<BackgroundTask> = {}): BackgroundTask {
      return {
        id: TASK_ID,
        kind: 'BULK_IMPORT',
        label: 'rows.xlsx',
        total: 3,
        startedAt: '2026-10-26T10:00:00Z',
        finishedAt: state === 'RUNNING' || state === 'FAILED_UNKNOWN' ? null : '2026-10-26T10:05:00Z',
        state,
        outcome: null,
        ...overrides,
      }
    }

    /** Uploads a file the stubbed server accepts, whose task the list then reports as each list says in turn. */
    async function submitAndRead(fileName: string, ...lists: BackgroundTask[][]) {
      importSpy = vi
        .spyOn(onboardingDataSource, 'importOnboardingRequests')
        .mockResolvedValue({ taskId: TASK_ID, total: 3 })
      const remaining = [[], ...lists]
      listSpy = vi
        .spyOn(onboardingDataSource, 'listBackgroundTasks')
        .mockImplementation(() => Promise.resolve(remaining.length > 1 ? remaining.shift()! : remaining[0]!))
      const wrapper = await mountBulk()
      await useImportTask().load()
      await wrapper.get('[data-testid="bulk-country"]').setValue('NL')
      const input = wrapper.get('[data-testid="file-input"]')
      Object.defineProperty(input.element, 'files', {
        value: [new File(['stub'], fileName)],
        configurable: true,
      })
      await input.trigger('change')
      await wrapper.get('[data-testid="bulk-submit"]').trigger('click')
      await flushPromises()
      return wrapper
    }

    async function nextRead() {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      await flushPromises()
    }

    const succeeded = (warnings: RowWarning[] = []) =>
      task('SUCCEEDED', { outcome: { key: 'bulkImport.succeeded', created: ['r1', 'r2', 'r3'], warnings } })

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      vi.setSystemTime(NOW)
      localStorage.clear()
      useImportTask().reset()
    })
    afterEach(() => {
      useImportTask().reset()
      listSpy?.mockRestore()
      listSpy = undefined
      vi.useRealTimers()
    })

    async function bannerTextsAcrossLocales(wrapper: VueWrapper) {
      const texts: Record<string, string> = {}
      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        texts[locale] = wrapper.get('[data-testid="import-task-banner"] span').text()
      }
      return texts
    }

    it('reads the task list as soon as the upload is accepted', async () => {
      await submitAndRead('rows.xlsx', [task('RUNNING')])

      expect(listSpy).toHaveBeenCalledTimes(2)
    })

    it('says the import runs in the background, then that it is complete', async () => {
      const wrapper = await submitAndRead('rows.xlsx', [task('RUNNING')], [succeeded()])

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('RUNNING')
      const running = await bannerTextsAcrossLocales(wrapper)
      expect(running['en-GB']).toContain('3 requests are now being imported in the background')
      expect(running['nl-NL']).toContain('3 aanvragen worden nu op de achtergrond geïmporteerd')
      expect(running['de-DE']).toContain('3 Anträge werden jetzt im Hintergrund importiert')

      await nextRead()

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
      const done = await bannerTextsAcrossLocales(wrapper)
      expect(done['en-GB']).toBe('3 requests imported')
      expect(done['nl-NL']).toBe('3 aanvragen geïmporteerd')
      expect(done['de-DE']).toBe('3 Anträge importiert')
      expect(wrapper.get('[data-testid="import-success"]').text()).toBe('3 Anträge importiert')
    })

    it('keeps saying the import is complete after the pill has left', async () => {
      const wrapper = await submitAndRead('rows.xlsx', [task('RUNNING')], [succeeded()])
      await nextRead()

      await vi.advanceTimersByTimeAsync(SUCCEEDED_DISMISS_MS)
      await flushPromises()

      expect(useImportTask().current.value).toBeNull()
      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
      const link = wrapper.get('[data-testid="import-view-requests"]')
      expect(link.text()).toBe('View requests →')
      expect(link.attributes('href')).toBe(`/admin/requests?import=${TASK_ID}`)
    })

    it('offers the request list only once the import has succeeded', async () => {
      const wrapper = await submitAndRead('rows.xlsx', [task('RUNNING')])

      expect(wrapper.find('[data-testid="import-view-requests"]').exists()).toBe(false)
    })

    it('lists the duplicate warnings of a succeeded import', async () => {
      const wrapper = await submitAndRead(
        'rows.xlsx',
        [task('RUNNING')],
        [succeeded([{ row: 2, key: 'onboarding.request.duplicateInProgress', column: 'KVK', params: { identifier: '11111112' } }, { row: 3, key: 'onboarding.request.duplicateInProgress', column: 'KVK', params: { identifier: '11111113' } }])],
      )
      expect(wrapper.find('[data-testid="import-warnings"]').exists()).toBe(false)

      await nextRead()

      expect(wrapper.get('[data-testid="import-warnings"]').text()).toContain('2 rows imported with a warning')
      expect(wrapper.get('[data-testid="import-warnings"]').text()).toContain(
        'An onboarding request with KvK number 11111112 is already in progress.',
      )
    })

    it('names the KvK number alone in the duplicate warning in nl-NL and de-DE', async () => {
      const wrapper = await submitAndRead(
        'rows.xlsx',
        [task('RUNNING')],
        [succeeded([{ row: 3, key: 'onboarding.request.duplicateInProgress', column: 'KVK', params: { identifier: '11111112', legalName: 'Echo B.V.' } }])],
      )
      await nextRead()

      for (const locale of ['nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const text = wrapper.get('[data-testid="import-warnings"]').text()
        expect(text, locale).toContain('KvK')
        expect(text, locale).toContain('11111112')
        expect(text, locale).not.toContain('Echo B.V.')
      }
    })

    it('lists the rows the commit rejected inline, as the check rejects them', async () => {
      const wrapper = await submitAndRead(
        'rows.xlsx',
        [task('RUNNING')],
        [
          task('FAILED', {
            outcome: {
              key: 'bulkImport.rowsRejected',
              errors: [{ field: 'row[4].identifiers', key: 'unknown.key', column: 'KVK', params: {} }],
            },
          }),
        ],
      )

      await nextRead()

      expect(wrapper.get('[data-testid="import-task-banner"] span').text()).toBe('Import failed — nothing was imported.')
      expect(wrapper.get('[data-testid="import-errors-title"]').text()).toContain('1 row')
      const item = wrapper.get('[data-testid="import-error-item"]')
      expect(item.text()).toContain('Row 4')
      expect(item.get('[data-testid="import-error-column"]').text()).toBe('KVK:')
    })

    it('says nothing was imported, and what to do, when the import failed', async () => {
      const wrapper = await submitAndRead(
        'rows.xlsx',
        [task('RUNNING')],
        [task('FAILED', { outcome: { key: 'bulkImport.identityServiceUnavailable' } })],
      )

      await nextRead()

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('FAILED')
      expect(wrapper.get('[data-testid="import-task-banner"] span').text()).toBe(
        'Import failed — nothing was imported. The account service did not respond; upload the file again later.',
      )
    })

    // A file's name has no say in how its import ends: the panel shows what the task list reports.
    it('shows for a file named fail.xlsx only what the task list says', async () => {
      const wrapper = await submitAndRead('fail.xlsx', [task('RUNNING')], [succeeded()])

      await nextRead()
      await vi.advanceTimersByTimeAsync(60_000)

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
      expect(wrapper.get('[data-testid="import-task-banner"] span').text()).toBe('3 requests imported')
    })

    it('picks up an import already under way when the admin comes back to the screen', async () => {
      listSpy = vi
        .spyOn(onboardingDataSource, 'listBackgroundTasks')
        .mockResolvedValueOnce([task('RUNNING')])
        .mockResolvedValue([succeeded()])
      await useImportTask().load()
      const wrapper = await mountBulk()

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('RUNNING')

      await nextRead()

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
    })

    // The admin uploaded, went elsewhere, and came back after the import ended with rejected rows.
    it('lists the rejected rows of an import that failed while the admin was on another screen', async () => {
      listSpy = vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([
        task('FAILED', {
          finishedAt: JUST_NOW,
          outcome: {
            key: 'bulkImport.rowsRejected',
            errors: [{ field: 'row[4].identifiers', key: 'unknown.key', column: 'KVK', params: {} }],
          },
        }),
      ])
      await useImportTask().load()

      const wrapper = await mountBulk()

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('FAILED')
      expect(wrapper.get('[data-testid="import-task-banner"] span').text()).toBe('Import failed — nothing was imported.')
      const item = wrapper.get('[data-testid="import-error-item"]')
      expect(item.text()).toContain('Row 4')
      expect(item.get('[data-testid="import-error-column"]').text()).toBe('KVK:')
    })

    // A reload or a deep link mounts the screen before the shell's first read of the task list has answered.
    it('lists the rejected rows of a failed import when the first read answers after the screen opened', async () => {
      listSpy = vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([
        task('FAILED', {
          finishedAt: JUST_NOW,
          outcome: {
            key: 'bulkImport.rowsRejected',
            errors: [{ field: 'row[4].identifiers', key: 'unknown.key', column: 'KVK', params: {} }],
          },
        }),
      ])
      const wrapper = await mountBulk()

      await useImportTask().load()
      await flushPromises()

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('FAILED')
      expect(wrapper.get('[data-testid="import-error-item"]').text()).toContain('Row 4')
    })

    // The banner and the pill draw one glyph per state; an unknown outcome is an exclamation mark, never the failure cross.
    it('draws an unknown outcome with the same glyph as the pill', async () => {
      const wrapper = await submitAndRead('rows.xlsx', [task('RUNNING')], [
        task('FAILED_UNKNOWN', { outcome: { key: 'backgroundTask.outcomeUnknown' } }),
      ])
      await nextRead()

      const icon = wrapper.get('[data-testid="import-task-banner"] svg')
      expect(icon.attributes('data-state')).toBe('FAILED_UNKNOWN')
      expect(icon.findAll('path').map((path) => path.attributes('d'))).toEqual(['M12 8v4M12 16h.01'])
    })

    it('offers the request list when the outcome is unknown, so the admin can check it', async () => {
      const wrapper = await submitAndRead('rows.xlsx', [task('RUNNING')], [
        task('FAILED_UNKNOWN', { outcome: { key: 'backgroundTask.outcomeUnknown' } }),
      ])
      await nextRead()

      const link = wrapper.get('[data-testid="import-view-requests"]')
      expect(link.text()).toBe('View requests →')
      expect(link.attributes('href')).toBe('/admin/requests')
    })

    // The pill floats over the bottom of the screen; the banner beneath Submit must not stay hidden behind it.
    describe('scrolling the banner above the pill', () => {
      let scrolled: number
      const original = Element.prototype.scrollTo

      beforeEach(() => {
        scrolled = 0
        Element.prototype.scrollTo = function () {
          scrolled++
        } as Element['scrollTo']
      })

      afterEach(() => {
        Element.prototype.scrollTo = original
      })

      it('scrolls to the end when the upload is sent, and again when its import ends', async () => {
        const wrapper = await submitAndRead('rows.xlsx', [task('RUNNING')], [succeeded()])
        await flushPromises()
        expect(scrolled).toBe(1)

        await nextRead()
        await flushPromises()
        expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
        expect(scrolled).toBe(2)
      })

      it('does not scroll to an import taken over from the pill on opening the screen', async () => {
        listSpy = vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([task('RUNNING')])
        await useImportTask().load()
        await mountBulk()
        await flushPromises()

        expect(scrolled).toBe(0)
      })
    })

    describe('which import the panel picks up from the pill', () => {
      async function openedOn(shown: BackgroundTask) {
        listSpy = vi.spyOn(onboardingDataSource, 'listBackgroundTasks').mockResolvedValue([shown])
        await useImportTask().load()
        return mountBulk()
      }

      it('picks up a running import', async () => {
        const wrapper = await openedOn(task('RUNNING'))

        expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('RUNNING')
      })

      it('picks up an import that ended a minute ago', async () => {
        const wrapper = await openedOn(task('FAILED', { finishedAt: JUST_NOW, outcome: { key: 'backgroundTask.failed' } }))

        expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('FAILED')
      })

      it('leaves an import that ended ten minutes ago with the pill', async () => {
        const wrapper = await openedOn(
          task('FAILED', { finishedAt: ago(10 * 60_000), outcome: { key: 'backgroundTask.failed' } }),
        )

        expect(wrapper.find('[data-testid="import-task-banner"]').exists()).toBe(false)
      })

      it('leaves an import whose outcome is unknown with the pill', async () => {
        const wrapper = await openedOn(task('FAILED_UNKNOWN', { outcome: { key: 'backgroundTask.outcomeUnknown' } }))

        expect(wrapper.find('[data-testid="import-task-banner"]').exists()).toBe(false)
      })

      it('follows an import it started to its end, however long ago that end was', async () => {
        const wrapper = await submitAndRead('rows.xlsx', [task('RUNNING')], [
          task('FAILED', { finishedAt: ago(2 * ADOPT_ENDED_WITHIN_MS), outcome: { key: 'backgroundTask.failed' } }),
        ])
        await nextRead()

        expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('FAILED')
      })
    })

    it('lists the duplicate warnings of an import that succeeded while the admin was on another screen', async () => {
      listSpy = vi
        .spyOn(onboardingDataSource, 'listBackgroundTasks')
        .mockResolvedValueOnce([task('RUNNING')])
        .mockResolvedValue([{ ...succeeded([{ row: 2, key: 'onboarding.request.duplicateInProgress', column: 'KVK', params: { identifier: '11111112' } }]), finishedAt: JUST_NOW }])
      await useImportTask().load()
      await nextRead()

      const wrapper = await mountBulk()

      expect(wrapper.get('[data-testid="import-task-banner"]').attributes('data-status')).toBe('SUCCEEDED')
      expect(wrapper.get('[data-testid="import-warnings"]').text()).toContain(
        'An onboarding request with KvK number 11111112 is already in progress.',
      )
    })
  })

  describe('file-level rejection localization by problem code', () => {
    async function submitWithFileError(error: ImportFileError) {
      importSpy = vi
        .spyOn(onboardingDataSource, 'importOnboardingRequests')
        .mockRejectedValue(error)
      const wrapper = await mountBulk()
      await wrapper.get('[data-testid="bulk-country"]').setValue('NL')
      const input = wrapper.get('[data-testid="file-input"]')
      Object.defineProperty(input.element, 'files', {
        value: [new File(['stub'], 'rows.xlsx')],
        configurable: true,
      })
      await input.trigger('change')
      await wrapper.get('[data-testid="bulk-submit"]').trigger('click')
      await flushPromises()
      return wrapper
    }

    it.each([
      {
        code: 'bulk-import-header-mismatch',
        detail: 'The header row must match the import template exactly, in order: Naam, KvK',
        expected: {
          'en-GB': "The columns don't match the template. Download the template again and don't rename, reorder, add or remove columns.",
          'nl-NL': 'De kolommen komen niet overeen met het sjabloon. Download het sjabloon opnieuw en wijzig de naam, volgorde of kolommen niet.',
          'de-DE': 'Die Spalten stimmen nicht mit der Vorlage überein. Laden Sie die Vorlage erneut herunter und benennen, sortieren, ergänzen oder entfernen Sie keine Spalten.',
        },
      },
      {
        code: 'bulk-import-invalid-workbook',
        detail: 'The uploaded file is not a readable .xlsx workbook',
        expected: {
          'en-GB': "This file isn't a valid .xlsx workbook.",
          'nl-NL': 'Dit bestand is geen geldige .xlsx-werkmap.',
          'de-DE': 'Diese Datei ist keine gültige .xlsx-Arbeitsmappe.',
        },
      },
      {
        code: 'bulk-import-missing-header',
        detail: 'The spreadsheet has no header row',
        expected: {
          'en-GB': 'The sheet has no header row.',
          'nl-NL': 'Het werkblad heeft geen koprij.',
          'de-DE': 'Das Tabellenblatt hat keine Kopfzeile.',
        },
      },
      {
        code: 'bulk-import-row-too-wide',
        detail: "Row 4 carries a value in column 16, past the import template's last column (Bron-klantcode, column 15)",
        params: { row: 4, column: 16 },
        expected: {
          'en-GB': 'Row 4 has data beyond the last template column.',
          'nl-NL': 'Rij 4 bevat gegevens voorbij de laatste sjabloonkolom.',
          'de-DE': 'Zeile 4 enthält Daten jenseits der letzten Vorlagenspalte.',
        },
      },
      {
        code: 'bulk-import-multiple-sheets',
        detail: 'The workbook must contain exactly one sheet, but carries 2',
        expected: {
          'en-GB': 'The workbook must contain exactly one sheet.',
          'nl-NL': 'De werkmap mag slechts één werkblad bevatten.',
          'de-DE': 'Die Arbeitsmappe darf nur ein einziges Tabellenblatt enthalten.',
        },
      },
      {
        code: 'bulk-import-too-many-rows',
        detail: 'The upload has 1001 data row(s), exceeding the maximum of 1000',
        expected: {
          'en-GB': 'The sheet contains too many rows.',
          'nl-NL': 'Het werkblad bevat te veel rijen.',
          'de-DE': 'Das Tabellenblatt enthält zu viele Zeilen.',
        },
      },
      {
        code: 'bulk-import-upload-too-large',
        detail: 'The upload exceeds the maximum size of 5242880 bytes',
        params: { maxBytes: 5242880 },
        expected: {
          'en-GB': 'The upload exceeds the maximum allowed file size of 5 MB.',
          'nl-NL': 'Het geüploade bestand overschrijdt de maximaal toegestane bestandsgrootte van 5 MB.',
          'de-DE': 'Der Upload überschreitet die maximal zulässige Dateigröße von 5 MB.',
        },
      },
      {
        code: 'bulk-import-upload-too-large',
        detail: 'The upload exceeds the maximum size',
        expected: {
          'en-GB': 'The upload exceeds the maximum allowed file size.',
          'nl-NL': 'Het geüploade bestand overschrijdt de maximaal toegestane bestandsgrootte.',
          'de-DE': 'Der Upload überschreitet die maximal zulässige Dateigröße.',
        },
      },
    ])('translates $code across EN, NL and DE and shows no English reason', async ({ code, detail, params, expected }) => {
      const wrapper = await submitWithFileError(new ImportFileError('Validation failed', detail, code, params))

      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        expect(wrapper.get('[data-testid="import-file-error"]').text()).toBe(expected[locale])
        expect(wrapper.find('[data-testid="import-file-error-reason"]').exists()).toBe(false)
      }

      wrapper.unmount()
      importSpy?.mockRestore()
    })

    it('shows "file too large", not "could not be read", for a code-less 413 the ingress refused (no server detail)', async () => {
      // The shape the API data source gives an HTML 413: an HTTP fallback message, no detail, the too-large code.
      // apiDataSource.spec.ts (participant portal) pins that same shape, so the two stay in step.
      const wrapper = await submitWithFileError(
        new ImportFileError('The request failed with HTTP 413', undefined, 'bulk-import-upload-too-large'),
      )
      const expected = {
        'en-GB': 'The upload exceeds the maximum allowed file size.',
        'nl-NL': 'Het geüploade bestand overschrijdt de maximaal toegestane bestandsgrootte.',
        'de-DE': 'Der Upload überschreitet die maximal zulässige Dateigröße.',
      }

      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        const shown = wrapper.get('[data-testid="import-file-error"]').text()
        expect(shown, locale).toBe(expected[locale])
        expect(shown, locale).not.toBe(i18n.global.t('bulk.fileError'))
        expect(shown, locale).not.toMatch(/\d\s?MB|[{}]|maxSize|undefined/)
      }
    })

    it('interpolates {row} from structured error parameters even if error detail phrasing changes', async () => {
      const wrapper = await submitWithFileError(
        new ImportFileError(
          'Validation failed',
          'A custom non-standard error message with no row prefix',
          'bulk-import-row-too-wide',
          { row: 7, column: 18 },
        ),
      )

      expect(wrapper.get('[data-testid="import-file-error"]').text()).toBe(
        'Row 7 has data beyond the last template column.',
      )
      expect(wrapper.find('[data-testid="import-file-error-reason"]').exists()).toBe(false)

      await switchLocale('nl-NL')
      expect(wrapper.get('[data-testid="import-file-error"]').text()).toBe(
        'Rij 7 bevat gegevens voorbij de laatste sjabloonkolom.',
      )

      await switchLocale('de-DE')
      expect(wrapper.get('[data-testid="import-file-error"]').text()).toBe(
        'Zeile 7 enthält Daten jenseits der letzten Vorlagenspalte.',
      )

      wrapper.unmount()
      importSpy?.mockRestore()
    })

    it('falls back to generic fileError message when problem code is missing or unknown', async () => {
      const wrapper = await submitWithFileError(new ImportFileError('Bad Request', 'Unknown error', 'unknown-code'))

      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        expect(wrapper.get('[data-testid="import-file-error"]').text()).toBe(i18n.global.t('bulk.fileError'))
        expect(wrapper.get('[data-testid="import-file-error-reason"]').text()).toBe('Unknown error')
      }

      wrapper.unmount()
      importSpy?.mockRestore()
    })
  })
  describe('an import the backend did not confirm in time', () => {
    it('says the outcome is unknown, in every language, and shows no success banner', async () => {
      importSpy = vi
        .spyOn(onboardingDataSource, 'importOnboardingRequests')
        .mockRejectedValue(new UpstreamTimeoutError('The backend did not answer in time'))
      const wrapper = await mountBulk()
      await wrapper.get('[data-testid="bulk-country"]').setValue('NL')
      const input = wrapper.get('[data-testid="file-input"]')
      Object.defineProperty(input.element, 'files', {
        value: [new File(['stub'], 'rows.xlsx')],
        configurable: true,
      })
      await input.trigger('change')
      await wrapper.get('[data-testid="bulk-submit"]').trigger('click')
      await flushPromises()
      const expected = {
        'en-GB':
          'The server did not confirm the import in time. It may still have been processed: check the requests list before you upload the file again.',
        'nl-NL':
          'De server heeft de import niet op tijd bevestigd. Mogelijk is die toch verwerkt: controleer de lijst met aanvragen voordat u het bestand opnieuw uploadt.',
        'de-DE':
          'Der Server hat den Import nicht rechtzeitig bestätigt. Möglicherweise wurde er dennoch verarbeitet: Prüfen Sie die Antragsliste, bevor Sie die Datei erneut hochladen.',
      }

      for (const locale of ['en-GB', 'nl-NL', 'de-DE'] as const) {
        await switchLocale(locale)
        expect(wrapper.get('[data-testid="import-outcome-unknown-message"]').text(), locale).toBe(expected[locale])
        expect(wrapper.find('[data-testid="import-success"]').exists(), locale).toBe(false)
        expect(wrapper.find('[data-testid="upload-error"]').exists(), locale).toBe(false)
        expect(wrapper.text(), locale).not.toContain('asr-service')
      }
      // It asks the admin to check the request list, so it links there.
      expect(wrapper.get('[data-testid="import-outcome-unknown-view-requests"]').attributes('href')).toBe('/admin/requests')
    })
  })
})
