import { evidenceReasonLabel, evidenceSourceLabel, evidenceTypeLabel, type Translate } from '../../lib/evidenceVocabulary'
import { formatDate, regionName } from '../../lib/format'
import { REGISTRATION_COUNTRIES, type RegistrationCountryCode } from '../../lib/registrationCountries'
import { MANDATE_EVIDENCE_TYPE } from '../../lib/wizardVerification'
import type {
  Evidence,
  ParticipantContact,
  ParticipantIdentifier,
  ParticipantProfile,
} from '../../data'

/**
 * The one row-list shape every profile section renders through (basics,
 * identifiers, contacts). A later `masked` flag (out of scope here — no
 * masking UI is built) hangs off this as ONE branch (render '•••' instead of
 * `value` when `row.masked`), rather than a re-layout of each section. No
 * masking mechanism exists yet; this shape only keeps the door open.
 */
export interface ProfileRow {
  key: string
  label: string
  value: string
}

/** One headed group of rows within the organisation-details tab (D1 §1, COMP-985: General/Address/Other). */
export interface ProfileSection {
  key: string
  title: string
  rows: ProfileRow[]
}

/**
 * The identifier scheme that carries each country's single registry number: the number
 * {@link registryNumberRow} shows under the country's own label (KvK number, Ondernemingsnummer).
 * Countries whose registration is several fields (DE) have no single number to show.
 */
const REGISTRY_SCHEME: Partial<Record<RegistrationCountryCode, string>> = {
  NL: 'urn:iso6523:0106:',
  BE: 'urn:iso6523:0208:',
}

function registryNumberRow(t: Translate, profile: ParticipantProfile): ProfileRow | undefined {
  const country = profile.legalEntity?.countryCode as RegistrationCountryCode | undefined
  const config = country ? REGISTRATION_COUNTRIES[country] : undefined
  const scheme = country ? REGISTRY_SCHEME[country] : undefined
  if (!config || !scheme || config.idFields.length !== 1) return undefined
  const identifier = (profile.identifiers ?? []).find((id) => id.identifierUri?.startsWith(scheme))
  if (!identifier) return undefined
  return { key: 'registrationNumber', label: t(config.idFields[0].labelKey), value: identifierValue(identifier) }
}

function statusRow(t: Translate, locale: string, profile: ParticipantProfile): ProfileRow {
  const status = profile.status
  const since = status === 'Active' ? profile.admittedAt : undefined
  const value = since
    ? t('participant.profile.status.activeSince', { date: formatDate(since, locale) })
    : status
      ? t(`participant.profile.status.${status}.label`)
      : ''
  return { key: 'status', label: t('participant.profile.fields.status'), value }
}

/**
 * The organisation-details tab (D1 §1), grouped into 3 headed sections:
 * General (name, registry number, reference, status), Address, and Other (website).
 */
export function basicsSections(
  t: Translate,
  locale: string,
  profile: ParticipantProfile,
): ProfileSection[] {
  const org = profile.legalEntity ?? {}
  const registryNumber = registryNumberRow(t, profile)
  return [
    {
      key: 'general',
      title: t('participant.profile.sections.basicsGeneral'),
      rows: [
        { key: 'legalName', label: t('participant.profile.fields.legalName'), value: org.primaryLegalName ?? '' },
        ...(registryNumber ? [registryNumber] : []),
        {
          key: 'participantId',
          label: t('participant.profile.fields.participantId'),
          value: profile.participantId ?? '',
        },
        statusRow(t, locale, profile),
      ],
    },
    {
      key: 'address',
      title: t('participant.profile.sections.basicsAddress'),
      rows: [
        { key: 'street', label: t('participant.profile.fields.street'), value: org.street ?? '' },
        { key: 'houseNumber', label: t('participant.profile.fields.houseNumber'), value: org.houseNumber ?? '' },
        { key: 'addition', label: t('participant.profile.fields.addition'), value: org.addition ?? '' },
        { key: 'postalCode', label: t('participant.profile.fields.postalCode'), value: org.postalCode ?? '' },
        { key: 'city', label: t('participant.profile.fields.city'), value: org.city ?? '' },
        {
          key: 'country',
          label: t('participant.profile.fields.country'),
          value: org.countryCode ? regionName(org.countryCode, locale) : '',
        },
      ],
    },
    {
      key: 'other',
      title: t('participant.profile.sections.basicsOther'),
      rows: [{ key: 'website', label: t('participant.profile.fields.website'), value: org.website ?? '' }],
    },
  ]
}

