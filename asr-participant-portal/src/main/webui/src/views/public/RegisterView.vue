<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import Select from 'primevue/select'

import {
  countryConfigForRouteParam,
  enteredIdentifierDisplay,
  registerIdField,
  registrationFieldSpecs,
  REGISTRATION_COUNTRIES,
  REGISTRATION_COUNTRY_CODES,
  type RegistrationCountryConfig,
  type RegistrationCountryCode,
  type RegistrationFieldName,
} from '@/lib/registrationCountries'
import { REGISTRATION_INTAKE_ENDPOINTS } from '@/lib/registrationIntakeEndpoints'
import {
  fieldMessageId,
  fieldVerdict,
  focusFirstProblem,
  requiredFieldProblems,
  type FieldProblem,
} from '@/lib/requiredFieldValidation'
import { submitRegistration, type FieldViolation, type IntakeFailure } from '@/data/publicIntake'
import { onboardingDataSource, type FieldOption, type IntakeDescriptor } from '@/data'
import { landAfterLogin } from '@/auth/landing'
import { reauthenticate } from '@/auth'
import { fullPageNavigate } from '@/lib/navigation'
import { usePublicIntakeSession } from '@/auth/publicIntake'
import { LEGAL_NAME_MAX_LENGTH } from '@/lib/validationLimits'
import { FIELD_SELECT_PT } from '@/lib/fieldSelect'
import RequiredMarker from '@/components/RequiredMarker.vue'
import { requiredMarkerId } from '@/components/requiredMarker'
import ValidationSummary from '@/components/ValidationSummary.vue'

/**
 * The public landing + registration screen (COMP-286/289, D5). One rich
 * two-column page (the design's `inlandbase.com/register`): a static marketing
 * panel on the left and, on the right, the country's baked-in intake form. This
 * IS the landing — `/` and `/register/:country` render the same view; `/`
 * defaults to NL.
 *
 * Unauthenticated: it POSTs a single-shot intake to the country-matched
 * @PermitAll no-token BFF proxy (ctn-nl|-de|-be) via the anonymous
 * {@link submitRegistration} client — never /v1/onboarding/start, never a
 * bearer. That one call creates the request, the Keycloak account and fires the
 * activation mail server-side.
 *
 * Which per-country form renders is the provider descriptor's call, not a
 * client path: the country selector asks the backend for that country's baked-in
 * intake frame route (entryUrl, GET /v1/onboarding/intake?country=<cc>,
 * D1/COMP-285) and navigates there. A hardcoded country-keyed config drives the
 * per-country labels and id-field shapes; T&C is display-only copy gating submit,
 * never sent.
 */
const props = defineProps<{ country?: string }>()

const { t, te, locale } = useI18n()
const router = useRouter()

/**
 * Whether this caller may be shown the intake form. The marketing column and
 * the page frame render regardless — only the form waits, so an anonymous
 * visitor never faces a blank document while the session is checked, and a
 * signed-in one is dispatched away before the form exists.
 */
const { intakeAllowed } = usePublicIntakeSession()

/** The three marketing bullet keys, rendered in order under the headline. */
const MARKETING_BULLETS = ['bullet1', 'bullet2', 'bullet3'] as const

/**
 * The selected country is the /register/:country route param (or NL on the bare
 * landing). Changing it doesn't reshape the form in place: the setter asks the
 * backend descriptor for that country's baked-in intake route and navigates.
 */
const selectedCode = computed<RegistrationCountryCode>({
  get: () => countryConfigForRouteParam(props.country ?? 'nl')?.code ?? 'NL',
  set: (code) => {
    void navigateToCountry(code)
  },
})

/**
 * DE's register-court options, loaded at runtime from the intake descriptor
 * (COMP-810) — never hardcoded here. `undefined` until the load for the
 * current country resolves; `[]` is a legitimate answer only once it has.
 */
const courtOptions = ref<readonly FieldOption[] | undefined>(undefined)
/** Surfaced when the descriptor load itself fails — the form stays usable and says so. */
const courtOptionsError = ref(false)

