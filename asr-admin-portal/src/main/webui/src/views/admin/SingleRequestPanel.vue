<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import Select from 'primevue/select'

import {
  INTAKE_COUNTRIES,
  onboardingDataSource,
  UpstreamTimeoutError,
  ValidationError,
  type FieldOption,
  type IntakeCountry,
  type SubmitBlocker,
} from '@/data'
import { ctnOnboarding, type OnboardingIntake, type SingleRequestResult } from '@/data/ctnOnboarding'
import { regionName } from '@/lib/format'
import { DE_REGISTER_TYPES } from '@/lib/registrationCountries'
import { FIELD_SELECT_PT } from '@/lib/fieldSelect'
import { errorMessage } from '@/lib/errorTranslations'
import { rowErrorText } from '@/lib/importRowErrorText'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { emailDomainAcceptable, LEGAL_NAME_MAX_LENGTH } from '@/lib/validationLimits'
import {
  fieldMessageId,
  focusFirstProblem,
  requiredFieldProblems,
  type FieldProblem,
  type RequiredFieldSpec,
} from '@/lib/requiredFieldValidation'
import RequiredMarker from '@/components/RequiredMarker.vue'
import { requiredMarkerId } from '@/components/requiredMarker'
import ValidationSummary from '@/components/ValidationSummary.vue'

/**
 * Admin-on-behalf single intake — the "single form" tab of the New request
 * screen (COMP-432 split this out of NewRequestView so the tab pair shares
 * one screen/route instead of two). The country decides the identifier
 * fields: the design sketched one free-text identifier per country, but the
 * intake contract is exact — NL wants a KvK number, BE an enterprise number,
 * DE the register court/type/number triple — and it also requires the
 * contact person's name the design omitted. Countries are the three with an
 * intake provider; the request is created through the association-admin
 * single-request endpoints (/v1/onboarding-requests/single/ctn-*).
 */
const { t, te, locale } = useI18n()
const router = useRouter()
const requests = useOnboardingRequestsStore()

const form = reactive({
  country: 'NL' as IntakeCountry,
  legalName: '',
  kvkNumber: '',
  enterpriseNumber: '',
  registerCourt: '',
  registerType: '',
  registerNumber: '',
  applicantName: '',
  applicantEmail: '',
})

/**
 * The DE register-court option set, from the intake descriptor. `courtOptionsError`
 * marks a failed load so the field can say so inline.
 */
const courtOptions = ref<readonly FieldOption[]>([])
const courtOptionsError = ref(false)

let courtOptionsRequested = false

async function loadCourtOptions() {
  courtOptionsError.value = false
  try {
    const descriptor = await onboardingDataSource.lookupIntakeDescriptor('DE')
    courtOptions.value = descriptor.fieldOptions.registerCourt ?? []
  } catch {
    courtOptions.value = []
    courtOptionsError.value = true
    // Let the next switch to DE retry, as the inline message promises.
    courtOptionsRequested = false
  }
}

watch(
  () => form.country,
  (country) => {
    if (country === 'DE' && !courtOptionsRequested) {
      courtOptionsRequested = true
      void loadCourtOptions()
    }
  },
  { immediate: true },
)

/** Whether legalName exceeds the backend's `@Size(max = 127)` cap. */
const legalNameTooLong = computed(() => form.legalName.trim().length > LEGAL_NAME_MAX_LENGTH)

/** Whether applicantEmail has no top-level domain, mirroring the domain rule of the backend `ApplicantEmail` constraint. */
const emailMissingDomain = computed(() => !emailDomainAcceptable(form.applicantEmail))

/**
 * The single description of every locally checkable rule this form has, one
 * spec per field (COMP-792, mirroring RegisterView.vue/COMP-790): the required
 * set — legalName, the country's identifier field(s), applicantName,
 * applicantEmail — plus the two format rules that already existed
 * (legalNameTooLong, the email domain shape). Both tiers read it: the summary
 * via {@link localProblems}, the field spans directly.
 */
