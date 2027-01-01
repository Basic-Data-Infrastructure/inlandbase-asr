<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ConfirmModal from '@/components/ConfirmModal.vue'
import RadioCards, { type RadioCardOption } from '@/components/RadioCards.vue'
import { USER_ROLES } from '@/data'
import type { ParticipantInvite, ParticipantUser, UserRole } from '@/data'

/**
 * The participant admin's Invite user form, in the portals' confirm modal: a name, an email address and one role,
 * each with one line on what it does. Every field is required.
 *
 * The send stays pressable; pressing it with a problem shows the problem under its field and puts focus there. The
 * email is checked against the people already on the page: an address that already belongs to a user is
 * refused. One that was invited before (open, expired or revoked) says so while typing, and the button invites that
 * person again from here: the same row is renewed, so nobody ends up invited twice. A deactivated user's address asks to
 * reactivate them instead, with the roles they had: an invitation would not give their access back. One the association
 * deactivated is refused with that reason: only the association can reactivate them.
 */
const props = defineProps<{
  visible: boolean
  organisation: string
  /** The page's rows, to refuse an address that is already a user's or already invited. */
  users: readonly ParticipantUser[]
  /** The invitation to send again; a revoked one is invited again. */
  invitation?: ParticipantUser
  /** Set while the invitation is on its way, and when it failed. */
  sending?: boolean
  error?: string | null
}>()
const emit = defineEmits<{ cancel: []; send: [invite: ParticipantInvite, again?: ParticipantUser]; reactivate: [user: ParticipantUser] }>()

const { t } = useI18n()

const fullName = ref('')
const email = ref('')
const role = ref<UserRole | null>(null)
const pressed = ref(false)
/** Whether the form filled the name in from the address, so it goes again when the address changes. */
let nameFilledIn = false

watch(
  () => props.visible,
  (open) => {
    if (!open) return
    fullName.value = props.invitation?.fullName ?? ''
    email.value = props.invitation?.email ?? ''
    // An invitation gives one role; one that carried several leaves the choice to the admin.
    role.value = props.invitation?.roles.length === 1 ? props.invitation.roles[0]! : null
    pressed.value = false
    nameFilledIn = false
  },
  { immediate: true },
)

/** Good enough for a form: something, an @, something, a dot, something; the server checks it for real. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const sameEmail = (user: ParticipantUser) => user.email.toLocaleLowerCase() === email.value.trim().toLocaleLowerCase()

const isInvitation = (user: ParticipantUser) => user.status === 'INVITED' || user.status === 'EXPIRED' || user.status === 'REVOKED'

/** The earlier invitation to the address in the form, which Send renews: the one it opened with, or one the admin typed. */
const earlier = computed(() => (props.invitation ? [props.invitation] : props.users).find((user) => isInvitation(user) && sameEmail(user)))

/** The deactivated user whose address is in the form: Send reactivates them, so the role has no say. */
const deactivated = computed(() => props.users.find((user) => user.status === 'INACTIVE' && !user.deactivatedByAssociation && sameEmail(user)))

/** An address the page knows fills in the empty fields; another address takes a name and role filled in that way out. */
watch(() => deactivated.value ?? earlier.value, (user, previous) => {
  if (nameFilledIn && fullName.value === previous?.fullName) {
    fullName.value = ''
    role.value = null
  }
  nameFilledIn = false
  if (!user) return
  if (!fullName.value.trim()) {
    fullName.value = user.fullName
    nameFilledIn = true
  }
  if (user === earlier.value && !role.value && user.roles.length === 1) role.value = user.roles[0]!
})

/** Typing the name of someone invited before, or deactivated, fills in their address, which then shows that they were. */
function findByName() {
  if (props.invitation || email.value.trim()) return
  const name = fullName.value.trim().toLocaleLowerCase()
  const matches = props.users.filter((user) => (isInvitation(user) || user.status === 'INACTIVE') && user.fullName.toLocaleLowerCase() === name)
  if (matches.length === 1) email.value = matches[0]!.email
}