const config = computed<RegistrationCountryConfig>(() => {
  const base = REGISTRATION_COUNTRIES[selectedCode.value]
  if (base.code !== 'DE') return base
  return {
    ...base,
    idFields: base.idFields.map((idField) =>
      idField.name === 'registerCourt'
        ? { ...idField, richOptions: courtOptions.value ?? [] }
        : idField,
    ),
  }
})

/**
 * The country whose descriptor {@link resolveDescriptor} last resolved (fetch
 * in flight or settled) — lets {@link loadFieldOptions} skip a country that
 * {@link navigateToCountry} already just fetched, since both would otherwise
 * hit the same GET /v1/onboarding/intake for the same code.
 */
const resolvedCode = ref<RegistrationCountryCode | undefined>(undefined)

/**
 * The single fetch of a country's intake descriptor (COMP-810): entryUrl for
 * navigation and, for DE, the register-court option set. `undefined` return
 * means the fetch failed; `courtOptionsError` carries that to the template.
 */
async function resolveDescriptor(
  code: RegistrationCountryCode,
): Promise<IntakeDescriptor | undefined> {
  courtOptionsError.value = false
  courtOptions.value = undefined
  resolvedCode.value = code
  try {
    const descriptor = await onboardingDataSource.lookupIntakeDescriptor(code)
    courtOptions.value = code === 'DE' ? (descriptor.fieldOptions.registerCourt ?? []) : undefined
    return descriptor
  } catch {
    courtOptionsError.value = true
    return undefined
  }
}

/**
 * Loads the current country's field options (COMP-810). Landing directly on
 * `/register/de` fires this on mount via the `immediate` watch below — this
 * screen has no other onMounted. A country SWITCH already resolved the
 * descriptor inside {@link navigateToCountry}, so this is a no-op then.
 */
async function loadFieldOptions(code: RegistrationCountryCode): Promise<void> {
  if (resolvedCode.value === code) return
  await resolveDescriptor(code)
}
watch(selectedCode, (code) => void loadFieldOptions(code), { immediate: true })

/**
 * Column track for the shared country + identifier grid.
 *
 * Germany contributes three identifier fields, so its grid is a 2x2 that has to
 * stack on a phone; NL and BE contribute one, so their single row already fits
 * and stays unconditional. `desktop:` is the app's only breakpoint (TDR-CORE-0048).
 */
const identifierGridColumns = computed(() =>
  config.value.idFields.length > 1 ? 'grid-cols-1 desktop:grid-cols-2' : 'grid-cols-2',
)

const legalName = ref('')
const email = ref('')
/** Country-specific identifier values, keyed by payload property name. */
const idValues = reactive<Record<string, string>>({})

const submitting = ref(false)

/** Inline per-field messages, keyed by the bare server property name. */
const fieldErrors = reactive<Record<string, string>>({})
/** Form-level banner: 409 duplicate detail, unmapped fields, or transport failure. */
const formError = ref<string | null>(null)
/** Whether {@link formError} is the participant-exists refusal, which names the identifier fields. */
const participantExistsShown = ref(false)
/** Surfaced when the intake-descriptor route lookup fails on a country switch. */
const registerError = ref<string | null>(null)

/** A server field name is mappable iff a control currently renders it. */
function hasControlFor(field: string): boolean {
  if (field === 'legalName' || field === 'applicantEmail') return true
  return config.value.idFields.some((idField) => idField.name === field)
}

/**
 * The single description of every locally checkable rule this form has — one
 * spec per field, carrying its current value and its `formatError` (COMP-804).
 * Both tiers read it: the summary via {@link localProblems}, and one field's
 * blur via {@link validateField}, so neither can encode a rule the other does
 * not have.
 */
const fieldSpecs = computed(() =>
  registrationFieldSpecs(config.value, {
    legalName: legalName.value,
    applicantEmail: email.value,
    idValues,
  }),
)