/**
 * One row per contact (D1 §4) — the collection-shaped section, truthfully `[]`
 * in production. Every field `ContactResp` carries goes into the value,
 * `otherContact` included: D1 is "the self-view shows EVERYTHING", so a
 * contact whose only recorded detail is a free-form line must not render blank.
 */
export function contactRows(t: Translate, contacts: ParticipantContact[]): ProfileRow[] {
  return contacts.map((contact, index) => ({
    key: `${contact.contactType ?? 'contact'}-${index}`,
    label: contact.contactType
      ? t(`participant.profile.contactType.${contact.contactType}`)
      : t('participant.profile.fields.name'),
    value: [contact.fullName, contact.email, contact.phone, contact.otherContact]
      .filter(Boolean)
      .join(' · '),
  }))
}

/** One evidence row of the verification tab (D2/COMP-383): type, how it was validated, status and dates. */
export interface EvidenceRow {
  attribute: string
  typeLabel: string
  sourceLabel: string
  reason?: string
  status: NonNullable<Evidence['validationStatus']>
  updatedAt: string
}

/** Flattens every identifier's + the T&C's evidence into one list, each tagged with the attribute it verifies. */
export function evidenceRows(
  t: Translate,
  te: (key: string) => boolean,
  profile: ParticipantProfile,
): EvidenceRow[] {
  const fromIdentifiers = (profile.identifiers ?? []).flatMap((identifier: ParticipantIdentifier) =>
    (identifier.evidence ?? []).map((evidence: Evidence) =>
      toEvidenceRow(t, te, evidence, identifierValue(identifier)),
    ),
  )
  const fromTerms = (profile.termsAndConditions?.evidence ?? []).map((evidence: Evidence) =>
    toEvidenceRow(t, te, evidence, t('participant.profile.terms')),
  )
  return [...fromIdentifiers, ...fromTerms]
}

function toEvidenceRow(
  t: Translate,
  te: (key: string) => boolean,
  evidence: Evidence,
  attribute: string,
): EvidenceRow {
  return {
    attribute,
    typeLabel: evidenceTypeLabel(t, te, evidence.type, 'self'),
    sourceLabel: evidenceSourceLabel(t, evidence.source, 'self'),
    reason: evidenceReasonLabel(t, te, evidence),
    status: evidence.validationStatus ?? 'Pending',
    updatedAt: evidence.updatedAt ?? evidence.createdAt ?? '',
  }
}

/** The human part of an identifier URI — `urn:iso6523:0106:49158372` -> `49158372`. */
export function identifierValue(identifier: ParticipantIdentifier): string {
  const uri = identifier.identifierUri ?? ''
  return uri.slice(uri.lastIndexOf(':') + 1)
}

/** One Identifiers-tab row: the human value, the scheme it belongs to and what that scheme is. */
export interface IdentifierRow {
  key: string
  value: string
  uri: string
  /** The scheme's own name (`KvK-nummer`), or the scheme prefix of the URI when no catalog entry names it. */
  schemeName: string
  /** What the scheme is, in the reader's language; undefined when no catalog entry describes the scheme. */
  description: string | undefined
  validationStatus: ParticipantIdentifier['validationStatus']
}

/** The catalog key of each scheme the register names, by the URI prefix that selects it. */
const IDENTIFIER_SCHEME_KEYS: ReadonlyArray<readonly [prefix: string, key: string]> = [
  ['urn:iso6523:0106:', 'kvk'],
  ['urn:iso6523:0208:', 'kbo'],
  ['urn:iso6523:0199:', 'lei'],
  ['urn:bdi:legal-id:euid:', 'euid'],
]

/** The URI without its value part — `urn:other:scheme:123` -> `urn:other:scheme`. */
function schemeOf(uri: string): string {
  return uri.slice(0, Math.max(uri.lastIndexOf(':'), 0))
}

