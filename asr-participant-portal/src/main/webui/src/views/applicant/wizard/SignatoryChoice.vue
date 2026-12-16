<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import ControlButton from '@/components/ControlButton.vue'
import FormField from '@/components/FormField.vue'
import RadioCards, { type RadioCardOption } from '@/components/RadioCards.vue'
import { useToasts } from '@/composables/useToasts'
import { FIELD_CONTROL } from '@/lib/formField'
import type { SignatoryInvitation } from '@/lib/signatoryInvitation'

/**
 * Step 2's first question for the requestor: who signs the application. It comes before the verification tiles,
 * because only the person who signs has to verify themselves.
 *
 * - "I sign myself": the verification tiles follow; on the upload path the requestor adds their own ID copy.
 * - "Someone else signs": the requestor gives the signatory's name and email, and that is all Step 2 asks of them.
 *   Sending first asks, in a modal, whether the address is right: a wrong address sends the invitation to a stranger.
 *   Once confirmed, a toast names the address it went to, the fields lock green and the send button greys out.
 *   Both controls are always there: "Send again" is greyed out until an invitation has gone out. Until the application
 *   is submitted, "Send again" asks first, because the current invitation then stops working (an invitation that went
 *   to a wrong address must not stay usable); then the fields open again, the name kept and the email address
 *   empty, so the address is typed fresh rather than sent again unread.
 *   An invitation that ran out shows as expired: the fields stay locked but lose their green, the send button says
 *   so, and "Send again" is the next move. It needs no confirm, because the expired link already works for nobody.
 *   It is one signatory at a time: nobody else can be appointed here. Switching to "I sign myself" after sending asks
 *   first and then withdraws the invitation, so two people never hold the right to sign.
 *
 * Next asks for a full answer: a choice, and with "someone else" the sent invitation. `missing` says Next was pressed
 * without one; the block then names what is still to do.
 *
 * MOCK DESIGN: the choice and the invitation live on the screen only; sending an invitation is a backend ask.
 */

const props = defineProps<{
  /** The organisation the signatory signs for, named in the question's lead. */
  organisation: string
  /** Next was pressed without a full answer: the block says what is still to do. */
  missing?: boolean
  /** "Ik teken zelf" was confirmed on the status page: make the switch on arrival, without asking again. */
  signSelf?: boolean
}>()

const signer = defineModel<'self' | 'other' | null>('signer', { default: null })
const invitation = defineModel<SignatoryInvitation | null>('invitation', { default: null })

const { t } = useI18n()
const toasts = useToasts()

const options = computed<RadioCardOption<'self' | 'other'>[]>(() => [
  { value: 'self', label: t('applicant.apply.verification.signatory.self'), hint: t('applicant.apply.verification.signatory.selfHint') },
  { value: 'other', label: t('applicant.apply.verification.signatory.other'), hint: t('applicant.apply.verification.signatory.otherHint') },
])

/**
 * The radio's answer on screen. It follows `signer`, except while the switch to "I sign myself" waits for its confirm;
 * Cancel puts it back, which also puts the radio back.
 */
const choice = ref(signer.value)
watch(signer, (value) => {
  choice.value = value
})
const confirmingSwitch = ref(false)
watch(choice, (value) => {
  if (value === signer.value) return
  if (value === 'self' && invitation.value !== null) confirmingSwitch.value = true
  else signer.value = value
})

/** The switch is confirmed: the invitation stops working and the requestor signs themselves. */
function confirmSwitch() {
  confirmingSwitch.value = false
  invitation.value = null
  fullName.value = ''
  email.value = ''
  pressed.value = false
  again.value = false
  signer.value = 'self'
}

function cancelSwitch() {
  confirmingSwitch.value = false
  choice.value = signer.value
}

const fullName = ref(invitation.value?.fullName ?? '')
const email = ref(invitation.value?.email ?? '')
const pressed = ref(false)
const confirming = ref(false)
const sent = computed(() => invitation.value !== null)
const expired = computed(() => invitation.value?.status === 'expired')
/** Send again was confirmed: the old invitation is gone, and the next one sent is "sent again". */
const again = ref(false)
const confirmingResend = ref(false)

