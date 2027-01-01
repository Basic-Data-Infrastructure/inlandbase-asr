<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FocusTrap from 'primevue/focustrap'

import { ConflictError, type OnboardingRequest } from '@/data'
import { useMyRequestsStore } from '@/stores/myRequests'

/**
 * The question put to the owner of an already-claimed account when onboarding
 * requests were filed against their email: does each one belong to them?
 *
 * The modal is persistent. It has no close control, and neither Escape nor a
 * click on the backdrop dismisses it: the requests stay `Created` until the
 * owner answers, so there is nothing to defer to. It shows the store's
 * `awaitingHolder`: every awaiting request.
 *
 * One request gets two buttons, one answer per click. Several get a Yes/No
 * choice per row, preselected to Yes, and one Confirm that sends every row's
 * answer. A refused call reloads the list: the requests still awaiting stay,
 * with the error. When none remain, the shell closes the modal and the owner
 * lands on the Requests list.
 */
const { t, locale } = useI18n()
const router = useRouter()
const store = useMyRequestsStore()
const { awaitingHolder, holderError, saving } = storeToRefs(store)

/**
 * Keeps Tab and Shift+Tab inside the dialog: the page behind stays in the DOM
 * and would otherwise be operable from the keyboard behind a modal that blocks.
 */
const vFocustrap = FocusTrap

/** The dialog proper; the trap's boundary sits outside it, so Shift+Tab from here wraps. */
const panel = ref<HTMLElement | null>(null)
onMounted(() => {
  // Move the keyboard into the dialog so Escape lands on its (inert) handler
  // and not on the page behind it.
  panel.value?.focus()
})

// A refused answer reloads the list: rows go, and one remaining request swaps
// Confirm for the single-request buttons. Whatever held focus may be gone, and
// the browser then drops it on the page behind; take it back into the dialog.
watch(
  awaitingHolder,
  async () => {
    await nextTick()
    if (panel.value && !panel.value.contains(document.activeElement)) panel.value.focus()
  },
)

/** The picked answer per request id; a request with no entry is on its preselected Yes. */
const picks = ref<Record<string, 'yes' | 'no'>>({})

const many = computed(() => awaitingHolder.value.length > 1)

/**
 * The error box's sentence. A conflict means the request no longer awaits this
 * owner, so there is nothing to retry; every other failure asks them to try again.
 */
const errorKey = computed(() =>
  holderError.value instanceof ConflictError
    ? 'applicant.holderConfirmation.noLongerNeeded'
    : 'applicant.holderConfirmation.failed',
)

function pickOf(request: OnboardingRequest): 'yes' | 'no' {
  return (request.id && picks.value[request.id]) || 'yes'
}

function pick(request: OnboardingRequest, answer: 'yes' | 'no'): void {
  if (request.id) picks.value[request.id] = answer
}

