<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ActionNotice from '@/components/ActionNotice.vue'
import AddressAutocomplete from '@/components/AddressAutocomplete.vue'
import ControlButton from '@/components/ControlButton.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import DataCard, { type DataCardRow } from '@/components/DataCard.vue'
import DetailsCard, { type DetailsCardRow } from '@/components/DetailsCard.vue'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import FormField from '@/components/FormField.vue'
import ParticipantSuspendedBanner from '@/components/ParticipantSuspendedBanner.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import SectionCard from '@/components/SectionCard.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import SourceHead from '@/components/SourceHead.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import StatusChip from '@/components/StatusChip.vue'
import { useDocumentPreview } from '@/composables/useDocumentPreview'
import { hasParticipantAdminRights, onboardingDataSource } from '@/data'
import type { Evidence, ParticipantProfile, UserRole } from '@/data'
import type { Address } from '@/lib/addressSearch'
import { formatDate, regionName, shortId } from '@/lib/format'
import { registerLogo } from '@/lib/registerLogo'
import { FIELD_CONTROL } from '@/lib/formField'
import { ADDRESS_FIELD_MAX_LENGTH, HOUSE_NUMBER_MAX_LENGTH, LEGAL_NAME_MAX_LENGTH, POSTAL_CODE_MAX_LENGTH } from '@/lib/validationLimits'
import type { ReviewTone } from '@/lib/reviewTone'
import { useParticipantsStore } from '@/stores/participants'
import {
  attentionCount,
  documentRows,
  evidenceRows,
  hasDocument,
  identifierRows,
  oldestEvidenceDate,
} from '@/views/participant/profileRows'
import { validatePostalCode } from '@/views/applicant/wizard/wizardForm'

/**
 * The organisation page, with the same section and document cards as the admin detail page. A participant admin
 * or signatory changes the address, website and trading name right in the company card; everything else is locked.
 */
const props = defineProps<{ participantId?: string }>()
const { t, te, locale } = useI18n()
const participants = useParticipantsStore()

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error'
const status = ref<LoadStatus>('loading')
const profile = ref<ParticipantProfile | undefined>()

async function load(participantId: string | undefined) {
  if (!participantId) {
    status.value = 'not-found'
    profile.value = undefined
    return
  }
  status.value = 'loading'
  try {
    const [found, listed, asks] = await Promise.all([
      onboardingDataSource.getParticipantProfile(participantId),
      onboardingDataSource.listMyParticipantUsers(participantId).catch(() => undefined),
      onboardingDataSource.getParticipantDetailAsks(participantId).catch(() => undefined),
    ])
    profile.value = found
    viewerRoles.value = listed?.users.find((user) => user.id === listed.viewerId)?.roles ?? []
    tradingName.value = asks?.tradeName ?? ''
    registerAddress.value = found?.legalEntity ? addressOf(found.legalEntity) : null
    resetForm()
    status.value = found ? 'ready' : 'not-found'
  } catch {
    status.value = 'error'
  }
}
watch(() => props.participantId, load, { immediate: true })

const evidence = computed(() => (profile.value ? evidenceRows(t, te, profile.value) : []))
const attention = computed(() => (profile.value ? attentionCount(profile.value) : 0))
const oldestDate = computed(() => oldestEvidenceDate(evidence.value))
const countryCode = computed(() => profile.value?.legalEntity?.countryCode)

// --- company details: locked rows, and the fields a participant admin or signatory may change ---------------------------------

const viewerRoles = ref<readonly UserRole[]>([])
/** Only a participant admin or signatory of an active participant edits; everyone else reads the same card as text. */
const canEdit = computed(() => hasParticipantAdminRights(viewerRoles.value) && !participants.isSuspended(props.participantId))

/** The trading name given at onboarding (a backend ask, read with the admin detail's asks); a save keeps it on the page. */
const tradingName = ref('')
/**
 * The address the register returned at admission. Only this address carries the register's logo: one the participant
 * changed is their own, not register evidence.
 *
 * @implNote backend ask: the profile read sends only the current address, so the page takes the one it loaded.
 */