/**
 * Everything the client can judge on its own, recomputed as the applicant types
 * (COMP-790): required-but-empty fields and shape violations, in render order.
 * A non-empty list blocks the POST — the backend is never asked to reject what
 * the form already knows is wrong. Duplicates and registration facts are absent
 * here on purpose; they stay server-authoritative.
 */
const localProblems = computed(() => requiredFieldProblems(fieldSpecs.value))

/**
 * The loud tier's gate: emphatic field errors, the summary and the focus jump
 * appear only once a press has failed, so an applicant still filling the form is
 * never shouted at (COMP-789).
 */
const pressFailed = ref(false)

/** The summary's content — empty until a press has failed. */
const summaryProblems = computed<FieldProblem[]>(() =>
  pressFailed.value ? localProblems.value : [],
)

function problemMessage(problem: FieldProblem): string {
  return t(problem.message.key, problem.message.params ?? {})
}

/**
 * What each control shows beneath it: the blur-time or server message, overlaid
 * after a failed press by this build's own verdict for that field, so a format
 * error the applicant ignored keeps its sentence and simply grows louder.
 */
const fieldMessages = computed<Record<string, string>>(() => {
  const messages: Record<string, string> = { ...fieldErrors }
  for (const problem of summaryProblems.value) messages[problem.name] = problemMessage(problem)
  return messages
})

/** Required-but-empty fields still carrying only the quiet marker. */
function showsRequiredMarker(name: RegistrationFieldName): boolean {
  return (
    !fieldMessages.value[name] &&
    localProblems.value.some((problem) => problem.name === name && problem.kind === 'missing')
  )
}

/**
 * What a control describes itself by: exactly one id, or none (COMP-868). A
 * message and the quiet marker are mutually exclusive by construction —
 * {@link showsRequiredMarker} renders the badge only while the field has no
 * message — so the badge is gone by the time a sentence exists and there is
 * never a second id to point at.
 *
 * That exclusivity is the accessibility decision, not an accident of the code:
 * once a field errors, the error sentence is the useful announcement, and
 * "required" restates what the sentence already says. So the error wins, the
 * marker speaks only while the field is quietly waiting (COMP-826/805), and
 * neither leaves an idref behind once its element is gone.
 */
function fieldDescribedBy(name: RegistrationFieldName): string | undefined {
  if (fieldMessages.value[name]) return fieldMessageId(name)
  if (showsRequiredMarker(name)) return requiredMarkerId(name)
  return undefined
}

/**
 * Whether the control is currently carrying an error (COMP-805). Rendered only
 * when true — an `aria-invalid="false"` on every untouched field says nothing a
 * missing attribute does not, and would have to be cleared just the same. The
 * source is {@link fieldMessages}, so a blur message, an escalated press and a
 * server field error all mark the field, and correcting it unmarks it.
 */
function fieldInvalid(name: RegistrationFieldName): 'true' | undefined {
  return fieldMessages.value[name] ? 'true' : undefined
}

/**
 * Entry-time shape check for one field as the applicant leaves it (COMP-289 D8,
 * COMP-790): the organisation name's `@Size` cap, the email's domain shape, an
 * identifier's national `@Pattern` and check digit. The rule is not written here
 * — it is the field's own {@link fieldSpecs} entry, the same `formatError` the
 * submit summary reads, so a change to a rule moves both messages at once
 * (COMP-804). Clears the message once the value passes.
 *
 * An empty value is "not yet entered", not "invalid": required-ness is the quiet
 * marker's and the summary's job, never a blur message on a field the applicant
 * has only tabbed through. That policy is not restated here either: it is
 * {@link fieldVerdict}, the same primitive the summary reads, so the two tiers
 * cannot disagree about what "empty" means (COMP-868).
 *
 * The name is a {@link RegistrationFieldName}, not a string, so a typo at a call
 * site is a compile error: the "unknown name deletes another field's message"
 * path a bare string allowed is unreachable and needs no test (COMP-868).
 */