/** The country's name in the interface language, from the request's registered or intake country. */
function countryName(request: OnboardingRequest): string {
  const code = request.countryCode ?? request.intakeCountry
  if (!code) return ''
  try {
    return new Intl.DisplayNames([locale.value], { type: 'region' }).of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}

/** The request's KvK number: its Dutch chamber-of-commerce identifier, else its first identifier. */
function kvkNumber(request: OnboardingRequest): string {
  const identifiers = request.identifiers ?? []
  const kvk = identifiers.find((identifier) => identifier.identifierUri?.scheme?.value?.endsWith(':0106'))
  return (kvk ?? identifiers[0])?.identifierUri?.value ?? ''
}

/**
 * Sends the answers. The owner lands on the Requests list, where the notice
 * reads the outcome, when a saved batch confirmed any request or when the
 * rest turned out to be answered elsewhere; otherwise they stay put.
 */
async function answer(answers: { request: OnboardingRequest; accept: boolean }[]): Promise<void> {
  if (saving.value) return
  const outcome = await store.answerHolder(
    answers.flatMap(({ request, accept }) => (request.id ? [{ requestId: request.id, accept }] : [])),
  )
  const confirmedAny = answers.some((entry) => entry.accept)
  if (outcome === 'answeredElsewhere' || (outcome === 'saved' && confirmedAny)) await router.push('/my-requests')
}

function answerSingle(accept: boolean): Promise<void> {
  return answer(awaitingHolder.value.map((request) => ({ request, accept })))
}

function answerMany(): Promise<void> {
  return answer(
    awaitingHolder.value.map((request) => ({ request, accept: pickOf(request) === 'yes' })),
  )
}
</script>

<template>
  <div
    v-focustrap
    data-testid="holder-confirmation-modal"
    class="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-sidebar/50 p-6 pt-14"
    @keydown.esc.prevent.stop
  >
    <div
      ref="panel"
      tabindex="-1"
      role="dialog"
      aria-modal="true"
      :aria-label="many ? t('applicant.holderConfirmation.titleMany') : t('applicant.holderConfirmation.titleOne')"
      class="w-full max-w-modal overflow-hidden rounded-modal bg-white shadow-2xl focus:outline-none"
    >
      <div class="px-7 pb-6 pt-6">
        <h2 data-testid="holder-modal-title" class="text-modal-title font-bold tracking-[-0.01em] text-ink">
          {{ many ? t('applicant.holderConfirmation.titleMany') : t('applicant.holderConfirmation.titleOne') }}
        </h2>
        <p data-testid="holder-modal-body" class="mt-[6px] text-[13.5px] leading-[1.6] text-ink-secondary">
          {{ many ? t('applicant.holderConfirmation.bodyMany') : t('applicant.holderConfirmation.bodyOne') }}
        </p>

        <div class="mt-[18px] flex flex-col gap-[10px]">
          <div
            v-for="request in awaitingHolder"
            :key="request.id"
            data-testid="holder-modal-row"
            :data-request-id="request.id"
            class="rounded-card border border-line px-4 py-[14px]"
          >
            <div data-testid="holder-modal-org" class="text-[13.5px] font-semibold text-ink">
              {{ request.legalName }}
            </div>
            <dl class="mt-[10px] grid grid-cols-[130px_minmax(0,1fr)] gap-x-[14px] gap-y-1 text-[12.5px]">
              <dt class="text-ink-muted">{{ t('applicant.holderConfirmation.country') }}</dt>
              <dd data-testid="holder-modal-country" class="text-ink-secondary">{{ countryName(request) }}</dd>
              <dt class="text-ink-muted">{{ t('applicant.holderConfirmation.kvk') }}</dt>
              <dd data-testid="holder-modal-kvk" class="text-ink-secondary">{{ kvkNumber(request) }}</dd>
            </dl>
            <div v-if="many" class="mt-3 flex flex-wrap items-center justify-between gap-3">
              <span class="text-[12.5px] text-ink-secondary">{{ t('applicant.holderConfirmation.belongs') }}</span>
              <span
                role="radiogroup"
                :aria-label="t('applicant.holderConfirmation.answerAria', { organisation: request.legalName })"
                class="inline-flex rounded-full border border-line bg-line-soft p-[3px]"
              >
                <button
                  type="button"
                  role="radio"
                  data-testid="holder-pick-yes"
                  :aria-checked="pickOf(request) === 'yes'"
                  class="min-w-[52px] rounded-full px-[14px] py-[5px] text-[12.5px] font-semibold"
                  :class="pickOf(request) === 'yes' ? 'bg-white text-accent shadow-sm' : 'text-ink-muted'"
                  @click="pick(request, 'yes')"
                >
                  {{ t('applicant.holderConfirmation.yes') }}
                </button>
                <button
                  type="button"
                  role="radio"
                  data-testid="holder-pick-no"
                  :aria-checked="pickOf(request) === 'no'"
                  class="min-w-[52px] rounded-full px-[14px] py-[5px] text-[12.5px] font-semibold"
                  :class="pickOf(request) === 'no' ? 'bg-white text-ink shadow-sm' : 'text-ink-muted'"
                  @click="pick(request, 'no')"
                >
                  {{ t('applicant.holderConfirmation.no') }}
                </button>
              </span>
            </div>
          </div>
        </div>

        <p v-if="many" data-testid="holder-modal-hint" class="mt-4 text-[12.5px] leading-[1.6] text-ink-muted">
          {{ t('applicant.holderConfirmation.hint') }}
        </p>
        <p
          v-if="holderError"
          data-testid="holder-modal-error"
          class="mt-4 rounded-tile border border-status-rejected-soft bg-status-rejected-soft px-3 py-2 text-[13px] text-status-rejected"
        >
          {{ t(errorKey) }}
        </p>
      </div>

      <div class="flex flex-wrap items-center justify-start gap-[10px] border-t border-line bg-canvas px-7 py-5">
        <template v-if="!many">
          <button
            type="button"
            data-testid="holder-modal-deny"
            :aria-disabled="saving"
            class="h-[42px] rounded-tile border border-line-strong px-5 text-[14px] font-medium text-ink aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            @click="answerSingle(false)"
          >
            {{ t('applicant.holderConfirmation.deny') }}
          </button>
          <button
            type="button"
            data-testid="holder-modal-accept"
            :aria-disabled="saving"
            class="h-[42px] rounded-tile bg-accent px-5 text-[14px] font-semibold text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            @click="answerSingle(true)"
          >
            {{ t('applicant.holderConfirmation.accept') }}
          </button>
        </template>
        <button
          v-else
          type="button"
          data-testid="holder-modal-confirm"
          :aria-disabled="saving"
          class="h-[42px] rounded-tile bg-accent px-5 text-[14px] font-semibold text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          @click="answerMany"
        >
          {{ t('applicant.holderConfirmation.confirm') }}
        </button>
      </div>
    </div>
  </div>
</template>
