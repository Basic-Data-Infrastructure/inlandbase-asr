import type {
  ParticipantActivityItem,
  ParticipantDetailAsks,
  ParticipantListItem,
  ParticipantProfile,
  ParticipantSummary,
} from '../types'

import { MOCK_ADMIN_USER_ID } from './fixtures'
import { mockPdf } from './mockPdf'
import { contact, evidence, legalEntity, participantActivity, participantIdentifier, participantProfile, participantSummary, system } from './wire'

/**
 * One active participant per onboarding country besides the Netherlands (North Sea is the Dutch one), so both portals
 * show the same company: the administrator on its detail page, the participant on its own organisation page. Each is a
 * different company from its country's onboarding request.
 *
 * Belgium's KBO is queried, as the KvK is, so its extract is the register's own. Germany has no register the service
 * queries: the extract is the applicant's upload, tagged as one, beside the signed authorisation and the articles.
 *
 * @implNote fixed dates in 2026, as the North Sea design profile has, so the pages read the same on every visit.
 */

export type CountryParticipant = 'BE' | 'DE'

export const BELGIAN_PARTICIPANT_ID = '00000000-0000-4000-8000-000000000f03'
export const GERMAN_PARTICIPANT_ID = '00000000-0000-4000-8000-000000000f04'

const ADMIN_NAME = 'Anneke Boekeloo-van der Smit'

interface Person {
  readonly id: string
  readonly name: string
  readonly email: string
}

/** Everything one country's participant is built from. */
interface CountryCompany {
  readonly participantId: string
  readonly legalName: string
  readonly tradeName: string
  readonly businessKind: string
  readonly street: string
  readonly houseNumber: string
  readonly postalCode: string
  readonly city: string
  readonly countryCode: CountryParticipant
  readonly website: string
  readonly phone: string
  /** The register's own identifier, as stored and as people write it. */
  readonly register: { readonly uri: string; readonly label: string }
  /** The EUID the enricher derives, when the register number is not one itself. */
  readonly euid?: string
  readonly admin: Person
  readonly it: Person
  readonly billing: { readonly name: string; readonly phone: string }
  readonly createdAt: string
  readonly admittedAt: string
  /** When the register extract was retrieved; only a register the service queries has one. */
  readonly extractRetrievedAt?: string
  /** The legal form the register extract states, written out. */
  readonly extractLegalForm?: string
  /** The day the register lists the company from, for the extract's registration status. */
  readonly registeredSince?: string
  readonly documents: readonly CountryDocument[]
  readonly systems: readonly { readonly n: string; readonly name: string; readonly validFrom: string }[]
}

/** One upload that stayed with the participant, with the kind it was tagged with and what it proves. */
interface CountryDocument {
  readonly n: string
  readonly type: 'Mandate' | 'Document'
  readonly kind: string
  readonly fileName: string
  readonly title: string
  readonly lines: readonly string[]
  readonly proves?: 'registrationNumber' | 'signingAuthority'
  readonly at: string
}