const registerAddress = ref<Address | null>(null)
function addressOf(org: { street?: string | null; houseNumber?: string | null; addition?: string | null; postalCode?: string | null; city?: string | null }): Address {
  return { street: org.street ?? '', houseNumber: org.houseNumber ?? '', addition: org.addition ?? '', postalCode: org.postalCode ?? '', city: org.city ?? '' }
}
type EditableField = 'tradingName' | 'street' | 'houseNumber' | 'addition' | 'postalCode' | 'city' | 'website'
const REQUIRED: readonly EditableField[] = ['street', 'houseNumber', 'postalCode', 'city']
function savedValues(): Record<EditableField, string> {
  const org = profile.value?.legalEntity
  return {
    tradingName: tradingName.value,
    street: org?.street ?? '',
    houseNumber: org?.houseNumber ?? '',
    addition: org?.addition ?? '',
    postalCode: org?.postalCode ?? '',
    city: org?.city ?? '',
    website: org?.website ?? '',
  }
}
const form = reactive(savedValues())
const errors = reactive<Partial<Record<EditableField, string>>>({})
const saving = ref(false)
const dirty = computed(() => {
  const saved = savedValues()
  return (Object.keys(saved) as EditableField[]).some((key) => form[key].trim() !== saved[key])
})
function resetForm() {
  Object.assign(form, savedValues())
  for (const key of Object.keys(errors) as EditableField[]) delete errors[key]
  manualAddress.value = false
}

/** As in the wizard: the five address parts as one address, for the one address search field. */
const ADDRESS_PARTS = ['street', 'houseNumber', 'addition', 'postalCode', 'city'] as const
const address = computed<Address>({
  get: () => ({ street: form.street, houseNumber: form.houseNumber, addition: form.addition, postalCode: form.postalCode, city: form.city }),
  set: (value) => {
    for (const part of ADDRESS_PARTS) form[part] = value[part]
  },
})
const registerName = computed(() => (countryCode.value === 'BE' ? 'KBO' : 'KvK'))
/** The separate address fields open when the search finds nothing or typed text is left unpicked, and close on a pick. */
const manualAddress = ref(false)
/** Whether the last search found addresses: the message then asks to pick one, instead of saying there is none. */
const addressFound = ref(true)
function onAddressSearched(count: number) {
  addressFound.value = count > 0
  if (count === 0) manualAddress.value = true
}
function onAddressPicked() {
  manualAddress.value = false
  for (const part of ADDRESS_PARTS) delete errors[part]
}
/** One message on the search field covers the required parts; with the separate fields open, each carries its own. */
const addressError = computed(() =>
  manualAddress.value
    ? t(`applicant.apply.yourDetails.addressSearch.${addressFound.value ? 'notPicked' : 'notFound'}`)
    : REQUIRED.map((field) => errors[field]).find(Boolean),
)

/** As in the wizard: an error goes while the field is being fixed, so the buttons below do not jump on blur. */
function clearError(field: EditableField) {
  delete errors[field]
}

/** The onboarding checks: the address fields are required and the postcode has its country's shape. */
function check(field: EditableField): boolean {
  delete errors[field]
  const value = form[field].trim()
  if (REQUIRED.includes(field) && !value) errors[field] = t('common.errors.fieldRequired')
  else if (field === 'postalCode') {
    const result = validatePostalCode(value, countryCode.value ?? '')
    if (!result.valid) errors[field] = t('common.errors.postalCodePattern', { example: result.example ?? '' })
  }
  return !errors[field]
}

async function save() {
  const valid = REQUIRED.map(check).every(Boolean)
  if (!valid || !profile.value?.legalEntity) return
  saving.value = true
  try {
    // While the save endpoint is pending, the mock applies the change at once, as the real save will, with no approval step.
    await new Promise((resolve) => setTimeout(resolve, 600))
    const trimmed = (key: EditableField) => form[key].trim()
    tradingName.value = trimmed('tradingName')
    Object.assign(profile.value.legalEntity, {
      street: trimmed('street'),
      houseNumber: trimmed('houseNumber'),
      addition: trimmed('addition') || null,
      postalCode: trimmed('postalCode'),
      city: trimmed('city'),
      website: trimmed('website') || null,
    })
    resetForm()
    showNotice(t('participant.profile.edit.saved'), true)
  } catch {
    // The form keeps what was typed.
    showNotice(t('participant.profile.edit.failed'), false)
  } finally {
    saving.value = false
  }
}

const notice = ref<{ text: string; ok: boolean } | null>(null)
let noticeTimer: ReturnType<typeof setTimeout> | undefined
function showNotice(text: string, ok: boolean) {
  clearTimeout(noticeTimer)
  notice.value = { text, ok }
  noticeTimer = setTimeout(() => (notice.value = null), ok ? 2600 : 5000)
}
onUnmounted(() => clearTimeout(noticeTimer))

