<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import RadioCards, { type RadioCardOption } from '@/components/RadioCards.vue'
import { USER_ROLES } from '@/data'
import type { ParticipantInvite, ParticipantUser, UserRole } from '@/data'

/**
 * The participant admin's Invite user form, in the portals' confirm modal: a name, an email address and at least one
 * role, each with one line on what it does. Every field is required.
 *
 * The send stays pressable; pressing it with a problem shows the problem under its field and puts focus there. The
 * email is checked against the people already on the page: an address that already belongs to a user, or to an open
 * invitation, is refused, so nobody ends up invited twice.
 */
const props = defineProps<{
  visible: boolean
  organisation: string
  /** The page's rows, to refuse an address that is already a user's or already invited. */
  users: readonly ParticipantUser[]
  invitation?: ParticipantUser
  /** Set while the invitation is on its way, and when it failed. */
  sending?: boolean
  error?: string | null
}>()
const emit = defineEmits<{ cancel: []; send: [invite: ParticipantInvite] }>()

const { t } = useI18n()

const fullName = ref('')
const email = ref('')
const roles = ref<UserRole[]>([])
const pressed = ref(false)

watch(
  () => props.visible,
  (open) => {
    if (!open) return
    fullName.value = props.invitation?.fullName ?? ''
    email.value = props.invitation?.email ?? ''
    roles.value = [...(props.invitation?.roles ?? [])]
    pressed.value = false
  },
  { immediate: true },
)

/** Good enough for a form: something, an @, something, a dot, something; the server checks it for real. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const sameEmail = (user: ParticipantUser) => user.email.toLocaleLowerCase() === email.value.trim().toLocaleLowerCase()

const problems = computed(() => {
  const address = email.value.trim()
  const known = props.users.find((user) => user.id !== props.invitation?.id && sameEmail(user))
  return {
    fullName: fullName.value.trim() === '' ? t('participant.users.invite.errors.nameMissing') : null,
    email:
      address === ''
        ? t('participant.users.invite.errors.emailMissing')
        : !EMAIL.test(address)
          ? t('participant.users.invite.errors.emailInvalid')
          : known?.status === 'INVITED'
            ? t('participant.users.invite.errors.alreadyInvited')
            : known
              ? t('participant.users.invite.errors.alreadyUser', { organisation: props.organisation })
              : null,
    role: roles.value.length === 0 ? t('participant.users.invite.errors.roleMissing') : null,
  }
})

const shown = (field: keyof typeof problems.value) => (pressed.value ? problems.value[field] : null)

const roleOptions = computed<RadioCardOption<UserRole>[]>(() =>
  USER_ROLES.map((value) => ({ value, label: t(`usersList.roles.${value}`), hint: t(`participant.users.invite.roleHint.${value}`) })),
)

const ids = { fullName: useId(), email: useId(), role: useId() }
const errorId = (field: keyof typeof ids) => `${ids[field]}-error`

async function send() {
  if (props.sending) return
  pressed.value = true
  const first = (Object.keys(ids) as (keyof typeof ids)[]).find((field) => problems.value[field])
  if (first) {
    await nextTick()
    const target = first === 'role' ? document.querySelector<HTMLInputElement>(`[name="${ids.role}"]`) : document.getElementById(ids[first])
    target?.focus()
    return
  }
  emit('send', { fullName: fullName.value.trim(), email: email.value.trim(), roles: roles.value })
}

const fieldClass = (field: keyof typeof ids) => [
  'h-(--control-h) w-full rounded-control border bg-white px-3 text-body font-normal text-ink focus:border-accent focus:outline-none',
  shown(field) ? 'border-status-rejected' : 'border-line-strong',
]
</script>

<template>
  <ConfirmModal
    :visible="props.visible"
    action="invite"
    :title="t(props.invitation ? 'participant.users.actions.resendInvitation' : 'participant.users.invite.title')"
    :description="t('participant.users.invite.description')"
    :confirm-label="props.sending ? t('participant.users.invite.sending') : t('participant.users.invite.send')"
    :cancel-label="t('participant.users.invite.cancel')"
    :disabled="props.sending"
    :error="props.error"
    test-id="invite-user-modal"
    :test-ids="{ confirm: 'invite-user-send', cancel: 'invite-user-cancel', error: 'invite-user-error' }"
    @cancel="emit('cancel')"
    @confirm="send"
  >
    <form class="mb-6 flex flex-col gap-4" novalidate @submit.prevent="send">
      <div class="flex flex-col gap-1.5">
        <label :for="ids.fullName" class="text-label font-medium text-ink">{{ t('participant.users.invite.fullName') }}</label>
        <input
          :id="ids.fullName"
          v-model="fullName"
          type="text"
          autocomplete="off"
          data-testid="invite-user-name"
          :aria-invalid="!!shown('fullName')"
          :aria-describedby="shown('fullName') ? errorId('fullName') : undefined"
          :class="fieldClass('fullName')"
        />
        <p v-if="shown('fullName')" :id="errorId('fullName')" class="text-meta text-status-rejected">{{ shown('fullName') }}</p>
      </div>

      <div class="flex flex-col gap-1.5">
        <label :for="ids.email" class="text-label font-medium text-ink">{{ t('participant.users.invite.email') }}</label>
        <input
          :id="ids.email"
          v-model="email"
          type="email"
          autocomplete="off"
          data-testid="invite-user-email"
          :placeholder="t('participant.users.invite.emailPlaceholder')"
          :aria-invalid="!!shown('email')"
          :aria-describedby="shown('email') ? errorId('email') : undefined"
          :class="fieldClass('email')"
        />
        <p v-if="shown('email')" :id="errorId('email')" data-testid="invite-user-email-error" class="text-meta text-status-rejected">
          {{ shown('email') }}
        </p>
      </div>

      <RadioCards
        v-model="roles"
        multiple
        :legend="t('participant.users.invite.role')"
        :name="ids.role"
        :options="roleOptions"
        :error="shown('role')"
        data-testid="invite-user-role"
      />
      <!-- Enter in a field sends, as in any form; the modal's own button is the visible one. -->
      <button type="submit" class="hidden" tabindex="-1" aria-hidden="true" />
    </form>
  </ConfirmModal>
</template>
