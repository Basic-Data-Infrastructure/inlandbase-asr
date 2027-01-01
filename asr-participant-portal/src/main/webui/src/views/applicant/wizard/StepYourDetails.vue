<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch, type ComponentPublicInstance } from 'vue'
import { useI18n } from 'vue-i18n'
import AddressAutocomplete from '@/components/AddressAutocomplete.vue'
import ControlButton from '@/components/ControlButton.vue'
import FieldSelect from '@/components/FieldSelect.vue'
import FormField from '@/components/FormField.vue'
import ImportStateIcon from '@/components/ImportStateIcon.vue'
import VerificationDocuments from '@/components/VerificationDocuments.vue'
import type { Evidence, IntakeCountry } from '@/data'
import { useToasts } from '@/composables/useToasts'

import { useContactEmail } from './useContactEmail'
import { createVerificationDraft, type VerificationDraft } from './verificationDraft'
import { BLOCKING_LOOKUP_STATES, useRegisterLookup } from './useRegisterLookup'

import {
  anyStep1FieldExceedsCap,
  getFieldLengthCapError,
  REQUIRED_STEP1_FIELDS,
  type RequiredStep1Field,
  validatePostalCode,
  type WizardForm,
} from './wizardForm'
import { idFieldFormatError, type IdFieldConfig } from '@/lib/registrationCountries'
import { FIELD_CONTROL, FIELD_READONLY } from '@/lib/formField'
import type { Address } from '@/lib/addressSearch'
import { registerLogo } from '@/lib/registerLogo'
import {
  ADDRESS_FIELD_MAX_LENGTH,
  APPLICANT_NAME_MAX_LENGTH,
  HOUSE_NUMBER_MAX_LENGTH,
  LEGAL_NAME_MAX_LENGTH,
  POSTAL_CODE_MAX_LENGTH,
} from '@/lib/validationLimits'

/**
 * Wizard Step 1 "Your details" (COMP-260, rewired COMP-289; address split into
 * discrete fields by COMP-425). Captures everything the per-country edit PUT can
 * carry — legal organisation name, the registered address as five discrete
 * fields (street, house number, optional addition, postal code, city), the
 * authorised representative's name, and the representative's role and phone
 * (both optional, stored since COMP-525). The country is fixed at intake and
 * read-only. The register identifier is one field: while the request is
 * Created or InProgress it is the country's national-format input(s), seeded
 * with the stored identifier, required and validated at entry (D3/D8,
 * COMP-287/289); from submit onward it is read-only.
 */
const form = defineModel<WizardForm>('form', { required: true })

const props = defineProps<{
  registryId: string
  country: string
  countryCode: string
  saving: boolean
  /** The country's identifier field config; empty unless the request is editable. */
  idFields: readonly IdFieldConfig[]
  /** Whether the register identifier may be changed here (Created or InProgress). */
  identifierEditable: boolean
  /** The documents on file, shared with every step that lists them. */
  documents?: Evidence[]
  /** The identifier a document is uploaded against; the drop card disables without it. */
  identifierId?: string
  /** The invited signatory checks the organisation only; the requestor's own details are not theirs to see or change. */
  asSignatory?: boolean
}>()

const emit = defineEmits<{ cancel: []; next: []; upload: [file: File] }>()

/** The document types and removals, shared with the other steps through the wizard. */
const verificationDraft = defineModel<VerificationDraft>('verificationDraft', { default: createVerificationDraft })

const { t } = useI18n()

const contactEmail = useContactEmail()

/**
 * Whether the applicant has tried to move past this step or save it (COMP-908);
 * used to hide the required summary on the very first landing (addressing the
 * user complaint about an immediate "red list") while keeping it visible once
 * they have interacted with the actions.
 */
const interacted = ref(false)

/**
 * The fields the register refuses to accept empty, surfaced here so the applicant
 * is told at entry rather than by a refusal further along: legalName and
 * representativeName are `@NotBlank` on the per-country edit contract, and
 * street/houseNumber/postalCode/city together are the `submitObs = BLOCKS`
 * `address.line1-present` admission check (COMP-425: the address split into
 * discrete fields). `addition` stays optional. Role and phone are absent on
 * purpose — the register cannot store them at all.
 */
type RequiredField = RequiredStep1Field

/** The one national-format field NL and BE use for their number. */
const lookupIdField = computed(() => props.idFields[0])
/**
 * The register lookup (NL KvK, BE KBO). While it runs or once it found the number, the registry legal name comes
 * from the register, so it is no field to fill in; only when the register is down does the applicant type it.
 */