export function identifierRows(t: Translate, identifiers: ParticipantIdentifier[]): IdentifierRow[] {
  return identifiers.map((identifier, index) => {
    const uri = identifier.identifierUri ?? ''
    const schemeKey = IDENTIFIER_SCHEME_KEYS.find(([prefix]) => uri.startsWith(prefix))?.[1]
    return {
      key: identifier.id ?? `identifier-${index}`,
      value: identifierValue(identifier),
      uri,
      schemeName: schemeKey ? t(`participant.profile.identifierScheme.${schemeKey}.name`) : schemeOf(uri),
      description: schemeKey ? t(`participant.profile.identifierScheme.${schemeKey}.description`) : undefined,
      validationStatus: identifier.validationStatus,
    }
  })
}

/**
 * The oldest evidence date across the whole profile — NOT the newest.
 * "Is the register still current?" is answered by the stalest thing on file;
 * the newest date would flatter (the whole reason C's summary strip exists).
 */
export function oldestEvidenceDate(rows: EvidenceRow[]): string | undefined {
  const dates = rows.map((row) => row.updatedAt).filter(Boolean).sort()
  return dates[0]
}

/**
 * How many attributes on the profile require participant or administrator attention.
 * An attribute needs attention if its validationStatus is not Verified (i.e. Pending or Rejected).
 */
export function attentionCount(profile: ParticipantProfile): number {
  const unverifiedIdentifiers = (profile.identifiers ?? []).filter(
    (id) => id.validationStatus !== 'Verified',
  ).length
  const unverifiedTerms =
    profile.termsAndConditions && profile.termsAndConditions.validationStatus !== 'Verified' ? 1 : 0
  return unverifiedIdentifiers + unverifiedTerms
}

/**
 * One Documents-tab row: the file behind an identifier's Document-typed evidence entry, or the T&C's own
 * signature evidence — the one row-list shape both the admin
 * ({@link ../admin/ParticipantDetailView.vue}) and self-service ({@link ./ParticipantProfileView.vue}) Documents
 * tabs render, so the two stop drifting apart. `documentId` is `''` when the evidence never stored a file;
 * callers gate View/Download on {@link hasDocument}, never on `type` or validation status.
 */
export interface DocumentRow {
  key: string
  name: string
  type: string
  sharedAt: string | undefined
  documentId: string
}

function toDocumentRow(evidence: Evidence, type: string, key: string): DocumentRow {
  const details = evidence.details as { documentId?: string; fileName?: string } | undefined
  return {
    key,
    type,
    name: details?.fileName ?? type,
    sharedAt: evidence.createdAt,
    documentId: details?.documentId ?? '',
  }
}

/**
 * Flattens the identifiers' Mandate-typed evidence, then the T&C's own signature evidence, into one
 * Documents-tab row list. Identifiers' evidence is filtered to `type === 'Mandate'` — the uploaded-file
 * entries, never a check/derivation row such as `KvkCheck`. The T&C evidence is filtered to
 * `type === 'TermsAndConditionsSignature'` — its own tag, distinct from `Mandate` — so a `type === 'Mandate'`
 * filter applied there would drop it every time, and any OTHER evidence entry the T&C evidence list might carry
 * (e.g. a future check/derivation row alongside the signature) is excluded rather than folded in.
 */
export function documentRows(
  t: Translate,
  te: (key: string) => boolean,
  profile: ParticipantProfile,
): DocumentRow[] {
  const fromIdentifiers = (profile.identifiers ?? []).flatMap((identifier, identifierIndex) =>
    (identifier.evidence ?? [])
      .filter((item) => item.type === MANDATE_EVIDENCE_TYPE)
      .map((item, index) =>
        toDocumentRow(item, evidenceTypeLabel(t, te, item.type, 'self'), `identifier-${identifierIndex}-${index}`),
      ),
  )
  const fromTerms = (profile.termsAndConditions?.evidence ?? [])
    .filter((item) => item.type === 'TermsAndConditionsSignature')
    .map((item, index) => toDocumentRow(item, t('participant.profile.terms'), `terms-${index}`))
  return [...fromIdentifiers, ...fromTerms]
}

/** Whether `row` has a stored document to view or download — the same gate the request-details screen applies, never a status gate. */
export function hasDocument(row: DocumentRow): boolean {
  return row.documentId !== ''
}