const fieldSpecs = computed<RequiredFieldSpec[]>(() => {
  const specs: RequiredFieldSpec[] = [
    {
      name: 'legalName',
      labelKey: 'newRequest.fields.legalName',
      value: form.legalName,
      formatError: (value) =>
        value.length > LEGAL_NAME_MAX_LENGTH
          ? { key: 'common.errors.legalNameTooLong', params: { max: LEGAL_NAME_MAX_LENGTH } }
          : undefined,
    },
  ]
  switch (form.country) {
    case 'NL':
      specs.push({ name: 'kvkNumber', labelKey: 'newRequest.fields.kvkNumber', value: form.kvkNumber })
      break
    case 'BE':
      specs.push({
        name: 'enterpriseNumber',
        labelKey: 'newRequest.fields.enterpriseNumber',
        value: form.enterpriseNumber,
      })
      break
    case 'DE':
      specs.push(
        { name: 'registerCourt', labelKey: 'newRequest.fields.registerCourt', value: form.registerCourt },
        { name: 'registerType', labelKey: 'newRequest.fields.registerType', value: form.registerType },
        { name: 'registerNumber', labelKey: 'newRequest.fields.registerNumber', value: form.registerNumber },
      )
      break
  }
  specs.push(
    { name: 'applicantName', labelKey: 'newRequest.fields.applicantName', value: form.applicantName },
    {
      name: 'applicantEmail',
      labelKey: 'newRequest.fields.applicantEmail',
      value: form.applicantEmail,
      formatError: (value) =>
        emailDomainAcceptable(value) ? undefined : { key: 'common.errors.emailDomainMissing' },
    },
  )
  return specs
})

/**
 * Everything the client can judge on its own, recomputed as the admin types
 * (COMP-792): required-but-empty fields and shape violations, in render order.
 */
const localProblems = computed(() => requiredFieldProblems(fieldSpecs.value))

/** The loud tier's gate: field errors and the summary appear only after a failed press. */
const pressFailed = ref(false)

/** The summary's content — empty until a press has failed. */
const summaryProblems = computed<FieldProblem[]>(() => (pressFailed.value ? localProblems.value : []))

function problemMessage(problem: FieldProblem): string {
  return t(problem.message.key, problem.message.params ?? {})
}

/**
 * The loud, per-field echo of a still-missing required field (legalName and
 * applicantEmail carry their own dedicated format-error spans already, so
 * this covers the fields that otherwise render only in the summary).
 */
function requiredError(name: string): string | undefined {
  if (!pressFailed.value) return undefined
  const problem = localProblems.value.find((p) => p.name === name && p.kind === 'missing')
  return problem ? problemMessage(problem) : undefined
}

/**
 * Field violations the backend reported on the last submit (one-row intake
 * gate), keyed by the form field's name.
 */
const serverFieldErrors = reactive<Record<string, string>>({})

/** What a field shows: its own local problem first, else what the backend said about it. */
function fieldError(name: string): string | undefined {
  return requiredError(name) ?? serverFieldErrors[name]
}

/** Required-but-empty fields still carrying only the quiet marker. */
function showsRequiredMarker(name: string): boolean {
  return localProblems.value.some((problem) => problem.name === name && problem.kind === 'missing')
}

/** The form element, so a failed press can send focus to the first problem inside it. */
const formEl = ref<HTMLFormElement | null>(null)

function buildIntake(): OnboardingIntake {
  const base = {
    legalName: form.legalName.trim(),
    applicantName: form.applicantName.trim(),
    applicantEmail: form.applicantEmail.trim(),
  }
  switch (form.country) {
    case 'NL':
      return { country: 'NL', request: { ...base, kvkNumber: form.kvkNumber.trim() } }
    case 'BE':
      return {
        country: 'BE',
        request: { ...base, enterpriseNumber: form.enterpriseNumber.trim() },
      }
    case 'DE':
      return {
        country: 'DE',
        request: {
          ...base,
          registerCourt: form.registerCourt.trim(),
          registerType: form.registerType.trim(),
          registerNumber: form.registerNumber.trim(),
        },
      }
  }
}

const submitError = ref<string | null>(null)
/** The server stopped waiting before the create answered: the request may exist, so this is not a failure. */
const outcomeUnknown = ref(false)

/** The duplicate-open-request warning of the request just created; set instead of navigating away. */
const createdWarning = ref<SingleRequestResult['warning'] | null>(null)