const lookup = useRegisterLookup(
  form,
  () => props.countryCode,
  () => (lookupIdField.value ? (form.value.identifier[lookupIdField.value.name] ?? '') : ''),
)
const lookupState = lookup.state
const tradingName = lookup.tradingName
const lookupOn = computed(() => lookupState.value !== 'off')
const lookupBlocked = computed(() => BLOCKING_LOOKUP_STATES.includes(lookupState.value))
const registerName = computed(() => (props.countryCode === 'BE' ? 'KBO' : 'KvK'))
/** Whether the applicant can change the number here and have it checked again (until the request is submitted). */
const numberEditable = computed(() => Boolean(lookupIdField.value) && props.identifierEditable)
/** Whether the identifier's parts each take a cell of the form's grid (Germany's court, type and number). */
const identifierSplit = computed(() => props.identifierEditable && props.idFields.length > 1)
/**
 * The parts in the order they sit in the grid. Split, the number takes the cell next to the name and the court
 * goes below it, after the type: number | type | court, so name and number read as one row.
 */
const gridIdFields = computed(() => (identifierSplit.value ? [...props.idFields].reverse() : props.idFields))
/** The number as its register writes it: a Belgian enterprise number gets its dots (0478.123.490). */
const lookupNumber = computed(() => {
  const raw = lookupIdField.value ? form.value.identifier[lookupIdField.value.name] : props.registryId
  if (!raw) return '—'
  const belgian = /^(\d{4})(\d{3})(\d{3})$/.exec(raw)
  return registerName.value === 'KBO' && belgian ? belgian.slice(1).join('.') : raw
})
const lookupNumberLabel = computed(() =>
  lookupIdField.value ? t(lookupIdField.value.labelKey) : t('applicant.apply.yourDetails.registryId'),
)
const lookupError = computed(() =>
  lookupBlocked.value
    ? t(`applicant.apply.yourDetails.lookup.${lookupState.value}`, { register: registerName.value })
    : null,
)
/** Under the number: checked (green), or the register is down and the number is unchecked (orange). */
const lookupHint = computed(() =>
  lookupState.value === 'found'
    ? t('applicant.apply.yourDetails.lookup.found', { register: registerName.value })
    : lookupState.value === 'unavailable'
      ? t('applicant.apply.yourDetails.lookup.unavailable', { register: registerName.value })
      : undefined,
)
const lookupHintTone = computed(() => (lookupState.value === 'unavailable' ? 'warning' : 'positive'))
/** The number field's tint: green once the register knows it, orange while the register is down. */
const numberTone = computed(() =>
  lookupState.value === 'found' ? 'positive' : lookupState.value === 'unavailable' ? 'warning' : undefined,
)
/** The green tint of a value the register returned, or the skeleton while it is being asked. */
const foundTone = computed(() =>
  lookupState.value === 'found' ? 'positive' : lookupState.value === 'checking' ? 'loading' : undefined,
)
/** The five address parts as one address, for the one address field. */
const address = computed<Address>({
  get: () => ({
    street: form.value.street,
    houseNumber: form.value.houseNumber,
    addition: form.value.addition,
    postalCode: form.value.postalCode,
    city: form.value.city,
  }),
  set: (value) => Object.assign(form.value, value),
})
/** The address field's parts that are required; one message on the field covers them all. */
const ADDRESS_REQUIRED = ['street', 'houseNumber', 'postalCode', 'city'] as const
/**
 * The separate address fields, for an address that is not in the list. They open when a search finds nothing or
 * when typed text is left unpicked, and close when an address is picked from the list. Then each field carries its own message.
 */
const manualAddress = ref(false)
/** Whether the last search found addresses: the message then asks to pick one, instead of saying there is none. */
const addressFound = ref(true)
function onAddressSearched(count: number): void {
  addressFound.value = count > 0
  if (count === 0) manualAddress.value = true
}
const addressError = computed(() =>
  manualAddress.value ? undefined : ADDRESS_REQUIRED.map((field) => requiredErrors[field]).find(Boolean),
)
/** Under the search field while the separate fields are open: why they opened. */
const manualAddressReason = computed(() =>
  manualAddress.value
    ? t(`applicant.apply.yourDetails.addressSearch.${addressFound.value ? 'notPicked' : 'notFound'}`)
    : undefined,
)
/** Whether the optional addition is longer than the register accepts. */
const additionTooLong = computed(() => form.value.addition.trim().length > HOUSE_NUMBER_MAX_LENGTH)
function registerAddressInput(el: unknown): void {
  if (manualAddress.value) return
  const input = el instanceof HTMLElement ? el.querySelector('input') : null
  for (const field of ADDRESS_REQUIRED) registerInput(field, input)
}
function validateAddress(): void {
  for (const field of ADDRESS_REQUIRED) validateField(field)
}
function onAddressChange(): void {
  if (interacted.value || addressError.value) validateAddress()
}
/** The register's address, offered in the address field when the applicant's own address differs from it. */
const offeredAddress = computed<Address | null>(() => {
  const record = lookup.record.value
  if (lookupState.value !== 'found' || !record) return null
  return {
    street: record.street,
    houseNumber: record.houseNumber,
    addition: record.addition,
    postalCode: record.postalCode,
    city: record.city,
  }
})
const lookupStatusEl = ref<HTMLElement | null>(null)
/** Where the address field moves to inside the register card, once that card is on the page. */
const registerAddressSlot = ref<HTMLElement | null>(null)

