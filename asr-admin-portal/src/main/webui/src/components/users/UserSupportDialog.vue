<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import Checkbox from '@/components/Checkbox.vue'
import { onboardingDataSource, USER_CREDENTIALS, type UserCredential, type UserListItem } from '@/data'
import { toggleIn } from '@/lib/listFilters'
import { userDisplayName, type UserSupportAction } from '@/lib/userPresentation'

/**
 * The confirm step of a support action on one user: what happens, what stays the same, and that the user is emailed.
 * A good action emits `done` with the toast text; a failed one keeps the dialog open with a retry.
 *
 * @implNote the dialog runs the action itself, so the users page and a participant's users tab share one flow. Resetting
 * sign-in methods starts with every method the user has ticked.
 */
const props = defineProps<{
  user: UserListItem | undefined
  action: UserSupportAction | undefined
  /** The participant on screen, for the actions on the user's access to it. */
  participantId?: string
  participantName?: string
}>()
const emit = defineEmits<{ close: []; done: [message: string] }>()

const { t } = useI18n()
const titleId = useId()

const pending = ref(false)
const failed = ref(false)
/** The sign-in methods ticked for removal. */
const chosen = ref<Set<UserCredential>>(new Set())
/** Why access is revoked: required, and kept in the audit log. */
const reason = ref('')
const reasonId = useId()

watch(
  () => [props.user, props.action] as const,
  ([user]) => {
    pending.value = false
    failed.value = false
    reason.value = ''
    chosen.value = new Set(user?.credentials ?? [])
  },
  { immediate: true },
)

/** What differs per action: the call it makes, what it leaves alone, and its toast. */
const ACTION: Record<
  UserSupportAction,
  { run: (user: UserListItem, credentials: UserCredential[]) => Promise<void>; keeps?: string; toast: (user: UserListItem) => string }
> = {
  passwordReset: {
    run: (user) => onboardingDataSource.forceUserPasswordReset(user.id),
    toast: (user) => t('usersList.toast.passwordReset', { email: user.email }),
  },
  credentialsReset: {
    run: (user, credentials) => onboardingDataSource.resetUserCredentials(user.id, credentials),
    keeps: 'usersList.dialog.keepsPassword',
    toast: (user) => t('usersList.toast.credentialsReset', { name: userDisplayName(user) }),
  },
  resendInvitation: {
    run: (user) => onboardingDataSource.resendUserInvitation(user.id),
    toast: (user) => t('usersList.toast.resendInvitation', { email: user.email }),
  },
  revokeAccess: {
    run: (user) => onboardingDataSource.revokeUserAccess(user.id, props.participantId ?? '', reason.value.trim()),
    toast: (user) => t('usersList.toast.revokeAccess', { name: userDisplayName(user) }),
  },
}

const name = computed(() => (props.user ? userDisplayName(props.user) : ''))
/** The user's sign-in methods, in one fixed order. */
const credentials = computed(() => USER_CREDENTIALS.filter((credential) => props.user?.credentials.includes(credential)))
/** Every participant of a user who has more than one: one account, so the action reaches all of them. */
const sharedMemberships = computed(() => (props.user && props.user.memberships.length > 1 ? props.user.memberships : []))
const canConfirm = computed(
  () =>
    !pending.value &&
    (props.action !== 'credentialsReset' || chosen.value.size > 0) &&
    (props.action !== 'revokeAccess' || reason.value.trim() !== ''),
)