function validateField(name: RegistrationFieldName): void {
  const spec = fieldSpecs.value.find((candidate) => candidate.name === name)
  const verdict = spec ? fieldVerdict(spec) : undefined
  if (verdict?.kind === 'malformed') {
    fieldErrors[name] = t(verdict.message.key, verdict.message.params ?? {})
  } else {
    delete fieldErrors[name]
  }
}

// Once the message is showing, revalidate reactively as the user types (matching
// SingleRequestPanel.vue's feedback timing for this field) instead of waiting for another blur.
// Before any error has been shown, typing stays silent — validateField() only fires on blur — so an
// applicant mid-typing is never nagged.
watch(legalName, () => {
  if (fieldErrors.legalName) validateField('legalName')
})
watch(email, () => {
  if (fieldErrors.applicantEmail) validateField('applicantEmail')
})

// A server message that names an identifier field answers the value that was sent: once the
// applicant changes that value it no longer speaks of what is in the form. The next submit shows
// it again if the server still returns it.
watch(
  () => ({ ...idValues }),
  (now, before) => {
    for (const name of new Set([...Object.keys(now), ...Object.keys(before)])) {
      if (now[name] === before[name]) continue
      // Revalidate like legalName/email: a server message goes, a client format error that still
      // applies stays (validateField deletes the entry when the value is well-formed).
      if (fieldErrors[name]) validateField(name as RegistrationFieldName)
      if (participantExistsShown.value) {
        formError.value = null
        participantExistsShown.value = false
      }
    }
  },
)

// Switching country invalidates the previous country's inline errors.
watch(selectedCode, () => clearErrors())

function clearErrors() {
  for (const key of Object.keys(fieldErrors)) delete fieldErrors[key]
  formError.value = null
  participantExistsShown.value = false
  pressFailed.value = false
}

/** The form element, so a failed press can send focus to the first problem inside it. */
const formEl = ref<HTMLFormElement | null>(null)

/**
 * Resolve the chosen country's baked-in intake frame from the provider
 * descriptor (entryUrl) and navigate to it, consuming the returned route as an
 * opaque href (never reconstructing a per-country path). @PermitAll, so it works
 * unauthenticated. Reuses {@link resolveDescriptor} rather than a bare
 * `entryUrl`-only lookup, so this and the field-options load below never fetch
 * the same country's descriptor twice.
 */
async function navigateToCountry(code: RegistrationCountryCode): Promise<void> {
  registerError.value = null
  const descriptor = await resolveDescriptor(code)
  if (!descriptor) {
    registerError.value = t('public.landing.registerError')
    return
  }
  await router.replace(descriptor.entryUrl)
}

function buildPayload(): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    legalName: legalName.value.trim(),
    applicantEmail: email.value.trim(),
    locale: locale.value,
  }
  for (const idField of config.value.idFields) {
    payload[idField.name] = (idValues[idField.name] ?? '').trim()
  }
  return payload
}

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
  clearErrors()
  try {
    const result = await submitRegistration(REGISTRATION_INTAKE_ENDPOINTS[config.value.code], buildPayload())
    if (result.ok) {
      // Without a `sub` the email belongs to an already-claimed account: its
      // holder has a password, so they log in and land on the new request.
      if (!result.applicantUserId) {
        reauthenticate('/my-requests/apply?requestId=' + result.id)
        return
      }
      // Leave the SPA entirely: the BFF's own redirect hands the unclaimed
      // account's applicant straight into Keycloak's reset-credentials/
      // email-OTP flow, never a client-hardcoded Keycloak URL (ADR-00027).
      fullPageNavigate(
        '/reset-credentials?request-id=' +
          result.id +
          '&sub=' +
          encodeURIComponent(result.applicantUserId),
      )
      return
    }
    applyFailure(result)
  } catch {
    formError.value = t('public.register.errorNetwork')
  } finally {
    submitting.value = false
  }
}

/** The problem type asr-service refuses a registration with when the identifier already belongs to a participant. */
const ACTIVE_PARTICIPANT_EXISTS = 'urn:asr:problem:active-participant-exists'