const problems = computed(() => {
  if (deactivated.value) return { fullName: null, email: null, role: null }
  const address = email.value.trim()
  const known = props.users.find((user) => user.id !== props.invitation?.id && sameEmail(user))
  return {
    fullName: fullName.value.trim() === '' ? t('participant.users.invite.errors.nameMissing') : null,
    email:
      address === ''
        ? t('participant.users.invite.errors.emailMissing')
        : !EMAIL.test(address)
          ? t('participant.users.invite.errors.emailInvalid')
          : known && isInvitation(known)
            ? // A new invitation renews theirs; moving another invitation onto it would drop that person.
              props.invitation
              ? t('participant.users.invite.errors.alreadyInvited')
              : null
            : known?.deactivatedByAssociation
              ? t('participant.users.actions.byAssociation')
              : known
                ? t('participant.users.invite.errors.alreadyUser', { organisation: props.organisation })
                : null,
    role: role.value ? null : t('participant.users.invite.errors.roleMissing'),
  }
})

const shown = (field: keyof typeof problems.value) => (pressed.value ? problems.value[field] : null)

const roleOptions = computed<RadioCardOption<UserRole>[]>(() =>
  USER_ROLES.map((value) => ({ value, label: t(`usersList.roles.${value}`), hint: t(`participant.users.invite.roleHint.${value}`) })),
)

const ids = { fullName: useId(), email: useId(), role: useId() }
/** Sending an open invitation again ends its link; an expired or revoked one has no working link to end. */
const description = computed(() => {
  if (deactivated.value) return t('participant.users.confirm.reactivate', { name: deactivated.value.fullName, organisation: props.organisation })
  return t((props.invitation ?? earlier.value)?.status === 'INVITED' ? 'participant.users.invite.resendDescription' : 'participant.users.invite.description')
})
const sendLabel = computed(() => {
  if (props.sending) return t('participant.users.invite.sending')
  if (deactivated.value) return t('participant.users.actions.reactivate')
  return t(earlier.value ? 'participant.users.invite.sendAgain' : 'participant.users.invite.send')
})
/** Someone the admin already knows: invited before, or deactivated. */
const knownPerson = computed(() => {
  if (deactivated.value) return t('participant.users.invite.reactivate')
  return earlier.value ? t('participant.users.invite.again') : null
})
const errorId = (field: keyof typeof ids) => `${ids[field]}-error`

async function send() {
  if (props.sending) return
  if (deactivated.value) {
    emit('reactivate', deactivated.value)
    return
  }
  pressed.value = true
  const first = (Object.keys(ids) as (keyof typeof ids)[]).find((field) => problems.value[field])
  if (first) {
    await nextTick()
    const target = first === 'role' ? document.querySelector<HTMLInputElement>(`[name="${ids.role}"]`) : document.getElementById(ids[first])
    target?.focus()
    return
  }
  if (!role.value) return
  emit('send', { fullName: fullName.value.trim(), email: email.value.trim(), roles: [role.value] }, earlier.value)
}

/** Fills the form in: the mock's Invite user state for a deactivated address opens this way. */
function fill(invite: ParticipantInvite) {
  fullName.value = invite.fullName
  email.value = invite.email
  role.value = invite.roles[0] ?? null
}

defineExpose({ fill })

const fieldClass = (field: keyof typeof ids) => [
  'h-(--control-h) w-full rounded-control border bg-white px-3 text-body font-normal text-ink focus:border-accent focus:outline-none',
  shown(field) ? 'border-status-rejected' : 'border-line-strong',
]
</script>

<template>
  <ConfirmModal
    :visible="props.visible"
    action="invite"
    :title="t('participant.users.invite.title')"
    :description="description"
    :confirm-label="sendLabel"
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
          @change="findByName"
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
          :aria-describedby="shown('email') ? errorId('email') : knownPerson ? `${ids.email}-again` : undefined"
          :class="fieldClass('email')"
        />
        <p v-if="shown('email')" :id="errorId('email')" data-testid="invite-user-email-error" class="text-meta text-status-rejected">
          {{ shown('email') }}
        </p>
        <p v-else-if="knownPerson" :id="`${ids.email}-again`" role="status" data-testid="invite-user-again" class="text-meta text-status-review">
          {{ knownPerson }}
        </p>
      </div>

      <RadioCards
        v-if="!deactivated"
        v-model="role"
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