/** Good enough for a form: something, an @, something, a dot, something; the server checks it for real. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const problems = computed(() => {
  const address = email.value.trim()
  return {
    fullName: fullName.value.trim() === '' ? t('applicant.apply.verification.signatory.errors.nameMissing') : null,
    email:
      address === ''
        ? t('applicant.apply.verification.signatory.errors.emailMissing')
        : !EMAIL.test(address)
          ? t('applicant.apply.verification.signatory.errors.emailInvalid')
          : null,
  }
})
const shown = (field: keyof typeof problems.value) => (pressed.value ? problems.value[field] : null)

const ids = { fullName: useId(), email: useId() }
const errorId = (field: keyof typeof ids) => `${ids[field]}-error`

/** What Next still needs from this block, if anything: shown only once Next was pressed. */
const incomplete = computed(() => {
  if (signer.value === null) return t('applicant.apply.verification.signatory.errors.choose')
  if (signer.value === 'other' && !sent.value) return t('applicant.apply.verification.signatory.errors.notSent')
  return null
})
const missingText = computed(() => (props.missing ? incomplete.value : null))

const root = ref<HTMLElement | null>(null)
/** Moves focus to what is still to do: the choice, or the invitation's first field. */
async function focusMissing() {
  await nextTick()
  if (signer.value === 'other') document.getElementById(ids.fullName)?.focus()
  else root.value?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus()
}

defineExpose({ complete: computed(() => incomplete.value === null), focusMissing })

/** Send checks the fields first, then asks to confirm the address before anything goes out. */
async function send() {
  if (sent.value) return
  pressed.value = true
  const first = (Object.keys(ids) as (keyof typeof ids)[]).find((field) => problems.value[field])
  if (first) {
    await nextTick()
    document.getElementById(ids[first])?.focus()
    return
  }
  confirming.value = true
}

function confirmSend() {
  confirming.value = false
  // The model updates through the parent, so read the name from the sent value, not back from the model.
  const sentInvitation = { fullName: fullName.value.trim(), email: email.value.trim() }
  invitation.value = sentInvitation
  const key = again.value ? 'resent' : 'toast'
  again.value = false
  toasts.push(t(`applicant.apply.verification.signatory.${key}`, { email: sentInvitation.email }), 'success')
}

/** After the confirm, the sent invitation stops working; the name stays, the email address is entered again. */
/** The confirmed switch from the status page arrives with the request's invitation; make it once that is here. */
let signSelfDone = false
watch(
  () => [props.signSelf, sent.value] as const,
  ([signSelf, isSent]) => {
    if (!signSelf || !isSent || signSelfDone) return
    signSelfDone = true
    confirmSwitch()
  },
  { immediate: true },
)

async function confirmResend() {
  confirmingResend.value = false
  invitation.value = null
  again.value = true
  email.value = ''
  pressed.value = false
  await nextTick()
  document.getElementById(ids.email)?.focus()
}
</script>