/**
 * The organisation's documents are asked for only when the register cannot vouch for it: a country without a
 * register lookup (Germany), or a register that is down. A number the register found needs none; a number it
 * refused blocks Next, so a document would not help there either.
 */
const documentsAsked = computed(() => !lookupOn.value || lookupState.value === 'unavailable')
/** Once asked for, the card stays while it holds a document, even when the register answers after all. */
const documentsShown = ref(documentsAsked.value)
watch(documentsAsked, (asked) => {
  if (asked) documentsShown.value = true
})
const needsDocuments = computed(
  () => documentsAsked.value || (documentsShown.value && (props.documents?.length ?? 0) > 0),
)

/**
 * While the register is asked, the dark pill at the bottom says so; the same pill then turns into the answer: a
 * tick when the number is found, a cross with a short reason otherwise. The full message stays on the field. The
 * pill belongs to Step 1: it goes when the applicant moves on or leaves.
 */
const toasts = useToasts()
let lookupToast: number | null = null
// Step 2 asks for the register extract only when the register did not confirm the organisation here.
watch(
  lookupState,
  (state) => {
    if (state === 'found') verificationDraft.value.registerVouched = true
    else if (state === 'unavailable' || state === 'off') verificationDraft.value.registerVouched = false
  },
  { immediate: true },
)
watch(lookupState, (state) => {
  if (state === 'unchecked') {
    dismissLookupToast()
    return
  }
  if (state === 'checking') {
    lookupToast = toasts.push(t('applicant.apply.yourDetails.lookup.checking', { register: registerName.value }), 'loading')
    return
  }
  if (lookupToast === null) return
  const register = { register: registerName.value }
  if (state === 'found') {
    toasts.update(lookupToast, t('applicant.apply.yourDetails.lookup.found', register), 'success')
  } else if (state !== 'off') {
    toasts.update(lookupToast, t(`applicant.apply.yourDetails.lookup.toast.${state}`, register), 'error')
  }
})
function dismissLookupToast(): void {
  if (lookupToast !== null) toasts.dismiss(lookupToast)
  lookupToast = null
}
onBeforeUnmount(dismissLookupToast)

/**
 * "Controleren": asks the register about the number as it stands, after a correction or when the register was down.
 * An empty number is not asked about; it gets the required message. The pill at the bottom says how it went.
 */
async function checkNumber(): Promise<void> {
  const field = lookupIdField.value
  if (!field || lookupState.value === 'checking') return
  const value = form.value.identifier[field.name] ?? ''
  if (value.trim() === '') {
    idErrors[field.name] = t('applicant.apply.yourDetails.requiredError')
    return
  }
  delete idErrors[field.name]
  dismissLookupToast()
  await lookup.check(!idFieldFormatError(field, value))
}

/** How many characters a whole number has, dots and spaces left out: 8 for a KvK number, 10 for a KBO number. */
const FULL_NUMBER_LENGTH: Record<string, number> = { NL: 8, BE: 10 }

/**
 * A changed number drops the register's old answer; it counts again once checked. Once it has its full length the
 * register is asked straight away (a number in the wrong format gets its message instead).
 */
function onNumberInput(): void {
  const field = lookupIdField.value
  if (!field) return
  delete idErrors[field.name]
  lookup.numberChanged()
  const value = (form.value.identifier[field.name] ?? '').replace(/[.\s]/g, '')
  if (value.length === FULL_NUMBER_LENGTH[props.countryCode]) void checkNumber()
}

/** Leaving a changed number that was not checked yet (too short to start on its own) asks the register about it. */
function onNumberBlur(): void {
  const field = lookupIdField.value
  if (!field || lookupState.value !== 'unchecked') return
  if ((form.value.identifier[field.name] ?? '').trim() !== '') void checkNumber()
}

/** The requestor's own fields, which the invited signatory does not see. */
const PERSON_FIELDS: readonly RequiredField[] = ['representativeName', 'representativePhone']

const REQUIRED_FIELDS = computed<readonly RequiredField[]>(() =>
  (lookupOn.value && lookupState.value !== 'unavailable'
    ? REQUIRED_STEP1_FIELDS.filter((field) => field !== 'legalName')
    : REQUIRED_STEP1_FIELDS
  ).filter((field) => !(props.asSignatory && PERSON_FIELDS.includes(field))),
)

/** Inline required and national-format messages for the editable identifier fields. */
const idErrors = reactive<Record<string, string>>({})

/** Inline "this is required" messages, keyed by field; absent means the field is fine. */
const requiredErrors = reactive<Partial<Record<RequiredField, string>>>({})

/** The rendered inputs, so a blocked Next can put the cursor on the first empty or invalid one. */
const inputs = new Map<string, HTMLElement>()

