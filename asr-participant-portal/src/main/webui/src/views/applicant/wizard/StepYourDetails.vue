<script setup lang="ts">
import { computed, reactive, ref, type ComponentPublicInstance } from 'vue'
import { useI18n } from 'vue-i18n'
import Select from 'primevue/select'

import { useContactEmail } from './useContactEmail'

import {
  anyStep1FieldExceedsCap,
  getFieldLengthCapError,
  REQUIRED_STEP1_FIELDS,
  type RequiredStep1Field,
  validatePostalCode,
  type WizardForm,
} from './wizardForm'
import { idFieldFormatError, type IdFieldConfig } from '@/lib/registrationCountries'
import { FIELD_SELECT_PT } from '@/lib/fieldSelect'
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
}>()

const emit = defineEmits<{ cancel: []; next: [] }>()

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
const REQUIRED_FIELDS = REQUIRED_STEP1_FIELDS
type RequiredField = RequiredStep1Field

/**
 * The still-empty required fields, recomputed on every keystroke (COMP-674).
 * The per-field inline messages only appear once a field has been blurred or
 * Next pressed, so an untouched form — the registered address is empty on every
 * fresh Draft — used to look complete until Submit refused it. This names what
 * is outstanding from the moment the step renders. It gates nothing: navigation
 * stays free and completeness is still judged at submit.
 */
const outstandingRequired = computed(() =>
  REQUIRED_FIELDS.filter((field) => form.value[field].trim() === ''),
)

/** The still-empty identifier fields, listed in the same summary under their own labels. */
const outstandingIdFields = computed(() =>
  props.idFields.filter((field) => (form.value.identifier[field.name] ?? '').trim() === ''),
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

  // 2. Length check
  const capError = getFieldLengthCapError(field, form.value[field])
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
  if (revealErrors()) emit('next')
}

/**
 * Marks every field, shows each error inline and focuses the first invalid
 * input; reports whether Step 1 is complete and valid. Exposed so a Submit
 * refused for an incomplete Step 1 can show why.
 */