/** The locked rows; for a reader who may not edit, every company row as text. */
const companyRows = computed<DataCardRow[]>(() => {
  const org = profile.value?.legalEntity
  if (!org) return []
  const country = { label: t('participant.profile.fields.country'), value: org.countryCode ? regionName(org.countryCode, locale.value) : '—' }
  const legalName = { label: t('participant.profile.fields.legalName'), value: org.primaryLegalName || '—' }
  if (canEdit.value) return [legalName, country]
  const street = [org.street, org.houseNumber, org.addition].filter(Boolean).join(' ')
  return [
    legalName,
    { label: t('participant.profile.edit.tradingName'), value: tradingName.value || '—' },
    { label: t('participant.profile.fields.address'), value: [street, [org.postalCode, org.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—' },
    country,
    { label: t('participant.profile.fields.website'), value: org.website || '—' },
  ]
})
/** One card per contact, as the admin review shows the contact person: name, e-mail, phone. */
const contacts = computed(() => (profile.value?.contacts ?? []).map((contact, index) => ({
  key: `contact-${index}`,
  title: contact.contactType ? t(`participant.profile.contactType.${contact.contactType}`) : t('participant.profile.sections.people'),
  rows: [
    { label: t('details.representative.name'), value: contact.fullName || '—' },
    { label: t('details.representative.email'), value: contact.email || '—', breakAll: true },
    { label: t('details.representative.phone'), value: contact.phone || '—' },
  ] satisfies DetailsCardRow[],
})))
const identifiers = computed(() => identifierRows(t, profile.value?.identifiers ?? []))
const terms = computed(() => profile.value?.termsAndConditions)
const ATTRIBUTE_TONE: Record<string, ReviewTone> = { Verified: 'good', Pending: 'toReview', Rejected: 'rejected' }
function attributeStatus(validationStatus: string) {
  return { tone: ATTRIBUTE_TONE[validationStatus] ?? 'toReview', label: t(`participant.profile.identifierStatus.${validationStatus}`) }
}

/** Identification as the admin's registration card: the participant's id, each identifier with its check, the terms. */
const identificationRows = computed<DataCardRow[]>(() => {
  if (!profile.value) return []
  const rows: DataCardRow[] = [
    {
      label: t('participantDetail.registration.participantId'),
      value: shortId(profile.value.participantId),
      fullValue: profile.value.participantId,
      mono: true,
    },
  ]
  for (const identifier of identifiers.value) {
    rows.push({
      label: identifier.schemeName,
      value: identifier.value,
      status: identifier.validationStatus ? attributeStatus(identifier.validationStatus) : undefined,
    })
  }
  if (terms.value?.signedAt)
    rows.push({
      label: t('participantDetail.registration.terms'),
      value: t('participantDetail.registration.signedOn', { date: formatDate(terms.value.signedAt, locale.value) }),
    })
  return rows
})


/** Keep the existing document selection, including signature evidence without a stored file. */
const documents = computed(() => {
  if (!profile.value) return []
  const documentEvidence = [
    ...(profile.value.identifiers ?? []).flatMap((identifier) => (identifier.evidence ?? []).filter((item) => item.type === 'Mandate')),
    ...(terms.value?.evidence ?? []).filter((item) => item.type === 'TermsAndConditionsSignature'),
  ]
  return documentRows(t, te, profile.value).map((row, index) => ({ ...row, evidence: documentEvidence[index]! }))
})
const isTerms = (item: Evidence) => item.type === 'TermsAndConditionsSignature'
function documentMeta(item: (typeof documents.value)[number]) {
  const accepted = isTerms(item.evidence) && terms.value?.signedAt
    ? t('participant.profile.acceptedOn', { date: formatDate(terms.value.signedAt, locale.value) })
    : undefined
  const shared = item.sharedAt
    ? t('participant.profile.documentSharedOn', { date: formatDate(item.sharedAt, locale.value) })
    : undefined
  return [accepted, shared].filter(Boolean).join(' · ')
}
const {
  previewDocumentId,
  previewDocumentName,
  open: openDocumentPreview,
  close: closeDocumentPreview,
} = useDocumentPreview()
</script>

<template>
  <div data-testid="participant-profile" class="@container px-3 py-5 desktop:px-7 desktop:py-7 wide:px-10 wide:py-8">
    <div v-if="status === 'loading'" data-testid="participant-profile-loading" class="py-14 text-center text-body-sm text-ink-secondary">
      {{ t('participant.profile.loading') }}
    </div>
    <ServiceUnavailable v-else-if="status === 'error'" @retry="load(props.participantId)" />
    <div v-else-if="status === 'not-found'" data-testid="participant-profile-not-found" class="rounded-card border border-line bg-white px-6 py-8">
      <h1 class="text-modal-title font-semibold text-ink">{{ t('participant.profile.notFound.title') }}</h1>
      <p class="mt-2 max-w-prose text-body-sm leading-relaxed text-ink-secondary">{{ t('participant.profile.notFound.body') }}</p>
    </div>

    <template v-else-if="profile">
      <section data-testid="participant-profile-header" class="mb-5 flex flex-wrap items-start justify-between gap-4 rounded-card border border-line bg-white p-5">
        <div class="min-w-0">
          <h1 class="wrap-anywhere text-detail-title font-bold tracking-title text-ink">{{ profile.legalEntity?.primaryLegalName }}</h1>
          <p class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-body-sm text-ink-secondary">
            <span v-if="countryCode" class="inline-flex items-center gap-1.5">
              <CountryFlag :code="countryCode" decorative />{{ regionName(countryCode, locale) }}
            </span>
            <span v-if="countryCode && profile.admittedAt" aria-hidden="true">·</span>
            <span v-if="profile.admittedAt">{{ t('participant.profile.activeSince', { date: formatDate(profile.admittedAt, locale) }) }}</span>
          </p>
        </div>
        <StatusChip v-if="profile.status" :status="profile.status" size="large" data-testid="participant-status-chip" />
      </section>

      <ParticipantSuspendedBanner :participant-id="props.participantId ?? participants.soleParticipantId" />

      <StatusBanner
        v-if="attention"
        data-testid="participant-attention-banner"
        class="mb-5"
        tint="bg-status-review-soft"
        title-class="text-status-review"
        :title="attention === 1 ? t('participant.profile.attentionOne') : t('participant.profile.attentionMany', { count: attention })"
        :line="oldestDate ? t('participant.profile.verifiedOn', { date: formatDate(oldestDate, locale) }) : undefined"
      >
        <a href="#participant-identification" data-testid="participant-verification-link" class="font-medium text-status-review underline">
          {{ t('participant.profile.sections.identification') }} →
        </a>
      </StatusBanner>

      <div class="grid grid-cols-1 items-start gap-5 @4xl:grid-cols-2">
        <div class="flex min-w-0 flex-col gap-5">
          <!-- As on the admin detail: DataCard brings a top margin meant for a card under a label, so the pair moves
               up by it and keeps the column's 20px rhythm. -->
          <div class="-mt-2.5 flex flex-col gap-2.5">
            <DataCard :rows="companyRows" compact data-testid="participant-panel-basics">
              <template #head>
                <SourceHead :title="t('participant.profile.sections.company')" />
              </template>
              <template v-if="canEdit" #after>
                <p data-testid="participant-locked-line" class="text-hint text-ink-muted">{{ t('participant.profile.edit.locked') }}</p>
                <form data-testid="participant-company-form" class="mt-4 border-t border-line-soft pt-4" novalidate @submit.prevent="save">
                  <div class="grid grid-cols-2 gap-4">
                    <FormField :label="t('participant.profile.edit.tradingName')" optional class="col-span-2">
                      <input v-model="form.tradingName" data-testid="field-trading-name" type="text" :maxlength="LEGAL_NAME_MAX_LENGTH" :class="FIELD_CONTROL" />
                    </FormField>
                    <!-- The registered address, one search field as in the wizard: picking a match fills all five parts. -->
                    <FormField :label="t('applicant.apply.yourDetails.registeredAddress')" :error="addressError" error-testid="error-address" class="col-span-2">
                      <AddressAutocomplete
                        v-model="address"
                        :country="countryCode ?? 'NL'"
                        :label="t('applicant.apply.yourDetails.registeredAddress')"
                        testid="field-address"
                        required
                        :invalid="Boolean(addressError)"
                        :placeholder="t('applicant.apply.yourDetails.addressSearch.placeholder')"
                        :empty-message="t('applicant.apply.yourDetails.addressSearch.empty')"
                        :results-message="t('applicant.apply.yourDetails.addressSearch.results')"
                        :manual="manualAddress"
                        :offered="registerAddress"
                        :offered-source="registerName"
                        :offered-logo="registerLogo(countryCode)"
                        @blur="manualAddress || REQUIRED.forEach(check)"
                        @searched="onAddressSearched"
                        @unpicked="manualAddress = true"
                        @picked="onAddressPicked"
                      />
                    </FormField>
                    <!-- The address in separate fields, when it is not picked from the list. -->
                    <div v-if="manualAddress" data-testid="manual-address" class="col-span-2 grid grid-cols-2 gap-4">
                      <FormField :label="t('participant.profile.fields.street')" :error="errors.street" class="col-span-2">
                        <input v-model="form.street" data-testid="field-street" type="text" aria-required="true" :aria-invalid="errors.street ? 'true' : undefined" :maxlength="ADDRESS_FIELD_MAX_LENGTH" :class="FIELD_CONTROL" @blur="check('street')" @input="clearError('street')" />
                      </FormField>
                      <FormField :label="t('participant.profile.fields.houseNumber')" :error="errors.houseNumber">
                        <input v-model="form.houseNumber" data-testid="field-house-number" type="text" aria-required="true" :aria-invalid="errors.houseNumber ? 'true' : undefined" :maxlength="HOUSE_NUMBER_MAX_LENGTH" :class="FIELD_CONTROL" @blur="check('houseNumber')" @input="clearError('houseNumber')" />
                      </FormField>
                      <FormField :label="t('participant.profile.fields.addition')" optional>
                        <input v-model="form.addition" data-testid="field-addition" type="text" :maxlength="HOUSE_NUMBER_MAX_LENGTH" :class="FIELD_CONTROL" />
                      </FormField>
                      <FormField :label="t('participant.profile.fields.postalCode')" :error="errors.postalCode">
                        <input v-model="form.postalCode" data-testid="field-postal-code" type="text" aria-required="true" :aria-invalid="errors.postalCode ? 'true' : undefined" :maxlength="POSTAL_CODE_MAX_LENGTH" :class="FIELD_CONTROL" @blur="check('postalCode')" @input="clearError('postalCode')" />
                      </FormField>
                      <FormField :label="t('participant.profile.fields.city')" :error="errors.city">
                        <input v-model="form.city" data-testid="field-city" type="text" aria-required="true" :aria-invalid="errors.city ? 'true' : undefined" :maxlength="ADDRESS_FIELD_MAX_LENGTH" :class="FIELD_CONTROL" @blur="check('city')" @input="clearError('city')" />
                      </FormField>
                    </div>
                    <FormField :label="t('participant.profile.fields.website')" optional class="col-span-2">
                      <input v-model="form.website" data-testid="field-website" type="text" :maxlength="ADDRESS_FIELD_MAX_LENGTH" :class="FIELD_CONTROL" />
                    </FormField>
                  </div>
                  <!-- On a phone the two buttons share the row, half each. -->
                  <div class="mt-5 flex justify-end gap-2 max-desktop:*:flex-1">
                    <ControlButton size="md" data-testid="company-cancel" :disabled="!dirty || saving" @click="resetForm">{{ t('common.cancel') }}</ControlButton>
                    <ControlButton type="submit" variant="primary" size="md" data-testid="company-save" :disabled="!dirty || saving">
                      {{ saving ? t('common.saving') : t('common.save') }}
                    </ControlButton>
                  </div>
                </form>
              </template>
            </DataCard>

            <div id="participant-identification" tabindex="-1" class="scroll-mt-5 rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <DataCard :rows="identificationRows" compact data-testid="participant-panel-identifiers">
                <template #head>
                  <SourceHead :title="t('participant.profile.sections.identification')" />
                </template>
              </DataCard>
            </div>
          </div>

          <SectionCard v-if="contacts.length === 0" :title="t('participant.profile.sections.people')" data-testid="participant-panel-contacts">
            <p class="text-body-sm leading-relaxed text-ink-secondary">{{ t('participant.profile.empty.contacts') }}</p>
          </SectionCard>
          <template v-else>
            <DetailsCard
              v-for="contact in contacts"
              :key="contact.key"
              data-testid="participant-panel-contacts"
              :title="contact.title"
              :rows="contact.rows"
              compact
            />
          </template>
        </div>

        <SectionCard :title="t('participant.profile.sections.documents')" :count="documents.length ? String(documents.length) : undefined" data-testid="participant-panel-documents" class="min-w-0">
          <p v-if="!documents.length" class="text-body-sm text-ink-secondary">{{ t('participant.profile.empty.documents') }}</p>
          <div class="flex flex-col gap-3">
            <ReviewDocumentCard
              v-for="document in documents"
              :key="document.key"
              data-testid="document-row"
              :evidence="document.evidence"
              :meta="documentMeta(document)"
              :document-id="hasDocument(document) ? document.documentId : undefined"
              :file-name="hasDocument(document) ? document.name : undefined"
              @enlarge="openDocumentPreview(document)"
            />
          </div>
        </SectionCard>
      </div>
    </template>

    <div v-if="notice" class="pointer-events-none fixed inset-x-0 bottom-6 z-25 flex justify-center px-4">
      <ActionNotice class="max-w-full rounded-card bg-sidebar shadow-modal" :text="notice.text" :ok="notice.ok" />
    </div>

    <DocumentPreviewModal v-if="previewDocumentId" :document-id="previewDocumentId" :file-name="previewDocumentName" @close="closeDocumentPreview" />
  </div>
</template>