/**
 * The participant-exists refusal in the applicant's language, naming the identifier
 * as they entered it under the form's own label for it — never the backend's English
 * detail, which speaks in internal terms. The court is named by the label of the option
 * the applicant picked.
 */
function activeParticipantMessage(): string {
  const label = registerIdField(config.value)?.labelKey
  const courtLabel = config.value.idFields
    .find((idField) => idField.name === 'registerCourt')
    ?.richOptions?.find((option) => option.value === idValues.registerCourt)?.label
  return t('public.register.errors.activeParticipantExists', {
    label: label ? t(label) : '',
    identifier: enteredIdentifierDisplay(config.value, idValues, courtLabel),
  })
}

/** One backend violation in the applicant's language: its catalog sentence by key, else a generic field sentence. */
function violationText(error: FieldViolation): string {
  return error.key && te(error.key) ? t(error.key, { ...error.params }) : t('public.register.errors.fieldInvalid')
}

/** The refusal's banner in the applicant's language; a code the catalog has no words for reads as the generic fallback. */
function refusalText(code: string | undefined): string {
  const key = code ? `errors.${code}.default` : undefined
  return key && te(key) ? t(key) : t('public.register.errorFallback')
}

function applyFailure(result: IntakeFailure): void {
  const unmapped: string[] = []
  for (const error of result.fieldErrors) {
    const text = violationText(error)
    if (hasControlFor(error.field)) fieldErrors[error.field] = text
    else unmapped.push(text)
  }
  if (result.status === 409 && result.type === ACTIVE_PARTICIPANT_EXISTS) {
    formError.value = activeParticipantMessage()
    participantExistsShown.value = true
  } else if (result.status === 409) {
    // Any other conflict (a duplicate open request): the catalog's sentence for its problem code.
    formError.value = refusalText(result.code)
  } else if (unmapped.length > 0) {
    formError.value = [...new Set(unmapped)].join(' ')
  } else if (result.fieldErrors.length === 0) {
    formError.value = refusalText(result.code)
  }
}

/**
 * The one login entry point (COMP-669). It names no destination: which space
 * this person belongs in follows from what they hold, and that is only knowable
 * once the IdP has answered.
 */
function memberLogin() {
  void landAfterLogin()
}

const fieldLabel = 'flex flex-col gap-[6px] text-[12.5px] font-medium text-ink'
const fieldInput =
  'h-[42px] rounded-[9px] border border-line-strong bg-white px-[13px] text-[14px] font-normal text-ink aria-invalid:border-status-rejected'
const errorText = 'text-[12px] font-medium text-status-rejected'
</script>

