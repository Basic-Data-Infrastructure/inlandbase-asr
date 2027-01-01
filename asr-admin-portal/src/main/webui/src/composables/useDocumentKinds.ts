import { computed, reactive, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'

import type { DocumentTypeTag } from '@/components/DocumentTypeTags.vue'
import type { Evidence, IntakeCountry } from '@/data'
import { PROOF_STEP, reviewDocumentTypes, type DocumentType } from '@/lib/documentTypes'
import { isUploadedDocument } from '@/lib/reviewDocument'

/** The detail the mock keeps an upload's kind under (the backend's DocumentCategory; backend ask). */
const KIND_DETAIL = 'documentKind'

/** The detail that marks the copy of the signatory's ID, which has its own upload slot in the wizard (backend ask). */
const ID_COPY_DETAIL = 'idCopy'

const isIdCopy = (evidence: Evidence) => (evidence.details as Record<string, unknown> | undefined)?.[ID_COPY_DETAIL] === true

/**
 * The kind of every uploaded document of one request, as the review sorts them: what each file IS, which decides the
 * review step it counts as evidence for. Step 0 asks for one per document before steps 1 to 3 open.
 *
 * MOCK DESIGN: the kind is read from the evidence's details and changed here, for this visit only. The service stores
 * no kind per document yet (backend ask: a DocumentCategory per DocumentEvidence, and a write to change it).
 */
export function useDocumentKinds(documents: Ref<readonly Evidence[]>, country: Ref<IntakeCountry | undefined>) {
  const { t } = useI18n()

  const types = computed<readonly DocumentType[]>(() => reviewDocumentTypes(country.value ?? 'NL'))
  const options = computed<DocumentTypeTag[]>(() =>
    types.value.map((type) => ({
      id: type.id,
      label: t(`applicant.apply.verification.document.tagging.types.${type.key}`),
      tone: type.tone,
      icon: type.icon,
    })),
  )

  /** Kinds changed in this visit, by evidence id; `null` takes a kind away. */
  const changed = reactive(new Map<string, string | null>())

  /**
   * The documents the panel lists, each with a kind: every current upload, the register's own extract, the signed terms, the power of
   * attorney and the ID copy excepted (those two have their own slot in the wizard, so what they are is already known).
   */
  const listed = computed(() =>
    documents.value.filter(
      (evidence) => isUploadedDocument(evidence) && evidence.type !== 'Mandate' && !isIdCopy(evidence) && !evidence.supersededAt,
    ),
  )
  /** The listed documents that still count: a rejected or expired one stays in the panel, marked, but proves nothing. */
  const sortable = computed(() =>
    listed.value.filter((evidence) => evidence.validationStatus !== 'Rejected' && evidence.validationStatus !== 'Expired'),
  )

  function kindOf(evidence: Evidence): string | undefined {
    const id = evidence.id ?? ''
    if (changed.has(id)) return changed.get(id) ?? undefined
    const own = (evidence.details as Record<string, unknown> | undefined)?.[KIND_DETAIL]
    return typeof own === 'string' ? own : undefined
  }

  function setKind(evidence: Evidence, kind: string | undefined) {
    changed.set(evidence.id ?? '', kind ?? null)
  }

  const typeOf = (kind: string | undefined) => types.value.find((type) => type.id === kind)
  const labelOf = (kind: string | undefined) => options.value.find((option) => option.id === kind)?.label ?? ''

  /** The review steps a document counts for, by its kind: none without one. */
  function stepsOf(evidence: Evidence): (1 | 2 | 3)[] {
    return [...new Set((typeOf(kindOf(evidence))?.proves ?? []).map((proof) => PROOF_STEP[proof]))].sort()
  }

  /** Names changed in this visit, by evidence id (mock design; backend ask: a write to rename a document). */
  const names = reactive(new Map<string, string>())
  const nameOf = (evidence: Evidence) => names.get(evidence.id ?? '')
  function rename(evidence: Evidence, name: string) {
    names.set(evidence.id ?? '', name)
  }

  /**
   * The administrator's note on a document tagged "Other" (say, one PDF that holds every document), by evidence id; it
   * shows as the tag's tooltip. Mock design, for this visit only (backend ask: a note per document).
   */
  const notes = reactive(new Map<string, string>())
  const noteOf = (evidence: Evidence) => notes.get(evidence.id ?? '')
  function setNote(evidence: Evidence, note: string) {
    if (note.trim()) notes.set(evidence.id ?? '', note.trim())
    else notes.delete(evidence.id ?? '')
  }

  /** The copy of the signatory's ID, from its own slot in the wizard. */
  const idCopy = computed(() => documents.value.find((evidence) => isIdCopy(evidence) && !evidence.supersededAt))

  const untagged = computed(() => sortable.value.filter((evidence) => !kindOf(evidence)))

  /** Step 0 is done once every document has a kind. A document that loses its kind, or a new upload, opens it again. */
  const sorted = computed(() => untagged.value.length === 0)

  return { types, options, listed, sortable, idCopy, untagged, kindOf, setKind, labelOf, stepsOf, sorted, nameOf, rename, noteOf, setNote }
}

export type DocumentKinds = ReturnType<typeof useDocumentKinds>