function revealErrors(): boolean {
  interacted.value = true
  let allValid = true
  for (const field of REQUIRED_FIELDS) {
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

  if (!allValid) {
    const isFieldInvalid = (name: string): boolean => {
      if (REQUIRED_FIELDS.includes(name as RequiredField)) {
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
    for (const field of REQUIRED_FIELDS) {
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
    <!-- What is still outstanding, visible after first interaction and never a navigation gate (COMP-674/908). -->
    <div
      v-if="interacted && outstandingRequired.length + outstandingIdFields.length > 0"
      data-testid="required-summary"
      role="status"
      class="mb-6 rounded-[12px] border border-status-rejected/30 bg-status-rejected-soft p-4 text-[13px] text-ink"
    >
      <span data-testid="required-summary-heading" class="font-medium">
        {{ t('applicant.apply.yourDetails.requiredSummary') }}
      </span>
      <ul class="mt-2 list-inside list-disc text-ink-secondary">
        <li v-for="field in outstandingRequired" :key="field" :data-testid="`required-summary-${field}`">
          {{ t(`applicant.apply.yourDetails.${field}`) }}
        </li>
        <li
          v-for="field in outstandingIdFields"
          :key="field.name"
          :data-testid="`required-summary-${field.name}`"
        >
          {{ t(field.labelKey) }}
        </li>
      </ul>
    </div>

    <div class="flex flex-col gap-4 rounded-[14px] border border-line bg-surface p-7">
      <h2 class="text-[17px] font-semibold tracking-[-0.01em] text-ink">
        {{ t('applicant.apply.yourDetails.sections.organisation') }}
      </h2>
      <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
        <span class="flex items-center justify-between">
          {{ t('applicant.apply.yourDetails.legalName') }}
          <span class="font-normal text-ink-secondary">{{
            t('applicant.apply.yourDetails.required')
          }}</span>
        </span>
        <input
          :ref="(el) => registerInput('legalName', el)"
          v-model="form.legalName"
          data-testid="field-legal-name"
          type="text"
          aria-required="true"
          :maxlength="LEGAL_NAME_MAX_LENGTH"
          class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
          @blur="validateField('legalName')"
          @input="onFieldInput('legalName')"
        />
        <span
          v-if="requiredErrors.legalName"
          data-testid="error-legal-name"
          class="text-[12px] font-medium text-status-rejected"
        >
          {{ requiredErrors.legalName }}
        </span>
      </label>

      <div class="grid grid-cols-1 gap-[14px] desktop:grid-cols-2">
        <div class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          {{ t('applicant.apply.yourDetails.country') }}
          <div
            data-testid="field-country"
            class="flex h-[42px] items-center rounded-[9px] border border-line bg-canvas px-3 text-[14px] text-ink-secondary"
          >
            {{ country || '—' }}
          </div>
        </div>

        <!-- The register identifier, one field: the country's national-format
             input(s) until submit, re-minted and duplicate-guarded server-side
             (D3/COMP-287); read-only from submit onward. -->
        <div
          data-testid="field-registry-id"
          :data-editable="identifierEditable ? 'true' : 'false'"
          class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink"
          :class="{ 'desktop:col-span-2': identifierEditable && idFields.length > 1 }"
        >
          <span v-if="!identifierEditable || idFields.length > 1" class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.registryId') }}
            <span v-if="identifierEditable" class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.required')
            }}</span>
          </span>
          <div v-if="identifierEditable" class="flex flex-col gap-[14px] desktop:flex-row">
            <label
              v-for="idField in idFields"
              :key="idField.name"
              class="flex flex-col gap-[6px] text-[12px] font-normal text-ink-secondary desktop:flex-1"
            >
              <span v-if="idFields.length === 1" class="flex items-center justify-between text-[12.5px] font-medium text-ink">
                {{ t(idField.labelKey) }}
                <span class="font-normal text-ink-secondary">{{ t('applicant.apply.yourDetails.required') }}</span>
              </span>
              <template v-else>{{ t(idField.labelKey) }}</template>
              <!-- DE register court: the filterable Select the register form
                   uses once the court options have loaded. As there, the test
                   id and aria wiring go on the inner combobox (`pt.label`), the
                   element that takes focus; on the root `div` a screen reader
                   never announces them. -->
              <Select
                v-if="idField.richOptions?.length"
                :ref="(instance) => registerSelect(idField.name, instance)"
                v-model="form.identifier[idField.name]"
                :options="[...idField.richOptions]"
                option-label="label"
                option-value="value"
                filter
                :pt="{
                  root: {
                    class:
                      'h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none',
                  },
                  label: {
                    class: FIELD_SELECT_PT.label,
                    'data-testid': `field-${idField.name}`,
                    'aria-required': 'true',
                  },
                  dropdown: { class: FIELD_SELECT_PT.dropdown },
                }"
                @change="onIdFieldInput(idField)"
              />
              <select
                v-else-if="idField.options"
                :ref="(el) => registerInput(idField.name, el)"
                v-model="form.identifier[idField.name]"
                :data-testid="`field-${idField.name}`"
                aria-required="true"
                class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
                @change="onIdFieldInput(idField)"
              >
                <option value="">—</option>
                <option v-for="option in idField.options" :key="option" :value="option">
                  {{ option }}
                </option>
              </select>
              <input
                v-else
                :ref="(el) => registerInput(idField.name, el)"
                v-model="form.identifier[idField.name]"
                :data-testid="`field-${idField.name}`"
                type="text"
                aria-required="true"
                class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
                @blur="validateIdField(idField)"
                @input="onIdFieldInput(idField)"
              />
              <span
                v-if="idErrors[idField.name]"
                :data-testid="`error-${idField.name}`"
                class="text-[12px] font-medium text-status-rejected"
              >
                {{ idErrors[idField.name] }}
              </span>
            </label>
          </div>
          <div
            v-else
            data-testid="registry-id-readonly"
            class="flex h-[42px] items-center rounded-[9px] border border-line bg-canvas px-3 text-[14px] text-ink-secondary"
          >
            {{ registryId || '—' }}
          </div>
        </div>
      </div>

      <!-- The registered office address, split into discrete fields (COMP-425): street, house number and city are
           required, addition is optional. -->
      <div class="grid grid-cols-1 gap-[14px] desktop:grid-cols-[2fr_1fr_1fr]">
        <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          <span class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.street') }}
            <span class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.required')
            }}</span>
          </span>
          <input
            :ref="(el) => registerInput('street', el)"
            v-model="form.street"
            data-testid="field-street"
            type="text"
            aria-required="true"
            :maxlength="ADDRESS_FIELD_MAX_LENGTH"
            class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
            @blur="validateField('street')"
            @input="onFieldInput('street')"
          />
          <span
            v-if="requiredErrors.street"
            data-testid="error-street"
            class="text-[12px] font-medium text-status-rejected"
          >
            {{ requiredErrors.street }}
          </span>
        </label>

        <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          <span class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.houseNumber') }}
            <span class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.required')
            }}</span>
          </span>
          <input
            :ref="(el) => registerInput('houseNumber', el)"
            v-model="form.houseNumber"
            data-testid="field-house-number"
            type="text"
            aria-required="true"
            :maxlength="HOUSE_NUMBER_MAX_LENGTH"
            class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
            @blur="validateField('houseNumber')"
            @input="onFieldInput('houseNumber')"
          />
          <span
            v-if="requiredErrors.houseNumber"
            data-testid="error-house-number"
            class="text-[12px] font-medium text-status-rejected"
          >
            {{ requiredErrors.houseNumber }}
          </span>
        </label>

        <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          <span class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.addition') }}
            <span class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.optional')
            }}</span>
          </span>
          <input
            :ref="(el) => registerInput('addition', el)"
            v-model="form.addition"
            data-testid="field-addition"
            type="text"
            :maxlength="HOUSE_NUMBER_MAX_LENGTH"
            class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
          />
          <span
            v-if="form.addition.trim().length > HOUSE_NUMBER_MAX_LENGTH"
            data-testid="error-addition"
            class="text-[12px] font-medium text-status-rejected"
          >
            {{
              t('common.errors.addressAdditionTooLong', {
                max: HOUSE_NUMBER_MAX_LENGTH,
              })
            }}
          </span>
        </label>
      </div>

      <div class="grid grid-cols-1 gap-[14px] desktop:grid-cols-2">
        <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          <span class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.postalCode') }}
            <span class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.required')
            }}</span>
          </span>
          <input
            :ref="(el) => registerInput('postalCode', el)"
            v-model="form.postalCode"
            data-testid="field-postal-code"
            type="text"
            aria-required="true"
            :maxlength="POSTAL_CODE_MAX_LENGTH"
            class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
            @blur="validateField('postalCode')"
            @input="onFieldInput('postalCode')"
          />
          <span
            v-if="requiredErrors.postalCode"
            data-testid="error-postal-code"
            class="text-[12px] font-medium text-status-rejected"
          >
            {{ requiredErrors.postalCode }}
          </span>
        </label>

        <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          <span class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.city') }}
            <span class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.required')
            }}</span>
          </span>
          <input
            :ref="(el) => registerInput('city', el)"
            v-model="form.city"
            data-testid="field-city"
            type="text"
            aria-required="true"
            :maxlength="ADDRESS_FIELD_MAX_LENGTH"
            class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
            @blur="validateField('city')"
            @input="onFieldInput('city')"
          />
          <span
            v-if="requiredErrors.city"
            data-testid="error-city"
            class="text-[12px] font-medium text-status-rejected"
          >
            {{ requiredErrors.city }}
          </span>
        </label>
      </div>

      <!-- The applicant's organisation website (COMP-988), optional. -->
      <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
        <span class="flex items-center justify-between">
          {{ t('applicant.apply.yourDetails.website') }}
          <span class="font-normal text-ink-secondary">{{
            t('applicant.apply.yourDetails.optional')
          }}</span>
        </span>
        <input
          v-model="form.website"
          data-testid="field-website"
          type="text"
          class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
        />
      </label>

      <div class="mt-4 flex flex-col gap-4 border-t border-line pt-6">
      <h2 class="text-[17px] font-semibold tracking-[-0.01em] text-ink">
        {{ t('applicant.apply.yourDetails.sections.contact') }}
      </h2>

      <!-- The signed-in address, shown as context: the account owns it, so it is not a field here. -->
      <div class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
        {{ t('applicant.apply.yourDetails.contactEmail') }}
        <div
          data-testid="field-contact-email"
          class="flex h-[42px] items-center rounded-[9px] border border-line bg-canvas px-3 text-[14px] text-ink-secondary"
        >
          {{ contactEmail || '—' }}
        </div>
      </div>

      <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
        <span class="flex items-center justify-between">
          {{ t('applicant.apply.yourDetails.representativeName') }}
          <span class="font-normal text-ink-secondary">{{
            t('applicant.apply.yourDetails.required')
          }}</span>
        </span>
        <input
          :ref="(el) => registerInput('representativeName', el)"
          v-model="form.representativeName"
          data-testid="field-representative-name"
          type="text"
          aria-required="true"
          :maxlength="APPLICANT_NAME_MAX_LENGTH"
          class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
          @blur="validateField('representativeName')"
          @input="onFieldInput('representativeName')"
        />
        <span
          v-if="requiredErrors.representativeName"
          data-testid="error-representative-name"
          class="text-[12px] font-medium text-status-rejected"
        >
          {{ requiredErrors.representativeName }}
        </span>
      </label>

      <div class="grid grid-cols-1 gap-[14px] desktop:grid-cols-2">
        <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          <span class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.representativeRole') }}
            <span class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.optional')
            }}</span>
          </span>
          <input
            v-model="form.representativeRole"
            data-testid="field-representative-role"
            type="text"
            class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
          />
        </label>
        <label class="flex flex-col gap-[6px] text-[12.5px] font-medium text-ink">
          <span class="flex items-center justify-between">
            {{ t('applicant.apply.yourDetails.representativePhone') }}
            <span class="font-normal text-ink-secondary">{{
              t('applicant.apply.yourDetails.optional')
            }}</span>
          </span>
          <input
            v-model="form.representativePhone"
            data-testid="field-representative-phone"
            type="text"
            class="h-[42px] rounded-[9px] border border-line-strong px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
          />
        </label>
      </div>

      <span class="text-[11.5px] leading-[1.45] text-ink-secondary">{{
        t('applicant.apply.yourDetails.contactNote')
      }}</span>
      </div>
    </div>

    <!-- Cancel left, Next step right, the autosave note below the row. -->
    <div data-testid="wizard-bottom-bar" class="mt-6 flex flex-col gap-3">
      <div class="flex flex-col items-stretch justify-between gap-3 desktop:flex-row desktop:items-center">
        <button
          type="button"
          data-testid="wizard-cancel"
          :disabled="saving"
          class="h-[44px] w-full rounded-[9px] border border-line-strong px-[22px] desktop:w-auto text-[14px] font-medium text-ink disabled:cursor-not-allowed disabled:opacity-50"
          @click="onCancelClick()"
        >
          {{ t('applicant.apply.cancel') }}
        </button>
        <button
          type="button"
          data-testid="wizard-next"
          :disabled="saving"
          class="h-[44px] w-full rounded-[9px] bg-accent px-[22px] desktop:w-auto text-[14px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          @click="onNext()"
        >
          {{ t('applicant.apply.next') }}
        </button>
      </div>
      <p data-testid="wizard-autosave-note" class="text-[12.5px] text-ink-secondary">
        {{ t('applicant.apply.autosaveNote') }}
      </p>
    </div>
  </section>
</template>