const COMPANIES: Record<CountryParticipant, CountryCompany> = {
  BE: {
    participantId: BELGIAN_PARTICIPANT_ID,
    legalName: 'Berendrecht Container Services NV',
    tradeName: 'BCS',
    businessKind: 'Terminal operator',
    street: 'Scheldelaan',
    houseNumber: '460',
    postalCode: '2040',
    city: 'Antwerpen',
    countryCode: 'BE',
    website: 'https://berendrecht.be',
    phone: '+32 3 541 22 80',
    register: { uri: 'urn:iso6523:0208:0712483608', label: 'KBO 0712.483.608' },
    euid: 'BEKBOBCE.0712.483.608',
    admin: { id: '00000000-0000-4000-8000-0000000b0e01', name: 'Wouter Janssens', email: 'wouter.janssens@berendrecht.be' },
    it: { id: '00000000-0000-4000-8000-0000000b0e02', name: 'Ine Van Dyck', email: 'ine.van.dyck@berendrecht.be' },
    billing: { name: 'Kristel Wuyts', phone: '+32 3 541 22 85' },
    createdAt: '2026-04-14T08:30:00Z',
    admittedAt: '2026-04-21T13:15:00Z',
    extractRetrievedAt: '2026-04-20T09:00:00Z',
    extractLegalForm: 'Naamloze Vennootschap',
    registeredSince: '2009-09-15',
    documents: [
      {
        n: '01',
        type: 'Mandate',
        kind: 'signing-authority',
        fileName: 'volmacht-berendrecht.pdf',
        title: 'Volmacht',
        lines: [
          'De raad van bestuur van Berendrecht Container Services NV',
          '(KBO 0712.483.608) machtigt hierbij',
          '',
          'Wouter Janssens',
          '',
          'om namens de vennootschap de deelnemersovereenkomst',
          'en de algemene voorwaarden van het Associatieregister te tekenen.',
        ],
        proves: 'signingAuthority',
        at: '2026-04-14T08:10:00Z',
      },
      {
        n: '02',
        type: 'Document',
        kind: 'articles',
        fileName: 'statuten-berendrecht-container-services.pdf',
        title: 'Statuten Berendrecht Container Services NV',
        lines: ['Artikel 1. Rechtsvorm en naam', 'De vennootschap draagt de naam Berendrecht Container Services NV.', 'Artikel 18. Vertegenwoordiging'],
        at: '2026-04-14T08:05:00Z',
      },
    ],
    systems: [
      { n: '51', name: 'Terminal operating system', validFrom: '2026-05-04T09:00:00Z' },
      { n: '52', name: 'Gate-in API', validFrom: '2026-06-17T09:00:00Z' },
    ],
  },
  DE: {
    participantId: GERMAN_PARTICIPANT_ID,
    legalName: 'Elbtor Container Logistik GmbH',
    tradeName: 'Elbtor',
    businessKind: 'Freight forwarder',
    street: 'Sandtorkai',
    houseNumber: '41',
    postalCode: '20457',
    city: 'Hamburg',
    countryCode: 'DE',
    website: 'https://elbtor.de',
    phone: '+49 40 3861 4420',
    register: { uri: 'urn:bdi:legal-id:euid:DEK1101R.HRB172345', label: 'EUID DEK1101R.HRB172345' },
    admin: { id: '00000000-0000-4000-8000-0000000d0e01', name: 'Henrik Albers', email: 'henrik.albers@elbtor.de' },
    it: { id: '00000000-0000-4000-8000-0000000d0e02', name: 'Katrin Vogt', email: 'katrin.vogt@elbtor.de' },
    billing: { name: 'Uwe Brandt', phone: '+49 40 3861 4429' },
    createdAt: '2026-05-06T07:45:00Z',
    admittedAt: '2026-05-13T11:30:00Z',
    documents: [
      {
        n: '01',
        type: 'Document',
        kind: 'register-extract',
        fileName: 'handelsregisterauszug-hrb172345.pdf',
        title: 'Handelsregister B (Amtsgericht Hamburg)',
        lines: ['Nummer der Firma: HRB 172345', 'Firma: Elbtor Container Logistik GmbH', 'Sitz: Hamburg', 'Geschäftsführer: Henrik Albers'],
        proves: 'registrationNumber',
        at: '2026-05-06T07:20:00Z',
      },
      {
        n: '02',
        type: 'Mandate',
        kind: 'signing-authority',
        fileName: 'vollmacht-elbtor.pdf',
        title: 'Vollmacht',
        lines: [
          'Die Geschäftsführung der Elbtor Container Logistik GmbH',
          '(HRB 172345, Amtsgericht Hamburg) bevollmächtigt hiermit',
          '',
          'Henrik Albers',
          '',
          'den Teilnehmervertrag und die Allgemeinen Geschäftsbedingungen',
          'des Assoziationsregisters im Namen der Gesellschaft zu unterzeichnen.',
        ],
        proves: 'signingAuthority',
        at: '2026-05-06T07:30:00Z',
      },
      {
        n: '03',
        type: 'Document',
        kind: 'articles',
        fileName: 'gesellschaftsvertrag-elbtor.pdf',
        title: 'Gesellschaftsvertrag der Elbtor Container Logistik GmbH',
        lines: ['§ 1 Firma und Sitz', '§ 9 Vertretung der Gesellschaft'],
        at: '2026-05-06T07:25:00Z',
      },
    ],
    systems: [
      { n: '61', name: 'Forwarding platform', validFrom: '2026-05-27T09:00:00Z' },
      { n: '62', name: 'Customs filing link', validFrom: '2026-07-08T09:00:00Z' },
    ],
  },
}