/** Names of the inputs a backend violation can be shown under. */
const FORM_FIELDS = new Set([
  'legalName',
  'kvkNumber',
  'enterpriseNumber',
  'registerCourt',
  'registerType',
  'registerNumber',
  'applicantName',
  'applicantEmail',
])

/** The import template column of each country's identifier, which names the identifier field's label. */
const IDENTIFIER_COLUMN: Record<IntakeCountry, string> = { NL: 'KVK', BE: 'KBO', DE: 'Registernummer' }

/** The created request's warning in the portal language, naming the identifier under this form's field label. */
const createdWarningText = computed(() => {
  const warning = createdWarning.value
  if (!warning) return null
  const { key, params } = warning
  return rowErrorText({ column: IDENTIFIER_COLUMN[form.country], key, params }, t, te, 'newRequest.unworded.warning')
})

/**
 * A violation's text in the portal language, worded as the bulk tab words it. One whose key the catalog has no
 * sentence for says only that the value, or the request, was not accepted: never the backend's English.
 */
function blockerText(blocker: SubmitBlocker, unworded: string): string {
  const { messageKey: key, params } = blocker
  return rowErrorText({ column: IDENTIFIER_COLUMN[form.country], key, params }, t, te, unworded)
}

/**
 * Files a rejected submit's violations under the fields they name; a violation
 * naming no input of this form falls back to the banner. False when the
 * rejection named no violation at all.
 */
function showServerErrors(error: ValidationError): boolean {
  if (error.blockers.length === 0) return false
  const unplaced: string[] = []
  for (const blocker of error.blockers) {
    if (FORM_FIELDS.has(blocker.checkId))
      serverFieldErrors[blocker.checkId] = blockerText(blocker, 'newRequest.unworded.field')
    else unplaced.push(blockerText(blocker, 'newRequest.unworded.request'))
  }
  submitError.value = unplaced.length > 0 ? unplaced.join(' ') : null
  return true
}

async function leaveForQueue() {
  await router.push('/admin/requests')
}
const submitting = ref(false)

async function submit() {
  if (submitting.value) return
  if (localProblems.value.length > 0) {
    pressFailed.value = true
    await nextTick()
    focusFirstProblem(formEl.value, localProblems.value)
    return
  }
  pressFailed.value = false
  submitting.value = true
  submitError.value = null
  outcomeUnknown.value = false
  createdWarning.value = null
  for (const name of Object.keys(serverFieldErrors)) delete serverFieldErrors[name]
  try {
    const created = await ctnOnboarding.createOnboardingRequestAsAdmin(buildIntake())
    // The new row goes into the store by id; the queue screen loads the full list itself once it opens.
    // A failed single read must not read as a failed create, so the queue's own load covers for it.
    if (created.id) await requests.refreshOne(created.id).catch(() => undefined)
    if (created.warning) {
      // The soft duplicate guard fired: the admin reads it before leaving.
      createdWarning.value = created.warning
      return
    }
    await leaveForQueue()
  } catch (error) {
    // A 400 names the failing fields; any other problem body carries the
    // backend's own words, and one without a body gets the generic fallback.
    if (error instanceof ValidationError && showServerErrors(error)) return
    if (error instanceof UpstreamTimeoutError) {
      outcomeUnknown.value = true
      return
    }
    submitError.value = errorMessage(t, te, error, 'newRequest.submitFailed')
  } finally {
    submitting.value = false
  }
}

const fieldLabel = 'flex flex-col gap-[6px] text-[12.5px] font-medium text-ink'
const fieldInput =
  'h-[42px] rounded-control border border-line-strong bg-white px-[13px] text-[14px] font-normal'
</script>

