import { evidence } from './wire'
import type { Evidence } from '../types'
import type { MockQueueRow } from './fixtures'
import { mockPdf } from './mockPdf'

/**
 * The states of the three-step review on Request details, as the mock toolbar offers them. Each one reshapes a
 * seeded NeedsReview request so the review shows that moment: what the register returned, how the contact person
 * proved control, and what an administrator already decided.
 */
/**
 * `blocked`: another participant already holds the identifier, so approval is blocked outright.
 * `register-down`: like `partial`, but fetching the register again fails, as when the register is unreachable.
 * `loading`: like `new`, but the evaluation never arrives, so the screen shows its loading placeholder.
 * `applicant-tagged`: a request as the wizard sends it: every document tagged by the applicant, and a copy of the
 *   signatory's ID in its own slot. The requests {@link applicantTaggedEvidence} builds carry it from the start.
 */
export type ReviewScenario =
  | 'new'
  | 'manual-id'
  | 'documents-to-tag'
  | 'many-documents'
  | 'partial'
  | 'eherkenning'
  | 'step1-fails'
  | 'all-good'
  | 'no-auto-check'
  | 'german-ready'
  | 'belgian'
  | 'register-failed'
  | 'extract-expired'
  | 'blocked'
  | 'previously-terminated'
  | 'register-down'
  | 'loading'
  | 'applicant-tagged'

export function isManualIdScenario(scenario: ReviewScenario | undefined): boolean {
  return scenario === 'manual-id' || scenario === 'applicant-tagged'
}

/** The review sorts documents by kind first: what each upload is decides which step it counts for. */
export function isDocumentTaggingScenario(scenario: ReviewScenario | undefined): boolean {
  return scenario === 'documents-to-tag' || scenario === 'many-documents' || scenario === 'applicant-tagged'
}

/**
 * The KvK never answered, so there is no extract: the documents the applicant uploaded have to stand in for it. The
 * sorting state is one of these too, a manual review without eHerkenning.
 */
export function isRegisterFailedScenario(scenario: ReviewScenario | undefined): boolean {
  return scenario === 'register-failed' || scenario === 'documents-to-tag' || scenario === 'many-documents'
}

/** The Dutch request every NL scenario reshapes, and the German one the no-auto-check scenario reshapes. */
export const REVIEW_NL_REQUEST_ID = '11111111-1111-1111-1111-111111111111'
export const REVIEW_DE_REQUEST_ID = '22222222-2222-2222-2222-222222222222'

const DAY_MS = 86_400_000
const MINUTE_MS = 60_000

export const KVK_SCHEME = 'urn:iso6523:0106'
export const KBO_SCHEME = 'urn:iso6523:0208'
export const EUID_SCHEME = 'urn:bdi:legal-id:euid'

/** The scheme a country's evaluator asks for (`identifier.alias-scheme`). */
export function countryScheme(country: string | undefined): string {
  return country === 'DE' ? EUID_SCHEME : country === 'BE' ? KBO_SCHEME : KVK_SCHEME
}

/** Readable sample pages for the review documents, keyed by document id; filled as each request's evidence is built. */
const documents = new Map<string, () => Blob>()

/** The sample page of a review document, or undefined for a document the mock has no page for. */
export function reviewDocument(documentId: string): Blob | undefined {
  return documents.get(documentId)?.()
}

/** The ids of one request's review evidence and documents: Acme's are fixed, every other request derives its own. */
interface ReviewIds {
  readonly extract: string
  readonly mandate: string
  readonly eHerkenning: string
  readonly signature: string
  readonly signedTerms: string
  readonly mandateDocument: string
  readonly signatureDocument: string
  readonly extractDocument: string
  readonly person: string
}

function idsFor(row: MockQueueRow): ReviewIds {
  if (row.id === REVIEW_NL_REQUEST_ID) {
    return {
      extract: 'eeee1111-0000-0000-0000-000000000001',
      mandate: 'eeee1111-0000-0000-0000-000000000002',
      eHerkenning: 'eeee1111-0000-0000-0000-000000000003',
      signature: 'eeee1111-0000-0000-0000-000000000004',
      signedTerms: 'cccc1111-0000-0000-0000-000000000001',
      mandateDocument: '66666666-0000-4000-8000-000000001101',
      signatureDocument: '66666666-0000-4000-8000-000000001102',
      extractDocument: '66666666-0000-4000-8000-000000001104',
      person: 'c1a0b2c3-0000-4000-8000-0000000000b1',
    }
  }
  const tail = (row.id ?? '').replace(/-/g, '').slice(-12).padStart(12, '0')
  const german = row.id === REVIEW_DE_REQUEST_ID
  return {
    extract: german ? 'eeee2222-0000-0000-0000-000000000005' : `eeee0001-0000-4000-8000-${tail}`,
    mandate: `eeee0002-0000-4000-8000-${tail}`,
    eHerkenning: `eeee0003-0000-4000-8000-${tail}`,
    signature: `eeee0004-0000-4000-8000-${tail}`,
    signedTerms: `cccc0001-0000-4000-8000-${tail}`,
    mandateDocument: `66660001-0000-4000-8000-${tail}`,
    signatureDocument: `66660002-0000-4000-8000-${tail}`,
    extractDocument: german ? '66666666-0000-4000-8000-000000001103' : `66660003-0000-4000-8000-${tail}`,
    person: german ? 'c1a0b2c3-0000-4000-8000-0000000000a1' : `c1a0b2c3-0000-4000-8000-${tail}`,
  }
}