const tail = (company: CountryCompany) => company.participantId.slice(-3)
const documentId = (company: CountryCompany, n: string) => `00000000-0000-4000-8000-000000${tail(company)}d${n}`
const evidenceId = (company: CountryCompany, n: string) => `country-${company.countryCode.toLowerCase()}-e-${n}`
const termsAt = (company: CountryCompany) => new Date(Date.parse(company.admittedAt) - 5 * 3_600_000).toISOString()

/** The participant's profile: company, register number and EUID, the uploads it was admitted on, people, systems. */
export function countryParticipantProfile(country: CountryParticipant): ParticipantProfile {
  const company = COMPANIES[country]
  const extract = company.extractRetrievedAt
    ? [
        evidence({
          id: evidenceId(company, 'extract'),
          type: 'RegisterExtract',
          validationStatus: 'Approved',
          source: 'Automatic',
          reason: `KBO extract retrieved; ${company.legalName}, registered and active.`,
          // The register's data as a request's extract carries it, so the participant page shows the review's rows.
          details: {
            statutoryName: company.legalName,
            registrationNumber: company.register.label.replace(/^\S+ /, ''),
            legalForm: company.extractLegalForm,
            address: `${company.street} ${company.houseNumber}, ${company.postalCode} ${company.city}`,
            registrationStartDate: company.registeredSince,
          },
          createdAt: company.extractRetrievedAt,
          updatedAt: company.extractRetrievedAt,
        }),
      ]
    : []
  const uploads = company.documents.map((document) =>
    evidence({
      id: evidenceId(company, document.n),
      type: document.type,
      validationStatus: 'Approved',
      source: 'ByParticipant',
      ...(document.type === 'Mandate' ? { reason: 'Signed authorisation uploaded during the application.' } : {}),
      details: { documentId: documentId(company, document.n), fileName: document.fileName, documentKind: document.kind },
      createdAt: document.at,
      updatedAt: document.at,
    }),
  )
  return participantProfile({
    participantId: company.participantId,
    status: 'Active',
    createdAt: company.createdAt,
    admittedAt: company.admittedAt,
    legalEntity: legalEntity({
      primaryLegalName: company.legalName,
      street: company.street,
      houseNumber: company.houseNumber,
      postalCode: company.postalCode,
      city: company.city,
      countryCode: company.countryCode,
      verified: true,
      website: company.website,
    }),
    identifiers: [
      participantIdentifier({
        id: `country-${country.toLowerCase()}-id-register`,
        identifierUri: company.register.uri,
        primary: true,
        validationStatus: 'Verified',
        evidence: [...extract, ...uploads],
      }),
      ...(company.euid
        ? [
            participantIdentifier({
              id: `country-${country.toLowerCase()}-id-euid`,
              identifierUri: `urn:bdi:legal-id:euid:${company.euid}`,
              validationStatus: 'Verified',
            }),
          ]
        : []),
    ],
    termsAndConditions: {
      validationStatus: 'Verified',
      signedAt: termsAt(company),
      evidence: [
        evidence({
          id: evidenceId(company, 'terms'),
          type: 'TermsAndConditionsSignature',
          validationStatus: 'Approved',
          source: 'ByParticipant',
          reason: `Participant terms v1.0.0 accepted by ${company.admin.name}.`,
          details: { documentId: documentId(company, '99'), documentKind: 'other' },
          createdAt: termsAt(company),
          updatedAt: termsAt(company),
        }),
      ],
    },
    contacts: [
      contact({ contactType: 'Primary', fullName: company.admin.name, email: company.admin.email, phone: company.phone }),
      contact({ contactType: 'Technical', fullName: company.it.name, email: company.it.email }),
      contact({ contactType: 'Billing', fullName: company.billing.name, phone: company.billing.phone }),
    ],
    linkedSystems: {
      endpoints: [],
      m2mClients: company.systems.map((row) => {
        const id = `00000000-0000-4000-8000-000000000c${row.n}`
        return system({
          id,
          participantId: company.participantId,
          participantName: company.legalName,
          name: row.name,
          clientId: `system-${id}`,
          keycloakClientId: id,
          archived: false,
          suspended: false,
          status: 'ACTIVE',
          relationshipType: 'OWN',
          validFrom: row.validFrom,
        })
      }),
    },
  })
}