<template>
  <form ref="formEl" class="flex flex-col gap-4 p-[26px]" @submit.prevent="submit">
    <label :class="fieldLabel">
      <span class="flex items-center gap-2">
        {{ t('newRequest.fields.legalName') }}
        <RequiredMarker v-if="showsRequiredMarker('legalName')" field="legalName" />
      </span>
      <input
        v-model="form.legalName"
        data-testid="field-legalName"
        :class="fieldInput"
        :maxlength="LEGAL_NAME_MAX_LENGTH"
        :aria-describedby="showsRequiredMarker('legalName') ? requiredMarkerId('legalName') : undefined"
        :placeholder="t('newRequest.fields.legalNamePlaceholder')"
      />
      <span
        v-if="legalNameTooLong || fieldError('legalName')"
        data-testid="error-legalName"
        class="text-hint font-medium text-status-rejected"
      >
        {{
          legalNameTooLong
            ? t('common.errors.legalNameTooLong', { max: LEGAL_NAME_MAX_LENGTH })
            : fieldError('legalName')
        }}
      </span>
    </label>

    <div class="grid grid-cols-2 gap-[14px]">
      <label :class="fieldLabel">
        {{ t('newRequest.fields.country') }}
        <select
          v-model="form.country"
          data-testid="field-country"
          :class="fieldInput"
          class="bg-white"
        >
          <option v-for="country in INTAKE_COUNTRIES" :key="country" :value="country">
            {{ regionName(country, locale) }}
          </option>
        </select>
      </label>

      <label v-if="form.country === 'NL'" :class="fieldLabel">
        <span class="flex items-center gap-2">
          {{ t('newRequest.fields.kvkNumber') }}
          <RequiredMarker v-if="showsRequiredMarker('kvkNumber')" field="kvkNumber" />
        </span>
        <input
          v-model="form.kvkNumber"
          data-testid="field-kvkNumber"
          :class="fieldInput"
          :placeholder="t('newRequest.fields.kvkNumberPlaceholder')"
        />
        <span
          v-if="fieldError('kvkNumber')"
          data-testid="error-kvkNumber"
          class="text-hint font-medium text-status-rejected"
        >
          {{ fieldError('kvkNumber') }}
        </span>
      </label>
      <label v-else-if="form.country === 'BE'" :class="fieldLabel">
        <span class="flex items-center gap-2">
          {{ t('newRequest.fields.enterpriseNumber') }}
          <RequiredMarker v-if="showsRequiredMarker('enterpriseNumber')" field="enterpriseNumber" />
        </span>
        <input
          v-model="form.enterpriseNumber"
          data-testid="field-enterpriseNumber"
          :class="fieldInput"
          :placeholder="t('newRequest.fields.enterpriseNumberPlaceholder')"
        />
        <span
          v-if="fieldError('enterpriseNumber')"
          data-testid="error-enterpriseNumber"
          class="text-hint font-medium text-status-rejected"
        >
          {{ fieldError('enterpriseNumber') }}
        </span>
      </label>
      <label v-else :class="fieldLabel">
        <span class="flex items-center gap-2">
          {{ t('newRequest.fields.registerCourt') }}
          <RequiredMarker v-if="showsRequiredMarker('registerCourt')" field="registerCourt" />
        </span>
        <!-- Closed choice over the descriptor's court list; the test id sits on the inner
             combobox (pt.label), the element that takes focus. -->
        <Select
          v-model="form.registerCourt"
          :options="[...courtOptions]"
          option-label="label"
          option-value="value"
          filter
          :placeholder="t('newRequest.fields.registerCourtPlaceholder')"
          :pt="{
            root: { class: fieldInput },
            label: { class: FIELD_SELECT_PT.label, 'data-testid': 'field-registerCourt' },
            dropdown: { class: FIELD_SELECT_PT.dropdown },
          }"
        />
        <span
          v-if="courtOptionsError"
          data-testid="register-court-options-error"
          role="alert"
          class="text-hint font-medium text-status-rejected"
        >
          {{ t('newRequest.fields.registerCourtOptionsUnavailable') }}
        </span>
        <span
          v-if="fieldError('registerCourt')"
          data-testid="error-registerCourt"
          class="text-hint font-medium text-status-rejected"
        >
          {{ fieldError('registerCourt') }}
        </span>
      </label>
    </div>

    <div v-if="form.country === 'DE'" class="grid grid-cols-2 gap-[14px]">
      <label :class="fieldLabel">
        <span class="flex items-center gap-2">
          {{ t('newRequest.fields.registerType') }}
          <RequiredMarker v-if="showsRequiredMarker('registerType')" field="registerType" />
        </span>
        <select v-model="form.registerType" data-testid="field-registerType" :class="fieldInput">
          <option value="" disabled>{{ t('newRequest.fields.registerTypePlaceholder') }}</option>
          <option v-for="type in DE_REGISTER_TYPES" :key="type" :value="type">{{ type }}</option>
        </select>
        <span
          v-if="fieldError('registerType')"
          data-testid="error-registerType"
          class="text-hint font-medium text-status-rejected"
        >
          {{ fieldError('registerType') }}
        </span>
      </label>
      <label :class="fieldLabel">
        <span class="flex items-center gap-2">
          {{ t('newRequest.fields.registerNumber') }}
          <RequiredMarker v-if="showsRequiredMarker('registerNumber')" field="registerNumber" />
        </span>
        <input
          v-model="form.registerNumber"
          data-testid="field-registerNumber"
          :class="fieldInput"
          :placeholder="t('newRequest.fields.registerNumberPlaceholder')"
        />
        <span
          v-if="fieldError('registerNumber')"
          data-testid="error-registerNumber"
          class="text-hint font-medium text-status-rejected"
        >
          {{ fieldError('registerNumber') }}
        </span>
      </label>
    </div>

    <label :class="fieldLabel">
      <span class="flex items-center gap-2">
        {{ t('newRequest.fields.applicantName') }}
        <RequiredMarker v-if="showsRequiredMarker('applicantName')" field="applicantName" />
      </span>
      <input
        v-model="form.applicantName"
        data-testid="field-applicantName"
        :class="fieldInput"
        :placeholder="t('newRequest.fields.applicantNamePlaceholder')"
      />
      <span
        v-if="fieldError('applicantName')"
        data-testid="error-applicantName"
        class="text-hint font-medium text-status-rejected"
      >
        {{ fieldError('applicantName') }}
      </span>
    </label>

    <label :class="fieldLabel">
      <span class="flex items-center gap-2">
        {{ t('newRequest.fields.applicantEmail') }}
        <RequiredMarker v-if="showsRequiredMarker('applicantEmail')" field="applicantEmail" />
      </span>
      <input
        v-model="form.applicantEmail"
        data-testid="field-applicantEmail"
        type="email"
        :class="fieldInput"
        :placeholder="t('newRequest.fields.applicantEmailPlaceholder')"
      />
      <span class="text-hint font-normal leading-[1.45] text-ink-muted">{{
        t('newRequest.fields.applicantEmailHint')
      }}</span>
      <span
        v-if="emailMissingDomain || fieldError('applicantEmail')"
        data-testid="error-applicantEmail"
        :id="fieldMessageId('applicantEmail')"
        class="text-hint font-medium text-status-rejected"
      >
        {{ emailMissingDomain ? t('common.errors.emailDomainMissing') : fieldError('applicantEmail') }}
      </span>
    </label>

    <ValidationSummary :problems="summaryProblems" />

    <div
      v-if="createdWarning"
      data-testid="submit-warning"
      class="flex flex-col gap-2 rounded-control border border-line-strong bg-white px-[13px] py-[10px] text-[12.5px]"
      role="status"
    >
      <strong class="font-semibold text-ink">{{ t('newRequest.createdWithWarning') }}</strong>
      <span class="text-ink">{{ createdWarningText }}</span>
      <button
        type="button"
        data-testid="back-to-queue"
        class="self-start cursor-pointer text-accent underline"
        @click="leaveForQueue"
      >
        {{ t('newRequest.backToQueue') }}
      </button>
    </div>

    <p
      v-if="outcomeUnknown"
      data-testid="submit-outcome-unknown"
      class="rounded-control border border-status-review/30 bg-status-review-soft px-[13px] py-[10px] text-[12.5px] font-medium text-status-review"
      role="alert"
    >
      {{ t('newRequest.outcomeUnknown') }}
    </p>

    <p
      v-if="submitError"
      data-testid="submit-error"
      class="rounded-control border border-status-rejected/30 bg-status-rejected-soft px-[13px] py-[10px] text-[12.5px] font-medium text-status-rejected"
      role="alert"
    >
      {{ submitError }}
    </p>

    <button
      v-if="!createdWarning"
      type="submit"
      data-testid="submit"
      :disabled="submitting"
      class="mt-2 h-11 cursor-pointer rounded-control bg-accent text-[14px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
    >
      {{ t('newRequest.submit') }}
    </button>
  </form>
</template>