<template>
  <section ref="root" data-testid="signatory-choice" class="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 desktop:p-6">
    <div>
      <h2 class="text-panel-title font-semibold text-ink">{{ t('applicant.apply.verification.signatory.title') }}</h2>
      <p class="mt-1 text-body-sm text-ink-secondary">
        {{ t('applicant.apply.verification.signatory.lead', { organisation: props.organisation }) }}
      </p>
    </div>

    <RadioCards
      v-model="choice"
      :legend="t('applicant.apply.verification.signatory.title')"
      :options="options"
      :error="signer === null ? missingText : null"
      hide-legend
      data-testid="signatory-signer"
    />

    <!-- Someone else signs: their name and email, then send. Once sent, the fields lock green; Send again opens them. -->
    <form
      v-if="signer === 'other'"
      data-testid="signatory-invite-form"
      :data-sent="sent"
      :data-expired="expired || undefined"
      class="flex flex-col gap-4 rounded-control border border-line bg-canvas p-4"
      novalidate
      @submit.prevent="send"
    >
      <div class="grid gap-4 desktop:grid-cols-2">
        <FormField tag="div" :label="t('applicant.apply.verification.signatory.fullName')" :error="shown('fullName')" :error-id="errorId('fullName')">
          <input
            :id="ids.fullName"
            v-model="fullName"
            type="text"
            autocomplete="off"
            data-testid="signatory-name"
            :readonly="sent"
            :data-tone="sent && !expired ? 'positive' : undefined"
            :aria-label="t('applicant.apply.verification.signatory.fullName')"
            :aria-invalid="!!shown('fullName') || undefined"
            :aria-describedby="shown('fullName') ? errorId('fullName') : undefined"
            :class="FIELD_CONTROL"
          />
        </FormField>
        <FormField tag="div" :label="t('applicant.apply.verification.signatory.email')" :error="shown('email')" :error-id="errorId('email')">
          <input
            :id="ids.email"
            v-model="email"
            type="email"
            autocomplete="off"
            data-testid="signatory-email"
            :readonly="sent"
            :data-tone="sent && !expired ? 'positive' : undefined"
            :aria-label="t('applicant.apply.verification.signatory.email')"
            :aria-invalid="!!shown('email') || undefined"
            :aria-describedby="shown('email') ? errorId('email') : undefined"
            :class="FIELD_CONTROL"
          />
        </FormField>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <ControlButton type="submit" :variant="sent ? 'secondary' : 'primary'" size="md" :disabled="sent" data-testid="signatory-send">
          {{ t(`applicant.apply.verification.signatory.${expired ? 'expired' : sent ? 'sent' : 'send'}`) }}
        </ControlButton>
        <ControlButton
          :variant="expired ? 'primary' : 'secondary'"
          size="md"
          :disabled="!sent"
          data-testid="signatory-resend"
          @click="expired ? confirmResend() : (confirmingResend = true)"
        >
          {{ t('applicant.apply.verification.signatory.resend') }}
        </ControlButton>
      </div>
    </form>

    <!-- Next was pressed before the invitation went out. -->
    <p v-if="signer === 'other' && missingText" data-testid="signatory-missing" role="alert" class="text-note font-medium text-status-rejected">
      {{ missingText }}
    </p>

    <!-- Is this address right? Checked once more, because a wrong one sends the invitation to someone else. -->
    <ConfirmModal
      :visible="confirming"
      action="invite"
      :title="t('applicant.apply.verification.signatory.confirm.title')"
      :description="t('applicant.apply.verification.signatory.confirm.text')"
      :confirm-label="t('applicant.apply.verification.signatory.confirm.send')"
      :cancel-label="t('applicant.apply.verification.signatory.confirm.edit')"
      test-id="signatory-confirm"
      :test-ids="{ confirm: 'signatory-confirm-send', cancel: 'signatory-confirm-edit' }"
      @cancel="confirming = false"
      @confirm="confirmSend"
    >
      <dl class="mb-6 grid gap-1 rounded-control border border-line bg-canvas px-4 py-3">
        <dt class="sr-only">{{ t('applicant.apply.verification.signatory.fullName') }}</dt>
        <dd class="text-body text-ink-secondary">{{ fullName.trim() }}</dd>
        <dt class="sr-only">{{ t('applicant.apply.verification.signatory.email') }}</dt>
        <dd data-testid="signatory-confirm-email" class="text-panel-title font-semibold break-all text-ink">{{ email.trim() }}</dd>
      </dl>
    </ConfirmModal>

    <!-- Sending again ends the current invitation, so it asks first. -->
    <ConfirmModal
      :visible="confirmingResend"
      action="invite"
      :title="t('applicant.apply.verification.signatory.resendConfirm.title')"
      :description="t('applicant.apply.verification.signatory.resendConfirm.text', { name: invitation?.fullName ?? '' })"
      :confirm-label="t('applicant.apply.verification.signatory.resendConfirm.send')"
      :cancel-label="t('common.cancel')"
      test-id="signatory-resend-confirm"
      :test-ids="{ confirm: 'signatory-resend-confirm-send', cancel: 'signatory-resend-confirm-cancel' }"
      @cancel="confirmingResend = false"
      @confirm="confirmResend"
    />

    <!-- Signing yourself after inviting someone ends their invitation, so it asks first. -->
    <ConfirmModal
      :visible="confirmingSwitch"
      action="invite"
      :title="t('applicant.apply.verification.signatory.switchConfirm.title')"
      :description="t('applicant.apply.verification.signatory.switchConfirm.text', { name: invitation?.fullName ?? '' })"
      :confirm-label="t('applicant.apply.verification.signatory.switchConfirm.send')"
      :cancel-label="t('common.cancel')"
      test-id="signatory-switch-confirm"
      :test-ids="{ confirm: 'signatory-switch-confirm-send', cancel: 'signatory-switch-confirm-cancel' }"
      @cancel="cancelSwitch"
      @confirm="confirmSwitch"
    />
  </section>
</template>