async function confirm() {
  const { user, action } = props
  if (!user || !action || !canConfirm.value) return
  pending.value = true
  failed.value = false
  try {
    await ACTION[action].run(user, [...chosen.value])
    emit('done', ACTION[action].toast(user))
  } catch {
    failed.value = true
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <Dialog
    :visible="!!props.user && !!props.action"
    modal
    dismissable-mask
    append-to="self"
    :draggable="false"
    :show-header="false"
    data-testid="user-support-dialog"
    :aria-labelledby="titleId"
    :pt="{ mask: { 'data-testid': 'user-support-dialog-mask' } }"
    class="w-full max-w-modal rounded-modal p-8 shadow-modal"
    @update:visible="(value: boolean) => { if (!value) emit('close') }"
  >
    <div v-if="props.user && props.action">
      <div class="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-line-soft" aria-hidden="true">
        <!-- A key for the password, a shield for the second sign-in step. -->
        <svg v-if="props.action === 'resendInvitation'" width="20" height="20" viewBox="0 0 24 24" fill="none" class="stroke-ink-secondary" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m22 7-10 6L2 7" />
        </svg>
        <svg v-else-if="props.action === 'revokeAccess'" width="20" height="20" viewBox="0 0 24 24" fill="none" class="stroke-status-rejected" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="m5.7 5.7 12.6 12.6" />
        </svg>
        <svg v-else-if="props.action === 'passwordReset'" width="20" height="20" viewBox="0 0 24 24" fill="none" class="stroke-ink-secondary" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="8" cy="15" r="4" />
          <path d="m11 12 9-9M17 6l3 3M15 8l2 2" />
        </svg>
        <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" class="stroke-ink-secondary" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      </div>
      <h2 :id="titleId" data-testid="user-support-title" class="mb-2 text-modal-title font-bold tracking-title-soft">
        {{ t(`usersList.dialog.${props.action}.title`) }}
      </h2>
      <p data-testid="user-support-text" class="text-body leading-relaxed text-ink-secondary">
        {{ t(`usersList.dialog.${props.action}.text`, { name, participant: props.participantName ?? '' }) }}
        <template v-if="ACTION[props.action].keeps">{{ t(ACTION[props.action].keeps!) }}</template>
      </p>

      <div v-if="props.action === 'revokeAccess'" class="mt-5 flex flex-col gap-1.5">
        <label :for="reasonId" class="text-label font-medium">
          {{ t('usersList.dialog.revokeAccess.reasonLabel') }}
        </label>
        <textarea
          :id="reasonId"
          v-model="reason"
          data-testid="user-support-reason"
          rows="3"
          required
          class="rounded-control border border-line-strong p-3 text-body"
        />
      </div>

      <fieldset v-if="props.action === 'credentialsReset'" class="mt-5 flex flex-col gap-2.5" data-testid="user-support-credentials">
        <legend class="mb-2 text-label font-medium">{{ t('usersList.dialog.credentialsReset.legend') }}</legend>
        <label v-for="credential in credentials" :key="credential" class="flex cursor-pointer items-center gap-2.5 text-body">
          <Checkbox
            :data-testid="`user-support-credential-${credential}`"
            :model-value="chosen.has(credential)"
            @update:model-value="chosen = toggleIn(chosen, credential, $event)"
          />
          {{ t(`usersList.credentials.${credential}`) }}
        </label>
      </fieldset>

      <!-- One account, however many participants: say so, or the admin may think the reset stays with one of them. -->
      <p v-if="sharedMemberships.length" data-testid="user-support-participants" class="mt-4 text-meta leading-relaxed text-ink-secondary">
        {{
          t('usersList.dialog.severalParticipants', {
            count: sharedMemberships.length,
            names: sharedMemberships.map((membership) => membership.participantName ?? membership.participantId).join(', '),
          })
        }}
      </p>
      <p v-if="props.action !== 'passwordReset'" class="mt-4 text-meta text-ink-muted">{{ t('usersList.dialog.notice', { email: props.user.email }) }}</p>

      <p
        v-if="failed"
        data-testid="user-support-error"
        role="alert"
        class="mt-4 rounded-row bg-status-rejected-soft px-3 py-2.5 text-label font-medium text-status-rejected"
      >
        {{ t('usersList.dialog.failed', { name }) }}
      </p>

      <div class="mt-6 flex justify-start gap-2.5">
        <button
          type="button"
          data-testid="user-support-cancel"
          class="h-(--control-h-md) cursor-pointer rounded-control border border-line-strong bg-white px-4.5 text-body font-medium"
          @click="emit('close')"
        >
          {{ t('usersList.dialog.cancel') }}
        </button>
        <button
          type="button"
          data-testid="user-support-confirm"
          class="h-(--control-h-md) cursor-pointer rounded-control bg-accent px-5 text-body font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!canConfirm"
          @click="confirm"
        >
          {{ failed ? t('usersList.dialog.retry') : t(`usersList.dialog.${props.action}.confirm`) }}
        </button>
      </div>
    </div>
  </Dialog>
</template>