function registerInput(name: string, el: unknown): void {
  if (el instanceof HTMLElement) {
    inputs.set(name, el)
  }
}

/** A PrimeVue Select's focusable element is its inner combobox, not its root. */
function registerSelect(name: string, instance: unknown): void {
  const root = (instance as ComponentPublicInstance | null)?.$el
  registerInput(name, root instanceof HTMLElement ? root.querySelector('[role="combobox"]') : null)
}

/**
 * The element that comes first on the page, so focus follows the order the
 * applicant reads the form in rather than a list that can drift from the template.
 */
function firstInDocumentOrder(elements: HTMLElement[]): HTMLElement | undefined {
  return elements.reduce<HTMLElement | undefined>(
    (first, el) =>
      first && first.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING ? el : (first ?? el),
    undefined,
  )
}

/** Records (or clears) the required message for one field and reports whether it is filled. */
function validateField(field: RequiredField): boolean {
  const value = form.value[field].trim()

  // 1. Required check
  if (value === '') {
    requiredErrors[field] = t('applicant.apply.yourDetails.requiredError')
    return false
  }

  // 2. Length check (the phone number has no cap)
  const capError = field === 'representativePhone' ? null : getFieldLengthCapError(field, form.value[field])
  if (capError) {
    requiredErrors[field] = t(capError.errorKey, { max: capError.max })
    return false
  }

  // 3. Postal code pattern check
  if (field === 'postalCode') {
    const res = validatePostalCode(value, props.countryCode)
    if (!res.valid) {
      requiredErrors[field] = t('common.errors.postalCodePattern', { example: res.example ?? '' })
      return false
    }
  }

  delete requiredErrors[field]
  return true
}


/** Whether any field currently exceeds its backend cap (gates Save). */
const anyFieldExceedsCap = computed(() => anyStep1FieldExceedsCap(form.value))

/** Revalidates on input if the field currently carries an error or the form has been interacted with. */
function onFieldInput(field: RequiredField): void {
  if (interacted.value || requiredErrors[field]) {
    validateField(field)
  }
}

/**
 * "Next" advances only when Step 1 is fully completed and valid (TDR-CORE-0057).
 * When invalid, marks all fields, highlights errors inline, focuses the first
 * invalid input, and keeps the user on Step 1.
 */
function onNext(): void {
  if (!revealErrors()) return
  dismissLookupToast()
  emit('next')
}

/**
 * Marks every field, shows each error inline and focuses the first invalid
 * input; reports whether Step 1 is complete and valid. Exposed so a Submit
 * refused for an incomplete Step 1 can show why.
 */
function revealErrors(): boolean {
  interacted.value = true
  let allValid = true
  for (const field of REQUIRED_FIELDS.value) {
    if (!validateField(field)) {
      allValid = false
    }
  }
  for (const idField of props.idFields) {
    validateIdField(idField)
    if (idErrors[idField.name]) {
      allValid = false
    }
  }
  if (form.value.addition.trim().length > HOUSE_NUMBER_MAX_LENGTH) {
    allValid = false
  }

  // A number the register refuses, one not checked since it changed, or a lookup still running, keeps the applicant
  // on Step 1. An unchecked number is checked now, so its answer shows.
  if (lookupBlocked.value || lookupState.value === 'checking' || lookupState.value === 'unchecked') {
    const numberInput = lookupIdField.value ? inputs.get(lookupIdField.value.name) : undefined
    ;(numberInput?.isConnected ? numberInput : lookupStatusEl.value)?.focus()
    if (lookupState.value === 'unchecked') void checkNumber()
    return false
  }

  if (!allValid) {
    const isFieldInvalid = (name: string): boolean => {
      if (REQUIRED_FIELDS.value.includes(name as RequiredField)) {
        return Boolean(requiredErrors[name as RequiredField])
      }
      if (name === 'addition') {
        return form.value.addition.trim().length > HOUSE_NUMBER_MAX_LENGTH
      }
      return Boolean(idErrors[name])
    }
    firstInDocumentOrder(
      [...inputs].filter(([name, el]) => el.isConnected && isFieldInvalid(name)).map(([, el]) => el),
    )?.focus()
    return false
  }
  return true
}

defineExpose({ revealErrors })

/**
 * "Cancel" leaves the wizard but keeps what was typed: the parent saves the
 * Draft first. It persists an incomplete Draft on purpose (required fields are
 * not checked here), but never a field over the backend's cap — that PUT would
 * only bounce as a 400, so the caps are checked before emitting.
 */
function onCancelClick(): void {
  interacted.value = true
  if (anyFieldExceedsCap.value) {
    for (const field of REQUIRED_FIELDS.value) {
      validateField(field)
    }
    return
  }
  emit('cancel')
}

/**
 * Required, then the register form's entry-time format check (COMP-289 D8): an
 * emptied identifier is an error, never "keep the stored one".
 */