<template>
  <div data-testid="register-view" class="relative">
    <!-- The two-column split. Named so the responsive-collapse assertion has a
         handle that does not depend on it being this element's first child. -->
    <div
      data-testid="register-split"
      class="grid min-h-[640px] grid-cols-1 desktop:grid-cols-[1.05fr_0.95fr]"
    >
      <!-- LEFT: marketing panel -->
      <div class="flex flex-col justify-center bg-white px-8 py-16 desktop:px-14">
        <span
          class="font-mono text-[11px] font-medium tracking-[0.14em] text-accent uppercase"
        >
          {{ t('public.register.marketing.eyebrow') }}
        </span>
        <h1
          class="mt-[18px] max-w-[9ch] text-[44px] leading-[1.05] font-bold tracking-[-0.025em] text-ink"
        >
          {{ t('public.landing.title') }}
        </h1>
        <p class="mt-5 max-w-[42ch] text-body-lg leading-[1.55] text-ink-secondary">
          {{ t('public.register.marketing.lead') }}
        </p>
        <ul class="mt-8 flex flex-col gap-[14px]">
          <li
            v-for="bullet in MARKETING_BULLETS"
            :key="bullet"
            class="flex items-center gap-3 text-body text-ink"
          >
            <span
              class="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"
              aria-hidden="true"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </span>
            {{ t(`public.register.marketing.${bullet}`) }}
          </li>
        </ul>
      </div>

      <!-- RIGHT: the selected country's baked-in intake form -->
      <div
        class="flex flex-col justify-center border-t border-line bg-canvas px-8 py-14 desktop:px-12 desktop:border-t-0 desktop:border-l"
      >
        <!-- Withheld until the caller is known NOT to be signed in, so a
             signed-in one is dispatched away without the form ever existing.
             The skeleton keeps the column's shape instead of collapsing the
             split layout while the check is in flight. -->
        <div
          v-if="!intakeAllowed"
          data-testid="register-form-pending"
          class="flex animate-pulse flex-col gap-4"
          aria-hidden="true"
        >
          <div class="h-6 w-2/3 rounded bg-line"></div>
          <div class="h-4 w-1/2 rounded bg-line"></div>
          <div v-for="bar in 4" :key="bar" class="mt-2 h-10 rounded bg-line"></div>
        </div>
        <template v-else>
        <h2 class="text-modal-title font-semibold tracking-[-0.01em] text-ink">
          {{ t('public.register.title') }}
        </h2>
        <p class="mt-1 text-[13px] text-ink-secondary">{{ t('public.register.formLead') }}</p>

        <p
          v-if="registerError"
          data-testid="register-error"
          role="alert"
          class="mt-5 text-[13px] font-medium text-status-rejected"
        >
          {{ registerError }}
        </p>

        <form ref="formEl" class="mt-[26px] flex flex-col gap-4" @submit.prevent="submit">
          <label :class="fieldLabel">
            <span class="flex items-center gap-2">
              {{ t('public.register.fields.legalName') }}
              <RequiredMarker v-if="showsRequiredMarker('legalName')" field="legalName" />
            </span>
            <input
              v-model="legalName"
              data-testid="field-legalName"
              aria-required="true"
              :aria-invalid="fieldInvalid('legalName')"
              :aria-describedby="fieldDescribedBy('legalName')"
              :class="fieldInput"
              :maxlength="LEGAL_NAME_MAX_LENGTH"
              :placeholder="t('public.register.fields.legalNamePlaceholder')"
              @blur="validateField('legalName')"
            />
            <span
              v-if="fieldMessages.legalName"
              :id="fieldMessageId('legalName')"
              data-testid="error-legalName"
              :class="errorText"
            >
              {{ fieldMessages.legalName }}
            </span>
          </label>

          <!-- Country + the country's id field(s) share a 2-col grid: NL/BE fill
               one row (Country + one id), DE flows to a 2x2 (Country + register
               triple). Only that 2x2 is too dense for a phone, so the collapse
               below the desktop breakpoint is bound to the German path; NL and
               BE keep their single unconditional row. -->
          <div
            data-testid="identifier-grid"
            class="grid gap-[14px]"
            :class="identifierGridColumns"
          >
            <label :class="fieldLabel">
              {{ t('public.register.countryLabel') }}
              <select v-model="selectedCode" data-testid="country-select" :class="fieldInput">
                <option v-for="code in REGISTRATION_COUNTRY_CODES" :key="code" :value="code">
                  {{ t(REGISTRATION_COUNTRIES[code].nameKey) }}
                </option>
              </select>
            </label>

            <label v-for="idField in config.idFields" :key="idField.name" :class="fieldLabel">
              <span class="flex items-center gap-2">
                {{ t(idField.labelKey) }}
                <RequiredMarker v-if="showsRequiredMarker(idField.name)" :field="idField.name" />
              </span>
              <!-- DE register court (COMP-810): a filterable, closed-set Select
                   over the descriptor's runtime option list — a plain
                   `<select>` is not usable at 116 entries, and free-text entry
                   of an unresolvable court is exactly what this closes off.
                   The test id and aria wiring go on the inner combobox
                   (`pt.label`), the element that takes focus — on the root
                   `div` a screen reader never announces them. -->
              <Select
                v-if="idField.richOptions"
                v-model="idValues[idField.name]"
                :options="[...idField.richOptions]"
                option-label="label"
                option-value="value"
                filter
                :placeholder="t('public.register.fields.registerCourtPlaceholder')"
                :pt="{
                  root: { class: fieldInput },
                  label: {
                    class: FIELD_SELECT_PT.label,
                    'data-testid': `field-${idField.name}`,
                    'aria-required': 'true',
                    'aria-invalid': fieldInvalid(idField.name),
                    'aria-describedby': fieldDescribedBy(idField.name),
                  },
                  dropdown: { class: FIELD_SELECT_PT.dropdown },
                }"
              />
              <select
                v-else-if="idField.options"
                v-model="idValues[idField.name]"
                :data-testid="`field-${idField.name}`"
                aria-required="true"
                :aria-invalid="fieldInvalid(idField.name)"
                :aria-describedby="fieldDescribedBy(idField.name)"
                :class="fieldInput"
              >
                <option value="" disabled>
                  {{ t('public.register.fields.registerTypePlaceholder') }}
                </option>
                <option v-for="option in idField.options" :key="option" :value="option">
                  {{ option }}
                </option>
              </select>
              <input
                v-else
                v-model="idValues[idField.name]"
                :data-testid="`field-${idField.name}`"
                aria-required="true"
                :aria-invalid="fieldInvalid(idField.name)"
                :aria-describedby="fieldDescribedBy(idField.name)"
                :class="fieldInput"
                @blur="validateField(idField.name)"
              />
              <span
                v-if="idField.name === 'registerCourt' && courtOptionsError"
                data-testid="register-court-options-error"
                role="alert"
                :class="errorText"
              >
                {{ t('public.register.errors.registerCourtOptionsUnavailable') }}
              </span>
              <span
                v-if="fieldMessages[idField.name]"
                :id="fieldMessageId(idField.name)"
                :data-testid="`error-${idField.name}`"
                :class="errorText"
              >
                {{ fieldMessages[idField.name] }}
              </span>
            </label>
          </div>

          <label :class="fieldLabel">
            <span class="flex items-center gap-2">
              {{ t('public.register.fields.contactEmail') }}
              <RequiredMarker v-if="showsRequiredMarker('applicantEmail')" field="applicantEmail" />
            </span>
            <input
              v-model="email"
              data-testid="field-applicantEmail"
              type="email"
              aria-required="true"
              :aria-invalid="fieldInvalid('applicantEmail')"
              :aria-describedby="fieldDescribedBy('applicantEmail')"
              :class="fieldInput"
              :placeholder="t('public.register.fields.contactEmailPlaceholder')"
              @blur="validateField('applicantEmail')"
            />
            <span class="text-[11.5px] font-normal text-ink-muted">
              {{ t('public.register.fields.contactEmailHint') }}
            </span>
            <span
              v-if="fieldMessages.applicantEmail"
              :id="fieldMessageId('applicantEmail')"
              data-testid="error-applicantEmail"
              :class="errorText"
            >
              {{ fieldMessages.applicantEmail }}
            </span>
          </label>

          <ValidationSummary :problems="summaryProblems" />

          <p
            v-if="formError"
            data-testid="form-error"
            role="alert"
            class="rounded-[9px] border border-status-rejected/30 bg-status-rejected-soft px-[13px] py-[10px] text-[13px] font-medium text-status-rejected"
          >
            {{ formError }}
          </p>

          <button
            type="submit"
            data-testid="submit"
            :disabled="submitting"
            class="mt-2 flex h-[46px] cursor-pointer items-center justify-center gap-2 rounded-[9px] bg-accent text-body font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {{ t('public.register.submitCta') }}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>

          <p class="text-center text-[11.5px] text-ink-muted">
            {{ t('public.landing.loginPrompt') }}
            <button
              type="button"
              data-testid="member-login"
              class="font-medium text-accent"
              @click="memberLogin"
            >
              {{ t('public.landing.loginCta') }}
            </button>
          </p>
        </form>
        </template>
      </div>
    </div>

  </div>
</template>