/** When the applicant handed the request in: the moment its evidence was recorded, before any decision on it. */
function submittedAt(row: MockQueueRow, now: number): number {
  if (row.id === REVIEW_NL_REQUEST_ID) return now - 5 * DAY_MS
  const at = Date.parse(row.submittedAt ?? row.createdAt ?? '')
  return Number.isNaN(at) ? now - 5 * DAY_MS : at
}

const iso = (at: number) => new Date(at).toISOString()

function person(row: MockQueueRow) {
  return { id: idsFor(row).person, name: row.applicantName ?? '—', resolution: 'Known' as const }
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

function legalFormOf(name: string): string {
  if (/\bGmbH$/.test(name)) return 'Gesellschaft mit beschränkter Haftung'
  if (/\bN\.?V\.?$/.test(name)) return 'Naamloze Vennootschap'
  if (/\bB\.?V\.?$/.test(name)) return 'Besloten Vennootschap'
  if (/\bV\.O\.F\.$/.test(name)) return 'Vennootschap onder firma'
  return 'Eenmanszaak'
}

function enteredAddressOf(row: MockQueueRow): string {
  const street = [row.street, [row.houseNumber, row.addition].filter(Boolean).join('')].filter(Boolean).join(' ')
  return [street, [row.postalCode, row.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}

/** A stable founding date per request, so each company has its own and a re-seed keeps it. */
function registeredSince(row: MockQueueRow): string {
  if (row.id === REVIEW_NL_REQUEST_ID) return '2011-06-14'
  const sum = [...(row.id ?? '')].reduce((total, char) => total + char.charCodeAt(0), 0)
  return `${2004 + (sum % 18)}-${String(1 + (sum % 12)).padStart(2, '0')}-${String(1 + (sum % 27)).padStart(2, '0')}`
}

/**
 * What the register returned for the company (KvK or KBO), as `RegisterExtractDetailsProvider` publishes it.
 * `found`: the company is in the register; `dissolved`: it is, with a past end date; `not-found`: the register has
 * no entry, which the service records as a rejected extract.
 */
export function registerExtract(
  row: MockQueueRow,
  now: number,
  state: 'found' | 'dissolved' | 'not-found' = 'found',
): Evidence {
  const legalName = row.legalName ?? '—'
  const identifier = row.identifiers?.[0]?.identifierUri?.value ?? ''
  return evidence({
    id: idsFor(row).extract,
    type: 'RegisterExtract',
    validationStatus: state === 'not-found' ? 'Rejected' : 'Approved',
    source: 'Automatic',
    createdAt: iso(Math.min(submittedAt(row, now) + MINUTE_MS, now)),
    details:
      state === 'not-found'
        ? { registrationNumber: identifier }
        : {
            registrationNumber: identifier,
            statutoryName: legalName,
            officialName: legalName.replace(/\s+(B\.V\.|BV|NV|N\.V\.|V\.O\.F\.)$/, ''),
            legalForm: legalFormOf(legalName),
            // The KvK's twelve-digit establishment number, made up from the registration number.
            establishmentNumber: `0000${identifier}`.slice(-12),
            // Acme's register writes the street short, so its review shows the address flag; every other company's
            // register agrees with what was entered.
            address: row.id === REVIEW_NL_REQUEST_ID ? 'Waalhaven Z.z. 12, 3089 JH Rotterdam' : enteredAddressOf(row),
            registrationStartDate: registeredSince(row),
            registrationEndDate: state === 'dissolved' ? iso(submittedAt(row, now) - 60 * DAY_MS).slice(0, 10) : null,
          },
  })
}

/** An applicant-uploaded extract for manual review, with the request country’s register and identifiers. */
export function uploadedExtract(row: MockQueueRow, now: number, status: Evidence['validationStatus']): Evidence {
  const ids = idsFor(row)
  const id = row.identifiers?.[0]?.identifierUri?.value ?? ''
  const [, court = '', number = ''] = /^DE([A-Z0-9]+)\.(HR[AB]\d+)$/.exec(id) ?? []
  documents.set(ids.extractDocument, () =>
    mockPdf(`Handelsregister ${number.startsWith('HRB') ? 'B' : 'A'} (${court})`, [
      `Nummer der Firma: ${number.replace(/^(HR[AB])/, '$1 ')}`,
      `Firma: ${row.legalName ?? ''}`,
      `Sitz: ${enteredAddressOf(row)}`,
      `Rechtsform: ${legalFormOf(row.legalName ?? '')}`,
      `Geschaeftsfuehrer: ${row.applicantName ?? ''}`,
      `Tag der Eintragung: ${registeredSince(row).split('-').reverse().join('.')}`,
    ]),
  )
  return evidence({
    id: ids.extract,
    type: 'RegisterExtract',
    validationStatus: status,
    source: 'ByParticipant',
    createdAt: iso(Math.min(submittedAt(row, now) - 30 * MINUTE_MS, now)),
    createdBy: person(row),
    details: { fileName: 'handelsregisterauszug.pdf', documentId: ids.extractDocument },
  })
}

/** A synthetic uploaded record for the manual identity route, never an eHerkenning or NFC/selfie result. */
function manualIdentityRecord(row: MockQueueRow, now: number, approved: boolean): Evidence {
  const tail = (row.id ?? '').replace(/-/g, '').slice(-12).padStart(12, '0')
  const documentId = `66660004-0000-4000-8000-${tail}`
  documents.set(documentId, () => mockPdf('Example manual identity verification record', [
    'Synthetic demonstration document; no real identity document is included.',
    `Signatory: ${row.applicantName ?? ''}`,
    `Organisation: ${row.legalName ?? ''}`,
    'Method: manual review of supporting identification documents.',
    'Identity and signing authority require separate assessments.',
  ]))
  return evidence({
    id: `eeee0005-0000-4000-8000-${tail}`,
    type: 'Document', validationStatus: approved ? 'Approved' : 'Pending', source: 'ByParticipant',
    createdAt: iso(submittedAt(row, now)), createdBy: person(row),
    details: { documentId, fileName: 'identity-verification-record.pdf' },
  })
}

/** The authorisation form the contact person uploaded, naming her company and herself. */
export function mandate(row: MockQueueRow, now: number, status: Evidence['validationStatus']): Evidence {
  const ids = idsFor(row)
  const company = row.legalName ?? ''
  const contact = row.applicantName ?? ''
  const label = row.identifiers?.[0]?.label ?? ''
  const signedOn = new Date(submittedAt(row, now) - DAY_MS).toLocaleDateString('nl-NL', { dateStyle: 'long' })
  documents.set(ids.mandateDocument, () =>
    mockPdf(
      'Volmacht',
      row.id === REVIEW_NL_REQUEST_ID
        ? [
            'Ondergetekende J. Bakker, bestuurder van Acme Logistics B.V.',
            '(KvK 68750110), machtigt hierbij',
            '',
            'Anneke de Vries',
            '',
            'om namens Acme Logistics B.V. de deelnemersovereenkomst',
            'en de algemene voorwaarden van het Associatieregister te tekenen.',
            '',
            'Rotterdam, 3 november 2026',
            'J. Bakker, bestuurder',
          ]
        : [
            `Ondergetekende, bestuurder van ${company}`,
            `(${label}), machtigt hierbij`,
            '',
            contact,
            '',
            `om namens ${company} de deelnemersovereenkomst`,
            'en de algemene voorwaarden van het Associatieregister te tekenen.',
            '',
            `${row.city ?? ''}, ${signedOn}`,
          ],
    ),
  )
  return evidence({
    id: ids.mandate,
    type: 'Mandate',
    validationStatus: status,
    source: 'ByParticipant',
    createdAt: iso(Math.min(submittedAt(row, now) + 10 * MINUTE_MS, now)),
    createdBy: person(row),
    details: { fileName: `volmacht-${slug(company.split(' ')[0] ?? 'bedrijf')}.pdf`, documentId: ids.mandateDocument },
  })
}

/** The eHerkenning step-up the contact person passed for her company. */
export function eHerkenning(row: MockQueueRow, now: number): Evidence {
  return evidence({
    id: idsFor(row).eHerkenning,
    type: 'EHerkenning',
    validationStatus: 'Approved',
    source: 'Automatic',
    createdAt: iso(Math.min(submittedAt(row, now) + 2 * MINUTE_MS, now)),
    details: { assuranceLevel: 'EH3', actingPerson: row.applicantName ?? '', representedCompany: row.legalName ?? '' },
  })
}

/** The contact person's signature on the terms of her country, and the signed-terms decision it backs. */
export function signedTerms(
  row: MockQueueRow,
  now: number,
  signatureStatus: Evidence['validationStatus'],
): NonNullable<MockQueueRow['termsAndConditionsSigned']> {
  const ids = idsFor(row)
  const at = Math.min(submittedAt(row, now) + 15 * MINUTE_MS, now)
  const german = row.intakeCountry === 'DE'
  const acme = row.id === REVIEW_NL_REQUEST_ID
  const version = acme ? '3.0' : '2.0.0'
  documents.set(ids.signatureDocument, () =>
    german
      ? mockPdf(`Allgemeine Geschaeftsbedingungen Assoziationsregister, Version ${version}`, [
          'Artikel 1. Begriffsbestimmungen',
          'Artikel 2. Geltungsbereich',
          'Artikel 3. Pflichten des Teilnehmers',
          '',
          `Elektronisch unterzeichnet von ${row.applicantName ?? ''}`,
          `im Namen von ${row.legalName ?? ''}`,
          `Datum: ${new Date(at).toLocaleDateString('de-DE', { dateStyle: 'long' })}`,
        ])
      : mockPdf(`Algemene voorwaarden Associatieregister, versie ${version}`, [
          'Artikel 1. Definities',
          'Artikel 2. Toepasselijkheid',
          'Artikel 3. Verplichtingen van de deelnemer',
          '',
          `Elektronisch getekend door ${row.applicantName ?? ''}`,
          `namens ${row.legalName ?? ''}`,
          `Datum: ${new Date(at).toLocaleDateString('nl-NL', { dateStyle: 'long' })}`,
        ]),
  )
  return {
    id: ids.signedTerms,
    validationStatus: signatureStatus === 'Approved' ? 'Verified' : signatureStatus === 'Rejected' ? 'Rejected' : 'Pending',
    evidences: [
      evidence({
        id: ids.signature,
        type: 'TermsAndConditionsSignature',
        validationStatus: signatureStatus,
        source: 'ByParticipant',
        createdAt: iso(at),
        createdBy: person(row),
        details: {
          version,
          fileName: german ? `agb-v${version}.pdf` : acme ? 'algemene-voorwaarden-v3.pdf' : `algemene-voorwaarden-v${version}.pdf`,
          documentId: ids.signatureDocument,
        },
      }),
    ],
  }
}

/**
 * MOCK DESIGN: the kind of document an upload is (the backend's DocumentCategory, one per document), on the evidence's
 * details. The service has no such field yet (backend ask); the kinds themselves come from `@/lib/documentTypes`.
 */
export const DOCUMENT_KIND_DETAIL = 'documentKind'

/**
 * The applicant's uploads on the tagging state, as a Dutch applicant sends them: the KvK extract and the articles,
 * tagged in the wizard, and one scan left without a kind, so the review opens on "check the documents" first.
 */
function taggingUploads(row: MockQueueRow, now: number, many = false): Evidence[] {
  const tail = (row.id ?? '').replace(/-/g, '').slice(-12).padStart(12, '0')
  const at = submittedAt(row, now)
  const files: readonly {
    n: number
    fileName: string
    kind?: string
    title: string
    lines: string[]
    offset: number
    status?: 'Approved' | 'Rejected' | 'Expired'
  }[] = [
    { n: 1, fileName: 'scan_0042.pdf', title: 'Bestuursbesluit', lines: ['Het bestuur besluit tot aansluiting bij het associatieregister.', 'Handtekening: J. Bakker'], offset: 4 },
    { n: 3, fileName: 'kvk-acme.pdf', kind: 'register-extract', title: 'Uittreksel Handelsregister Kamer van Koophandel', lines: [`KvK-nummer: ${row.identifiers?.[0]?.identifierUri?.value ?? ''}`, `Naam: ${row.legalName ?? ''}`, 'Bestuurder: J. Bakker'], offset: 10 },
    { n: 4, fileName: 'statuten-2019.pdf', kind: 'articles', title: 'Statuten', lines: [`Naam: ${row.legalName ?? ''}`, 'Artikel 1. Naam en zetel', 'Artikel 12. Vertegenwoordiging'], offset: 9, status: 'Approved' },
    // Judged on an earlier round: kept in the panel, marked, and counting for nothing.
    { n: 5, fileName: 'kvk-acme-2024.pdf', kind: 'register-extract', title: 'Uittreksel Handelsregister Kamer van Koophandel', lines: [`KvK-nummer: ${row.identifiers?.[0]?.identifierUri?.value ?? ''}`, 'Datum uittreksel: 12 maart 2024'], offset: 30, status: 'Expired' },
    { n: 6, fileName: 'bestuursbesluit-concept.pdf', kind: 'signing-authority', title: 'Bestuursbesluit (concept)', lines: ['Concept, niet ondertekend.'], offset: 28, status: 'Rejected' },
  ]
  const sorted = many ? [{ ...files[0]!, kind: 'signing-authority' }, ...files.slice(1), ...manyUploads] : files
  return sorted.map((file) => {
    const documentId = `66660100-0000-4000-8000-${String(file.n).padStart(2, '0')}${tail.slice(2)}`
    documents.set(documentId, () => mockPdf(file.title, file.lines))
    return evidence({
      id: `eeee0100-0000-4000-8000-${String(file.n).padStart(2, '0')}${tail.slice(2)}`,
      type: 'Document',
      validationStatus: file.status ?? 'Pending',
      source: 'ByParticipant',
      createdAt: iso(at - file.offset * MINUTE_MS),
      createdBy: person(row),
      details: { documentId, fileName: file.fileName, ...(file.kind ? { [DOCUMENT_KIND_DETAIL]: file.kind } : {}) },
    })
  })
}

/**
 * Ten more uploads for the "many documents" state, so the proof list can be judged at its busiest: about 15 files,
 * every one sorted, some with long names.
 */
const manyUploads: readonly {
  n: number
  fileName: string
  kind: string
  title: string
  lines: string[]
  offset: number
  status?: 'Approved' | 'Rejected' | 'Expired'
}[] = [
  { n: 7, fileName: 'kvk-uittreksel-acme-logistics-holding-bv-2026.pdf', kind: 'register-extract', title: 'Uittreksel Handelsregister', lines: ['Acme Logistics Holding B.V.'], offset: 8 },
  { n: 8, fileName: 'statuten-wijziging-2023.pdf', kind: 'articles', title: 'Statutenwijziging', lines: ['Wijziging artikel 12.'], offset: 11 },
  { n: 9, fileName: 'statuten-origineel-1998-notariele-akte-gescand.pdf', kind: 'articles', title: 'Statuten 1998', lines: ['Notariële akte.'], offset: 12 },
  { n: 10, fileName: 'aandeelhoudersbesluit-2025.pdf', kind: 'signing-authority', title: 'Aandeelhoudersbesluit', lines: ['Benoeming bestuurder.'], offset: 13 },
  { n: 11, fileName: 'volmacht-j-bakker.pdf', kind: 'signing-authority', title: 'Volmacht', lines: ['J. Bakker mag tekenen.'], offset: 14 },
  { n: 12, fileName: 'paspoort-j-bakker.jpg', kind: 'identity', title: 'Paspoort', lines: ['Voorbeeld; geen echt document.'], offset: 15 },
  { n: 13, fileName: 'rijbewijs-m-de-jong-voorkant-en-achterkant.pdf', kind: 'identity', title: 'Rijbewijs', lines: ['Voorbeeld; geen echt document.'], offset: 16 },
  { n: 14, fileName: 'organogram.pdf', kind: 'other', title: 'Organogram', lines: ['Directie, Operations, Finance.'], offset: 17 },
  { n: 15, fileName: 'begeleidende-brief.docx', kind: 'other', title: 'Begeleidende brief', lines: ['Hierbij onze aanvraag.'], offset: 18 },
  { n: 16, fileName: 'IMG_20261201_143255.jpg', kind: 'other', title: 'Foto', lines: ['Foto van een document.'], offset: 19 },
]

/** The detail that marks the copy of the signatory's ID: it has its own upload slot in the wizard, so it is never sorted. */
export const ID_COPY_DETAIL = 'idCopy'

/** One file the applicant uploaded in the wizard, with the kind she gave it. */
export interface ApplicantUpload {
  readonly fileName: string
  readonly kind: string
  readonly title: string
  readonly lines: readonly string[]
}

/**
 * What the wizard sends for a request that went the document route with "Ik teken zelf": every upload tagged by the
 * applicant, the copy of her ID in its own slot, and her signature on the terms. No power of attorney, no eHerkenning.
 */
export function applicantTaggedEvidence(row: MockQueueRow, now: number, uploads: readonly ApplicantUpload[]): Evidence[] {
  const tail = (row.id ?? '').replace(/-/g, '').slice(-12).padStart(12, '0')
  const at = submittedAt(row, now)
  const files = uploads.map((upload, index) => {
    const n = String(index + 1).padStart(2, '0')
    const documentId = `66660200-0000-4000-8000-${n}${tail.slice(2)}`
    documents.set(documentId, () => mockPdf(upload.title, [...upload.lines]))
    return evidence({
      id: `eeee0200-0000-4000-8000-${n}${tail.slice(2)}`,
      type: 'Document',
      validationStatus: 'Pending',
      source: 'ByParticipant',
      createdAt: iso(at - (20 - index) * MINUTE_MS),
      createdBy: person(row),
      details: { documentId, fileName: upload.fileName, [DOCUMENT_KIND_DETAIL]: upload.kind },
    })
  })
  const idDocumentId = `66660200-0000-4000-8000-99${tail.slice(2)}`
  documents.set(idDocumentId, () => mockPdf('Kopie identiteitsbewijs', [
    'Voorbeelddocument; er staat geen echt identiteitsbewijs in.',
    `Naam: ${row.applicantName ?? ''}`,
    'BSN en documentnummer afgedekt.',
  ]))
  const idCopy = evidence({
    id: `eeee0200-0000-4000-8000-99${tail.slice(2)}`,
    type: 'Document',
    validationStatus: 'Pending',
    source: 'ByParticipant',
    createdAt: iso(at - 5 * MINUTE_MS),
    createdBy: person(row),
    details: { documentId: idDocumentId, fileName: `id-kopie-${slug((row.applicantName ?? 'aanvrager').split(' ')[0] ?? 'aanvrager')}.pdf`, [ID_COPY_DETAIL]: true },
  })
  return [...files, idCopy]
}

/** How one request has already been answered: the decisions an admin settled, and her judgements on checks. */
export interface ReviewAnswersSeed {
  readonly decisions: Readonly<Record<string, 'Verified' | 'Rejected'>>
  readonly judgements: Readonly<Record<string, 'Approved' | 'Rejected'>>
  readonly links?: Readonly<Record<string, readonly string[]>>
}

/** Reshapes `row` in place for the scenario, and returns what the review already holds. */
export function applyReviewScenario(row: MockQueueRow, scenario: ReviewScenario, now: number): ReviewAnswersSeed {
  if (scenario === 'no-auto-check') return applyGermanReview(row, now, 'new')
  if (scenario === 'german-ready') return applyGermanReview(row, now, 'approved')
  if (scenario === 'belgian') return applyBelgianReview(row, now)

  const dutch = (row.intakeCountry ?? 'NL') === 'NL'
  const manualIdentity = isManualIdScenario(scenario)
  const tagging = isDocumentTaggingScenario(scenario)
  // The sorting state is manual: the contact person signed with a power of attorney, not with eHerkenning.
  const viaEHerkenning = scenario === 'eherkenning' || (dutch && !manualIdentity && !tagging)
  const allGood = scenario === 'all-good'
  const step1Done = scenario === 'partial' || scenario === 'register-down' || scenario === 'eherkenning' || allGood

  if (row.id === REVIEW_NL_REQUEST_ID) {
    Object.assign(row, {
      street: 'Waalhaven Zuidzijde',
      houseNumber: '12',
      postalCode: '3089 JH',
      city: 'Rotterdam',
      countryCode: 'NL',
      representativeRole: 'Operations manager',
      representativePhone: '+31 10 555 0110',
      website: 'https://acme-logistics.example',
    } satisfies Partial<MockQueueRow>)
  }
  row.rollup = allGood ? 'GREEN' : scenario === 'step1-fails' || scenario === 'blocked' ? 'RED' : 'ATTENTION'
  // Only the previously-terminated scenario sets it (seedMockReviewScenario); every other scenario clears it.
  row.earlierTermination = null

  const identifier = row.identifiers![0]!
  identifier.validationStatus = allGood ? 'Verified' : 'Pending'
  const extract = registerExtract(row, now, scenario === 'step1-fails' ? 'dissolved' : 'found')
  // An extract an administrator let expire, so it has to be fetched again before step 1 can be accepted.
  if (scenario === 'extract-expired') extract.validationStatus = 'Expired'
  identifier.evidences = [
    // The register could not be reached at submit: no extract at all, and fetching again fails too.
    ...(isRegisterFailedScenario(scenario) ? [] : [extract]),
    ...(manualIdentity ? [manualIdentityRecord(row, now, false)] : []),
    viaEHerkenning ? eHerkenning(row, now) : mandate(row, now, allGood ? 'Approved' : 'Pending'),
  ]
  if (tagging) {
    // Without an extract, the uploads below are what the organisation and who may sign rest on.
    identifier.evidences.push(...taggingUploads(row, now, scenario === 'many-documents'))
  }
  // What the review run adds next to the register number, as the real one does: a Dutch EUID is always derived from
  // the KvK number (`NlEuidEnricher`); a ready request also found an LEI at GLEIF. Nothing fetches a Dutch btw number.
  row.identifiers = [
    identifier,
    ...(dutch
      ? [
          {
            id: `eeee0000-0000-4000-8000-${(row.id ?? '').replace(/-/g, '').slice(-12)}`,
            label: `EUID NLNHR.${identifier.identifierUri?.value ?? ''}`,
            identifierUri: { scheme: { value: EUID_SCHEME }, value: `NLNHR.${identifier.identifierUri?.value ?? ''}` },
            validationStatus: 'Verified' as const,
            primary: false,
            evidences: [],
          },
        ]
      : []),
    ...(dutch && allGood
      ? [
          {
            id: `eeee0001-0000-4000-8000-${(row.id ?? '').replace(/-/g, '').slice(-12)}`,
            label: 'LEI 724500VKKSH9QOLTFR81',
            identifierUri: { scheme: { value: 'urn:iso6523:0199' }, value: '724500VKKSH9QOLTFR81' },
            validationStatus: 'Verified' as const,
            primary: false,
            evidences: [],
          },
        ]
      : []),
  ]
  row.termsAndConditionsSigned = signedTerms(row, now, allGood ? 'Approved' : 'Pending')
  row.evidenceDetails = viaEHerkenning
    ? {
        type: 'EHerkenning',
        matched: true,
        flagged: false,
        status: 'Approved',
        assuranceLevel: 'EH3',
        verifiedAt: iso(submittedAt(row, now) + 2 * MINUTE_MS),
        details: {},
      }
    : null

  return {
    decisions: {
      ...(step1Done ? { 'valid-registered-company': 'Verified' as const } : {}),
      ...(allGood
        ? {
            ...(dutch ? { 'contact-person-identity': 'Verified' as const } : {}),
            'terms-and-conditions-accepted': 'Verified' as const,
          }
        : {}),
    },
    judgements: allGood
      ? { 'terms.signatory-authorized': 'Approved' }
      : {},
  }
}

/**
 * A German request: no register the service can query, so an administrator verifies the EUID against the extract
 * the applicant uploaded. `approved`: she did, and accepted the signature and the signatory.
 */
function applyGermanReview(row: MockQueueRow, now: number, state: 'new' | 'approved'): ReviewAnswersSeed {
  const identifiers = row.identifiers!
  const identifier = identifiers.find((item) => item.identifierUri?.scheme?.value === EUID_SCHEME)!
  if (row.id === REVIEW_DE_REQUEST_ID) {
    Object.assign(row, {
      street: 'Hafenstraße',
      houseNumber: '12',
      postalCode: '20457',
      city: 'Hamburg',
      countryCode: 'DE',
      intakeCountry: 'DE',
      representativeRole: 'Geschäftsführer',
      representativePhone: '+49 40 555 0122',
    } satisfies Partial<MockQueueRow>)
  }
  const approved = state === 'approved'
  identifier.primary = true
  identifier.validationStatus = approved ? 'Verified' : 'Pending'
  // Keep the HRB as a secondary number. Manual review replaces the fixture's automatic checks.
  row.identifiers = [
    identifier,
    ...identifiers.filter((item) => item !== identifier).map((item) => ({ ...item, evidences: [] })),
  ]
  const identity = manualIdentityRecord(row, now, approved)
  identifier.evidences = [
    identity,
    uploadedExtract(row, now, approved ? 'Approved' : 'Pending'),
    // The applicant's own mandate, with a readable page: the fixture's file has none, and its viewer showed an error.
    ...identifiers.flatMap((item) => item.evidences ?? [])
      .filter((evidence) => evidence.type === 'Mandate')
      .map((evidence) => ({ ...evidence, details: mandate(row, now, evidence.validationStatus).details })),
  ]
  row.evidenceDetails = null
  row.termsAndConditionsSigned = signedTerms(row, now, approved ? 'Approved' : 'Pending')
  row.rollup = approved ? 'GREEN' : 'ATTENTION'
  return approved
    ? {
        decisions: { 'valid-registered-company': 'Verified', 'contact-person-identity': 'Verified', 'terms-and-conditions-accepted': 'Verified' },
        judgements: { 'terms.signatory-authorized': 'Approved', 'identity.signatory-verified': 'Approved' },
        links: { 'review-reason-identity.signatory-verified': [identity.id!] },
      }
    : { decisions: {}, judgements: {} }
}

/**
 * A Belgian request: the KBO is the register the service queries, as the KvK is for a Dutch one, and the contact
 * person proves control with a mandate (no eHerkenning in Belgium). Nothing reviewed yet.
 */
function applyBelgianReview(row: MockQueueRow, now: number): ReviewAnswersSeed {
  const identifier = row.identifiers![0]!
  identifier.identifierUri = { scheme: { value: KBO_SCHEME }, value: '0776123456' }
  identifier.label = 'KBO 0776.123.456'
  identifier.validationStatus = 'Pending'
  Object.assign(row, {
    legalName: 'Scheldt Bulk Terminals NV',
    applicantName: 'Lotte Peeters',
    applicantEmail: 'lotte@scheldt-bulk.example',
    website: 'https://scheldt-bulk.example',
    street: 'Havenlaan',
    houseNumber: '12',
    postalCode: '2030',
    city: 'Antwerpen',
    countryCode: 'BE',
    intakeCountry: 'BE',
    representativeRole: 'Zaakvoerder',
    representativePhone: '+32 3 555 0144',
  } satisfies Partial<MockQueueRow>)
  identifier.evidences = [registerExtract(row, now, 'found'), mandate(row, now, 'Pending')]
  // As the real `BeEuidEnricher` does: the EUID is derived from the KBO number, grouped 4-3-3 with dots.
  row.identifiers = [
    identifier,
    {
      id: `eeee0002-0000-4000-8000-${(row.id ?? '').replace(/-/g, '').slice(-12)}`,
      label: 'EUID BEKBOBCE.0776.123.456',
      identifierUri: { scheme: { value: EUID_SCHEME }, value: 'BEKBOBCE.0776.123.456' },
      validationStatus: 'Verified',
      primary: false,
      evidences: [],
    },
  ]
  row.evidenceDetails = null
  row.termsAndConditionsSigned = signedTerms(row, now, 'Pending')
  row.rollup = 'ATTENTION'
  return { decisions: {}, judgements: {} }
}

/**
 * How a request that is not in a review state of the mock toolbar has been reviewed, by its status: so every request
 * shows the three-step review's own checklist, never an older one. `new`: nothing reviewed yet. `declined`: the
 * register found the company dissolved; `declined-not-found`: the register has no entry for it.
 */
export type ReviewOutcome = 'new' | 'approved' | 'declined' | 'declined-not-found' | 'sent-back'

/** An identifier of the request's own country for a request that has none, so its country's review applies. */
function ensureIdentifier(row: MockQueueRow, fakeNumber: string): void {
  if (row.identifiers?.[0]?.identifierUri?.value) return
  const country = row.intakeCountry ?? 'NL'
  const scheme = countryScheme(country)
  const label =
    country === 'BE'
      ? `BCE ${fakeNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1.$2.$3')}`
      : country === 'DE'
        ? `EUID ${fakeNumber}`
        : `KvK ${fakeNumber}`
  row.identifiers = [
    {
      id: `dddd${fakeNumber.replace(/\D/g, '').slice(0, 4).padStart(4, '0')}-0000-4000-8000-${(row.id ?? '').replace(/-/g, '').slice(-12)}`,
      label,
      identifierUri: { scheme: { value: scheme }, value: fakeNumber },
      validationStatus: 'Pending',
      primary: false,
      evidences: [],
    },
  ]
}

/** Reshapes `row` in place into the outcome's review, and returns what the review holds. */
export function applyReviewOutcome(
  row: MockQueueRow,
  outcome: ReviewOutcome,
  fakeNumber: string,
  now: number,
): ReviewAnswersSeed {
  ensureIdentifier(row, fakeNumber)
  if (row.intakeCountry === 'DE') return applyGermanReview(row, now, outcome === 'approved' ? 'approved' : 'new')
  const dutch = (row.intakeCountry ?? 'NL') === 'NL'
  if (outcome === 'new') return applyReviewScenario(row, 'new', now)
  if (outcome === 'approved') return applyReviewScenario(row, 'all-good', now)
  if (outcome === 'declined' || outcome === 'declined-not-found') {
    applyReviewScenario(row, 'new', now)
    const identifier = row.identifiers![0]!
    identifier.evidences = [
      registerExtract(row, now, outcome === 'declined' ? 'dissolved' : 'not-found'),
      ...(identifier.evidences ?? []).filter((evidence) => evidence.type !== 'RegisterExtract'),
    ]
    row.rollup = 'RED'
    return { decisions: { 'valid-registered-company': 'Rejected' }, judgements: {} }
  }
  // Sent back: the company checked out, the mandate did not, so the applicant is asked for a new one.
  const seed = applyReviewScenario(row, 'partial', now)
  const identifier = row.identifiers![0]!
  identifier.evidences = (identifier.evidences ?? []).map((evidence) =>
    evidence.type === 'Mandate' ? { ...evidence, validationStatus: 'Rejected' } : evidence,
  )
  return dutch
    ? {
        decisions: { ...seed.decisions, 'contact-person-identity': 'Rejected' },
        judgements: {},
      }
    : {
        // No contact-person step outside the Netherlands: the mandate fails the signing authority instead.
        decisions: { ...seed.decisions, 'terms-and-conditions-accepted': 'Rejected' },
        judgements: { 'terms.signatory-authorized': 'Rejected' },
      }
}