function validateIdField(field: IdFieldConfig): void {
  const value = form.value.identifier[field.name] ?? ''
  const key =
    value.trim() === ''
      ? 'applicant.apply.yourDetails.requiredError'
      : idFieldFormatError(field, value)
  if (key) idErrors[field.name] = t(key)
  else delete idErrors[field.name]
}

function onIdFieldInput(field: IdFieldConfig): void {
  if (interacted.value || idErrors[field.name]) {
    validateIdField(field)
  }
}
</script>

<template>
  <section data-testid="step-your-details">
    <!-- What the business register says about this number: the lookup's status and the registry legal name, never
         editable except when the register is down; then the address, filled from the register and editable. -->
    <div
      v-if="lookupOn"
      data-testid="register-lookup"
      :data-state="lookupState"
      class="mb-5 rounded-card border border-line bg-surface p-5 desktop:p-7"
    >
      <div class="mb-5 flex items-center justify-between gap-3">
        <h2 class="text-empty-title font-semibold tracking-[-0.01em] text-ink">
          {{ t('applicant.apply.yourDetails.lookup.heading') }}
        </h2>
        <!-- "Controleren": asks the register about the number as it stands, after a correction or when it was down. -->
        <ControlButton
          data-testid="register-lookup-check"
          class="shrink-0"
          :disabled="lookupState === 'checking' || !numberEditable"
          @click="checkNumber"
        >
          <span aria-hidden="true">↻</span>
          {{ t('applicant.apply.yourDetails.lookup.check') }}
        </ControlButton>
      </div>
      <!-- Dense: the trading name keeps the cell next to the address when the manual address fields open below it. -->
      <div class="grid grid-cols-1 gap-x-4 gap-y-4 desktop:grid-flow-row-dense desktop:grid-cols-2">
        <!-- The number, editable until submit: a correction clears the register's answer until "Controleren" in the
             card's header (or Enter) asks again. -->
        <FormField
          v-if="numberEditable && lookupIdField"
          :label="lookupNumberLabel"
          :error="lookupError ?? idErrors[lookupIdField.name]"
          :error-id="lookupError ? 'register-lookup-error' : undefined"
          :error-testid="lookupError ? 'error-register-lookup' : `error-${lookupIdField.name}`"
          :hint="lookupHint"
          :hint-tone="lookupHintTone"
        >
          <!-- While the register is asked, a spinner at the field's end. -->
          <div class="relative">
            <input
              :ref="(el) => registerInput(lookupIdField!.name, el)"
              v-model="form.identifier[lookupIdField.name]"
              :data-testid="`field-${lookupIdField.name}`"
              data-lookup-number
              :data-tone="numberTone"
              type="text"
              inputmode="numeric"
              aria-required="true"
              :aria-describedby="lookupError ? 'register-lookup-error' : undefined"
              :aria-invalid="lookupBlocked || idErrors[lookupIdField.name] ? 'true' : undefined"
              :aria-busy="lookupState === 'checking' ? 'true' : undefined"
              :readonly="lookupState === 'checking'"
              :class="[FIELD_CONTROL, 'pr-9']"
              @input="onNumberInput"
              @blur="onNumberBlur"
              @keydown.enter.prevent="checkNumber"
            />
            <ImportStateIcon
              v-if="lookupState === 'checking'"
              data-testid="register-lookup-spinner"
              state="RUNNING"
              class="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 stroke-ink-muted"
            />
          </div>
        </FormField>
        <FormField
          v-else
          :label="lookupNumberLabel"
          tag="div"
          :error="lookupError"
          error-id="register-lookup-error"
          error-testid="error-register-lookup"
          :hint="lookupHint"
          hint-tone="positive"
        >
          <div
            ref="lookupStatusEl"
            data-testid="register-lookup-number"
            :data-tone="lookupState === 'found' ? 'positive' : undefined"
            tabindex="-1"
            :aria-invalid="lookupBlocked ? 'true' : undefined"
            :aria-describedby="lookupBlocked ? 'register-lookup-error' : undefined"
            :class="[FIELD_READONLY, 'focus:outline-none']"
          >
            {{ lookupNumber }}
          </div>
        </FormField>

        <FormField
          v-if="lookupState === 'unavailable'"
          :label="t('applicant.apply.yourDetails.lookup.legalName')"
          :error="requiredErrors.legalName"
          error-testid="error-legal-name"
          :hint="t('applicant.apply.yourDetails.lookup.notChecked')"
          hint-tone="warning"
        >
          <input
            :ref="(el) => registerInput('legalName', el)"
            v-model="form.legalName"
            data-testid="field-legal-name"
            data-tone="warning"
            type="text"
            aria-required="true"
            :aria-invalid="requiredErrors.legalName ? 'true' : undefined"
            :maxlength="LEGAL_NAME_MAX_LENGTH"
            :class="FIELD_CONTROL"
            @blur="validateField('legalName')"
            @input="onFieldInput('legalName')"
          />
        </FormField>
        <FormField v-else :label="t('applicant.apply.yourDetails.lookup.legalName')" tag="div">
          <div data-testid="register-legal-name" :data-tone="foundTone" :class="FIELD_READONLY">
            <template v-if="lookupState === 'found'">{{ form.legalName }}</template>
          </div>
        </FormField>
        <div ref="registerAddressSlot" data-testid="register-address-slot" class="contents" />
      </div>
    </div>

    <!-- The organisation, without a register to ask (Germany). With one, the register card holds the organisation and
         this card is hidden, not removed: its grid is where the address teleports from. -->
    <div v-show="!lookupOn" class="mb-5 rounded-card border border-line bg-surface p-5 desktop:p-7">
      <h2 class="mb-5 text-empty-title font-semibold tracking-[-0.01em] text-ink">
        {{ t('applicant.apply.yourDetails.lookup.heading') }}
      </h2>

      <!-- Two columns on desktop. The country is not asked here: it was chosen at intake. Without the register lookup:
           name | identifier, then the address, then website. With it, all of these sit in the register card. -->
      <div class="grid grid-cols-1 gap-x-4 gap-y-4 desktop:grid-cols-2">

        <FormField
          v-if="!lookupOn"
          :label="t('applicant.apply.yourDetails.lookup.legalName')"
          :error="requiredErrors.legalName"
          error-testid="error-legal-name"
        >
          <input
            :ref="(el) => registerInput('legalName', el)"
            v-model="form.legalName"
            data-testid="field-legal-name"
            type="text"
            aria-required="true"
            :aria-invalid="requiredErrors.legalName ? 'true' : undefined"
            :maxlength="LEGAL_NAME_MAX_LENGTH"
            :class="FIELD_CONTROL"
            @blur="validateField('legalName')"
            @input="onFieldInput('legalName')"
          />
        </FormField>

        <!-- The register identifier, one field: the country's national-format
             input(s) until submit, re-minted and duplicate-guarded server-side
             (D3/COMP-287); read-only from submit onward. -->
        <!-- With several parts (Germany), each part is a field of its own in the form's grid: the register number
             sits next to the name, the type and court on the row below (see gridIdFields). -->
        <div
          v-if="!lookupOn"
          data-testid="field-registry-id"
          :data-editable="identifierEditable ? 'true' : 'false'"
          :class="identifierSplit ? 'contents' : 'flex min-w-0 flex-col gap-1.5 text-label font-medium text-ink'"
        >
          <span v-if="!identifierEditable">
            {{ t('applicant.apply.yourDetails.registryId') }}
          </span>
          <div v-if="identifierEditable" :class="identifierSplit ? 'contents' : 'flex flex-col gap-4 desktop:flex-row'">
            <FormField
              v-for="idField in gridIdFields"
              :key="idField.name"
              :label="t(idField.labelKey)"
              :error="idErrors[idField.name]"
              :error-testid="`error-${idField.name}`"
              class="desktop:flex-1"
            >
              <FieldSelect
                v-if="idField.richOptions?.length || idField.options"
                :ref="(instance) => registerSelect(idField.name, instance)"
                v-model="form.identifier[idField.name]"
                :options="idField.richOptions?.length ? idField.richOptions : (idField.options ?? [])"
                :label="t(idField.labelKey)"
                :testid="`field-${idField.name}`"
                required
                :invalid="Boolean(idErrors[idField.name])"
                @change="onIdFieldInput(idField)"
              />
              <input
                v-else
                :ref="(el) => registerInput(idField.name, el)"
                v-model="form.identifier[idField.name]"
                :data-testid="`field-${idField.name}`"
                type="text"
                aria-required="true"
                :aria-invalid="idErrors[idField.name] ? 'true' : undefined"
                :class="FIELD_CONTROL"
                @blur="validateIdField(idField)"
                @input="onIdFieldInput(idField)"
              />
            </FormField>
          </div>
          <div v-else data-testid="registry-id-readonly" :class="FIELD_READONLY">
            {{ registryId || '—' }}
          </div>
        </div>

        <!-- With a register to ask, the address, trading name and website sit in the register card, under the number
             and name; without one (Germany), here in the form. One address field either way: what the register
             returned, which the applicant can still change, or typed in when there is nothing to fill it. -->
        <Teleport :to="registerAddressSlot" :disabled="!lookupOn || !registerAddressSlot">
        <!-- The registered office address, one field: typing a postcode and house number, or a street, lists
             matching addresses; picking one fills street, house number, addition, postcode and city at once. -->
        <FormField
          :label="t('applicant.apply.yourDetails.registeredAddress')"
          :error="addressError ?? manualAddressReason"
          error-testid="error-address"
        >
          <div :ref="registerAddressInput" class="contents">
            <AddressAutocomplete
              v-model="address"
              :country="countryCode"
              :label="t('applicant.apply.yourDetails.registeredAddress')"
              testid="field-address"
              required
              :invalid="Boolean(addressError ?? manualAddressReason)"
              :readonly="lookupState === 'checking'"
              :placeholder="t('applicant.apply.yourDetails.addressSearch.placeholder')"
              :empty-message="t('applicant.apply.yourDetails.addressSearch.empty')"
              :results-message="t('applicant.apply.yourDetails.addressSearch.results')"
              :manual="manualAddress"
              :offered="offeredAddress"
              :offered-source="registerName"
              :offered-logo="registerLogo(countryCode)"
              @blur="manualAddress || validateAddress()"
              @change="onAddressChange"
              @searched="onAddressSearched"
              @unpicked="manualAddress = true"
              @picked="manualAddress = false"
            />
          </div>
        </FormField>

        <!-- The address in separate fields, when it is not picked from the list: street | house number + addition,
             postcode | city. Street, house number, postcode and city are required, the addition is optional. -->
        <div v-if="manualAddress" data-testid="manual-address" class="grid grid-cols-1 gap-x-4 gap-y-4 desktop:col-span-2 desktop:grid-cols-2">
          <FormField
            :label="t('applicant.apply.yourDetails.street')"
            :error="requiredErrors.street"
            error-testid="error-street"
          >
            <input
              :ref="(el) => registerInput('street', el)"
              v-model="form.street"
              data-testid="field-street"
              type="text"
              aria-required="true"
              :aria-invalid="requiredErrors.street ? 'true' : undefined"
              :maxlength="ADDRESS_FIELD_MAX_LENGTH"
              :class="FIELD_CONTROL"
              @blur="validateField('street')"
              @input="onFieldInput('street')"
            />
          </FormField>

          <div class="grid grid-cols-2 gap-4">
            <FormField
              :label="t('applicant.apply.yourDetails.houseNumber')"
              :error="requiredErrors.houseNumber"
              error-testid="error-house-number"
            >
              <input
                :ref="(el) => registerInput('houseNumber', el)"
                v-model="form.houseNumber"
                data-testid="field-house-number"
                type="text"
                aria-required="true"
                :aria-invalid="requiredErrors.houseNumber ? 'true' : undefined"
                :maxlength="HOUSE_NUMBER_MAX_LENGTH"
                :class="FIELD_CONTROL"
                @blur="validateField('houseNumber')"
                @input="onFieldInput('houseNumber')"
              />
            </FormField>

            <FormField
              :label="t('applicant.apply.yourDetails.addition')"
              optional
              :error="additionTooLong ? t('common.errors.addressAdditionTooLong', { max: HOUSE_NUMBER_MAX_LENGTH }) : null"
              error-testid="error-addition"
            >
              <input
                :ref="(el) => registerInput('addition', el)"
                v-model="form.addition"
                data-testid="field-addition"
                type="text"
                :aria-invalid="additionTooLong ? 'true' : undefined"
                :maxlength="HOUSE_NUMBER_MAX_LENGTH"
                :class="FIELD_CONTROL"
              />
            </FormField>
          </div>

          <FormField
            :label="t('applicant.apply.yourDetails.postalCode')"
            :error="requiredErrors.postalCode"
            error-testid="error-postal-code"
          >
            <input
              :ref="(el) => registerInput('postalCode', el)"
              v-model="form.postalCode"
              data-testid="field-postal-code"
              type="text"
              aria-required="true"
              :aria-invalid="requiredErrors.postalCode ? 'true' : undefined"
              :maxlength="POSTAL_CODE_MAX_LENGTH"
              :class="FIELD_CONTROL"
              @blur="validateField('postalCode')"
              @input="onFieldInput('postalCode')"
            />
          </FormField>

          <FormField
            :label="t('applicant.apply.yourDetails.city')"
            :error="requiredErrors.city"
            error-testid="error-city"
          >
            <input
              :ref="(el) => registerInput('city', el)"
              v-model="form.city"
              data-testid="field-city"
              type="text"
              aria-required="true"
              :aria-invalid="requiredErrors.city ? 'true' : undefined"
              :maxlength="ADDRESS_FIELD_MAX_LENGTH"
              :class="FIELD_CONTROL"
              @blur="validateField('city')"
              @input="onFieldInput('city')"
            />
          </FormField>
        </div>

        <!-- The trading name, free text, never checked; next to the address. With a register, the name given at intake;
             in Germany typed here, next to the legal name, the same two names as NL and BE. -->
        <FormField :label="t('applicant.apply.yourDetails.lookup.tradingName')" optional>
          <input
            v-model="tradingName"
            data-testid="field-trading-name"
            type="text"
            :maxlength="LEGAL_NAME_MAX_LENGTH"
            :class="FIELD_CONTROL"
          />
        </FormField>

        <!-- The applicant's organisation website, optional, on a row of its own. -->
        <FormField :label="t('applicant.apply.yourDetails.website')" optional class="desktop:col-span-2">
          <input v-model="form.website" data-testid="field-website" type="text" :class="FIELD_CONTROL" />
        </FormField>
        </Teleport>
      </div>

    </div>

    <!-- The applicant's own details, a card of their own. The invited signatory only checks the organisation. -->
    <div v-if="!asSignatory" class="rounded-card border border-line bg-surface p-5 desktop:p-7">
      <h2 class="text-empty-title font-semibold tracking-[-0.01em] text-ink">
        {{ t('applicant.apply.yourDetails.sections.contact') }}
      </h2>
      <p class="mt-1 mb-5 text-hint leading-[1.45] text-ink-secondary">
        {{ t('applicant.apply.yourDetails.sections.contactHint') }}
      </p>

      <div class="grid grid-cols-1 gap-4 desktop:grid-cols-2">
        <!-- The signed-in address, shown as context: the account owns it, so it is not a field here. -->
        <FormField :label="t('applicant.apply.yourDetails.contactEmail')" tag="div">
          <div data-testid="field-contact-email" :class="FIELD_READONLY">
            {{ contactEmail || '—' }}
          </div>
        </FormField>

        <FormField
          :label="t('applicant.apply.yourDetails.representativeName')"
          :error="requiredErrors.representativeName"
          error-testid="error-representative-name"
        >
          <input
            :ref="(el) => registerInput('representativeName', el)"
            v-model="form.representativeName"
            data-testid="field-representative-name"
            type="text"
            aria-required="true"
            :aria-invalid="requiredErrors.representativeName ? 'true' : undefined"
            :maxlength="APPLICANT_NAME_MAX_LENGTH"
            :class="FIELD_CONTROL"
            @blur="validateField('representativeName')"
            @input="onFieldInput('representativeName')"
          />
        </FormField>

        <FormField :label="t('applicant.apply.yourDetails.representativeRole')" optional>
          <input
            v-model="form.representativeRole"
            data-testid="field-representative-role"
            type="text"
            :class="FIELD_CONTROL"
          />
        </FormField>

        <!-- Required: a participant must be easy to reach (designer decision, 2026-11-23). -->
        <FormField
          :label="t('applicant.apply.yourDetails.representativePhone')"
          :error="requiredErrors.representativePhone"
          error-testid="error-representative-phone"
        >
          <input
            :ref="(el) => registerInput('representativePhone', el)"
            v-model="form.representativePhone"
            data-testid="field-representative-phone"
            type="tel"
            autocomplete="tel"
            aria-required="true"
            :aria-invalid="requiredErrors.representativePhone ? 'true' : undefined"
            :class="FIELD_CONTROL"
            @blur="validateField('representativePhone')"
            @input="onFieldInput('representativePhone')"
          />
        </FormField>
      </div>

      <p class="mt-4 text-hint leading-[1.45] text-ink-secondary">
        {{ t('applicant.apply.yourDetails.contactNote') }}
      </p>
    </div>

    <!-- The organisation's documents stand in for a register that cannot vouch for it (none in Germany, or one that
         is down): the organisation is filled in first and proven here, after it. The same card as Step 2's document
         path, scoped to the organisation. -->
    <VerificationDocuments
      v-if="needsDocuments"
      v-model:verification-draft="verificationDraft"
      data-testid="organisation-documents"
      scope="organisation"
      class="mt-5"
      :documents="documents ?? []"
      :country="countryCode as IntakeCountry"
      :disabled="!identifierId || saving"
      @upload="(file: File) => emit('upload', file)"
    />

    <!-- Cancel left, Next step right, the autosave note below the row. -->
    <!-- A number the register refuses fades Next (aria-disabled, not disabled): a click still puts the cursor on the
         number, so the applicant sees why. -->
    <!-- The buttons keep focus where it is on mouse-down: leaving an empty field shows its error, which would push
         the button down between press and release and swallow the click. -->
    <div data-testid="wizard-bottom-bar" class="mt-6 flex flex-col gap-3">
      <div class="flex flex-col items-stretch justify-between gap-3 desktop:flex-row desktop:items-center">
        <ControlButton
          data-testid="wizard-cancel"
          :disabled="saving"
          variant="secondary"
          size="lg"
          class="w-full desktop:w-auto"
          @mousedown.prevent
          @click="onCancelClick()"
        >
          {{ t('applicant.apply.cancel') }}
        </ControlButton>
        <ControlButton
          data-testid="wizard-next"
          :disabled="saving"
          :aria-disabled="lookupBlocked || saving ? 'true' : undefined"
          variant="primary"
          size="lg"
          class="w-full desktop:w-auto"
          @mousedown.prevent
          @click="onNext()"
        >
          {{ t('applicant.apply.next') }}
        </ControlButton>
      </div>
      <p data-testid="wizard-autosave-note" class="text-[12.5px] text-ink-secondary">
        {{ t('applicant.apply.autosaveNote') }}
      </p>
    </div>
  </section>
</template>