/** The participant as the caller's own participants list it, for the participant portal. */
export function countryParticipantSummary(country: CountryParticipant): ParticipantSummary {
  const company = COMPANIES[country]
  return participantSummary({
    participantId: company.participantId,
    legalName: company.legalName,
    status: 'Active',
    city: company.city,
    countryCode: company.countryCode,
    createdAt: company.createdAt,
  })
}

/** The participant's row in the register-wide listing, with the people who have an account: its admin and its IT. */
export function countryParticipantListItem(country: CountryParticipant): ParticipantListItem {
  const company = COMPANIES[country]
  return {
    ...countryParticipantSummary(country),
    primaryIdentifier: company.register.label,
    userNames: [company.admin.name, company.it.name],
  }
}

/** What the detail page reads that no endpoint sends yet. */
export function countryParticipantAsks(country: CountryParticipant): ParticipantDetailAsks {
  const company = COMPANIES[country]
  return {
    tradeName: company.tradeName,
    businessKind: company.businessKind,
    registerExtractRetrievedAt: company.extractRetrievedAt ?? null,
    proves: {
      ...(company.extractRetrievedAt ? { [evidenceId(company, 'extract')]: 'registrationNumber' as const } : {}),
      ...Object.fromEntries(
        company.documents.filter((document) => document.proves).map((document) => [evidenceId(company, document.n), document.proves!]),
      ),
      [evidenceId(company, 'terms')]: 'terms',
    },
  }
}

const event = ({ systemName, ...given }: Parameters<typeof participantActivity>[0] & { systemName?: string }): ParticipantActivityItem => ({
  ...participantActivity({ actorResolution: 'Known', ...given }),
  systemName: systemName ?? null,
})

/** The participant's history, newest first: its request, admission and systems. */
export function countryParticipantActivity(country: CountryParticipant): ParticipantActivityItem[] {
  const company = COMPANIES[country]
  const it = { actor: company.it.id, actorName: company.it.name }
  return [
    ...[...company.systems]
      .reverse()
      .map((row) => event({ kind: 'system-created', occurredAt: row.validFrom, ...it, systemName: row.name })),
    event({ kind: 'admitted', occurredAt: company.admittedAt, actor: MOCK_ADMIN_USER_ID, actorName: ADMIN_NAME }),
    event({ kind: 'terms-signed', occurredAt: termsAt(company), actor: company.admin.id, actorName: company.admin.name }),
    event({ kind: 'request-created', occurredAt: company.createdAt, actor: company.admin.id, actorName: company.admin.name }),
  ]
}

/** The participants' uploads and signed terms as readable sample pages, keyed by document id. */
export function countryParticipantDocument(id: string): Blob | undefined {
  for (const company of Object.values(COMPANIES)) {
    const document = company.documents.find((candidate) => documentId(company, candidate.n) === id)
    if (document) return mockPdf(document.title, [...document.lines])
    if (documentId(company, '99') === id) {
      return mockPdf(company.countryCode === 'DE' ? 'Allgemeine Geschäftsbedingungen Assoziationsregister' : 'Algemene voorwaarden Associatieregister', [
        company.countryCode === 'DE' ? `Elektronisch unterzeichnet von ${company.admin.name}` : `Elektronisch getekend door ${company.admin.name}`,
        company.countryCode === 'DE' ? `im Namen von ${company.legalName}` : `namens ${company.legalName}`,
      ])
    }
  }
  return undefined
}

/** The countries with a participant of their own here, in the order the toolbar lists them. */
export const COUNTRY_PARTICIPANTS: readonly CountryParticipant[] = ['BE', 'DE']
