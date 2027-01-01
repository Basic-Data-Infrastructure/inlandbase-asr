<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import ActionNotice from '@/components/ActionNotice.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import type { ConfirmationAction } from '@/components/ConfirmationBadge.vue'
import ControlButton from '@/components/ControlButton.vue'
import InviteUserModal from '@/components/users/InviteUserModal.vue'
import OrgUserActionsMenu, { type OrgUserAction } from '@/components/users/OrgUserActionsMenu.vue'
import EmptyState from '@/components/EmptyState.vue'
import RadioCards from '@/components/RadioCards.vue'
import ParticipantSuspendedBanner from '@/components/ParticipantSuspendedBanner.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import FilterButton from '@/components/filters/FilterButton.vue'
import FilterChips from '@/components/filters/FilterChips.vue'
import FilterOption from '@/components/filters/FilterOption.vue'
import SearchField from '@/components/filters/SearchField.vue'
import type { FilterChip } from '@/components/filters/filterChip'
import DetailsModal from '@/components/DetailsModal.vue'
import UsersTable from '@/components/users/UsersTable.vue'
import type { UsersTableColumn } from '@/components/users/usersTable'
import { participantUserDetails, participantUserChip, participantUserRoles, passwordResetBlockedBy, passwordResetOpen } from '@/components/users/participantUserDetails'
import { DEACTIVATION_REASON_MAX_LENGTH, hasParticipantAdminRights, onboardingDataSource, PARTICIPANT_USER_STATUSES, USER_ROLES } from '@/data'
import { isMockBuild } from '@/data/dataSource'
import type { ParticipantInvite, ParticipantUser, ParticipantUserChange, ParticipantUserStatus, UserRole } from '@/data'
import { formatDate } from '@/lib/format'
import { foldText } from '@/lib/searchText'
import { toggleIn } from '@/lib/setToggle'
import { useParticipantsStore } from '@/stores/participants'

/*
 * "Users": who has access to the caller's organisation or is invited to it, with their roles and status. One page for
 * every role: a participant admin also sees inactive users and the Invite user button, and acts on the rows. Search and filters, and the table, are the admin portal users page's.
 *
 * No endpoint lists them yet (a backend ask): the real seam answers `undefined`, and the page then says it is not
 * available.
 */
const props = defineProps<{ participantId?: string }>()

type LoadStatus = 'loading' | 'ready' | 'unavailable' | 'error'

const { t, locale } = useI18n()
const participants = useParticipantsStore()

const status = ref<LoadStatus>('loading')
const users = ref<ParticipantUser[]>([])
const viewerId = ref<string | null>(null)

const participantId = computed(() => props.participantId || participants.soleParticipantId)
const organisationName = computed(
  () => participants.summaries.find((summary) => summary.participantId === participantId.value)?.legalName ?? '',
)

/** Reads the users; `quiet` keeps the table on screen while it refreshes after an invitation. */
async function load({ quiet = false } = {}) {
  await participants.ensureLoaded()
  const id = participantId.value
  if (!id) {
    status.value = 'unavailable'
    return
  }
  if (!quiet) status.value = 'loading'
  try {
    const listed = await onboardingDataSource.listMyParticipantUsers(id)
    users.value = listed?.users ?? []
    viewerId.value = listed?.viewerId ?? null
    status.value = listed ? 'ready' : 'unavailable'
  } catch {
    status.value = 'error'
  }
}

watch(participantId, () => load(), { immediate: true })

const viewer = computed(() => users.value.find((user) => user.id === viewerId.value))
/**
 * Only someone with a participant admin's rights (a participant admin or a signatory) sees inactive users, and invites
 * and changes users; the server sends the rows.
 */
const isAdmin = computed(() => (viewer.value ? hasParticipantAdminRights(viewer.value.roles) : false))
const isSuspended = computed(() => participants.isSuspended(participantId.value))

// --- filters ---------------------------------------------------------------

const search = ref('')
const roleFilter = ref<Set<UserRole>>(new Set())
const statusFilter = ref<Set<ParticipantUserStatus>>(new Set())
const roleMenu = ref(false)
const statusMenu = ref(false)

const lower = (value: string) => value.toLocaleLowerCase(locale.value)

function matchesSearch(user: ParticipantUser): boolean {
  const query = foldText(search.value.trim())
  return query === '' || foldText(user.fullName).includes(query) || foldText(user.email).includes(query)
}

const passesRole = (user: ParticipantUser) => roleFilter.value.size === 0 || user.roles.some((role) => roleFilter.value.has(role))
const passesStatus = (user: ParticipantUser) => statusFilter.value.size === 0 || statusFilter.value.has(user.status)

const searched = computed(() => users.value.filter(matchesSearch))
/** How many rows an option would show: the other filter stays on, the option's own filter is set to it. */
const roleCount = (role: UserRole) => searched.value.filter((user) => passesStatus(user) && user.roles.includes(role)).length
const statusCount = (key: ParticipantUserStatus) => searched.value.filter((user) => passesRole(user) && user.status === key).length

const statusOptions = computed(() => PARTICIPANT_USER_STATUSES.filter((key) => users.value.some((user) => user.status === key)))

const chips = computed<FilterChip[]>(() => {
  const out: FilterChip[] = []
  if (roleFilter.value.size) {
    out.push({
      key: 'role',
      name: t('usersList.filters.role'),
      values: USER_ROLES.filter((role) => roleFilter.value.has(role)).map((role) => t(`usersList.roles.${role}`)),
      remove: () => (roleFilter.value = new Set()),
    })
  }
  if (statusFilter.value.size) {
    out.push({
      key: 'status',
      name: t('usersList.filters.status'),
      values: PARTICIPANT_USER_STATUSES.filter((key) => statusFilter.value.has(key)).map((key) => t(`usersList.status.${key}`)),
      remove: () => (statusFilter.value = new Set()),
    })
  }
  return out
})

const anythingOn = computed(() => chips.value.length > 0 || search.value.trim() !== '')

const searchField = ref<InstanceType<typeof SearchField> | null>(null)

function clearAll() {
  search.value = ''
  roleFilter.value = new Set()
  statusFilter.value = new Set()
  searchField.value?.focus()
}

// --- rows -------------------------------------------------------------------

const day = (iso: string) => formatDate(iso, locale.value)

const columns = computed<UsersTableColumn<(typeof rows.value)[number]>[]>(() => {
  const user: UsersTableColumn<(typeof rows.value)[number]> = {
    key: 'user',
    label: t('participant.users.columns.user'),
    sortValue: (row) => lower(row.name),
  }
  const role = { key: 'role', label: t('participant.users.columns.role') } as const
  const joined: UsersTableColumn<(typeof rows.value)[number]> = {
    key: 'joined',
    label: t('participant.users.columns.joined'),
    // Invitations sort on the day they went out, alongside newly joined users.
    sortValue: ({ user }) => user.joinedAt ?? user.invitedAt,
  }
  const status = { key: 'status', label: t('participant.users.columns.status') } as const
  // Only an inactive user has a signal, and only an admin sees inactive users.
  return isAdmin.value
    ? [user, { key: 'signals', label: t('participant.users.columns.signals') }, role, status, joined]
    : [user, role, status, joined]
})

const rows = computed(() =>
  searched.value.filter((user) => passesRole(user) && passesStatus(user)).map((user) => ({
    user,
    id: user.id,
    name: user.fullName,
    email: user.email,
    roles: participantUserRoles(user, t),
    status: participantUserChip(user),
    isSelf: user.id === viewerId.value,
    deactivated: deactivationText(user),
    resetPending: passwordResetOpen(user),
    joined: user.joinedAt ? day(user.joinedAt) : user.invitedAt ? t('usersList.invitedOn', { date: day(user.invitedAt) }) : undefined,
  })),
)

/** The deactivation mark's tooltip: when, and the reason the admin typed. */
function deactivationText(user: ParticipantUser): string | null {
  if (user.status !== 'INACTIVE' || !user.deactivatedAt) return null
  const date = day(user.deactivatedAt)
  return user.deactivationReason
    ? t('participant.users.deactivatedWithReason', { date, reason: user.deactivationReason })
    : t('participant.users.deactivated', { date })
}

/**
 * The organisation's only active participant admin cannot lose that role or be deactivated.
 * An invited admin does not count until they accept.
 */
const activeAdmins = computed(() => users.value.filter((user) => user.status === 'ACTIVE' && user.roles.includes('PARTICIPANT_ADMIN')))
const isLastAdmin = (user: ParticipantUser) => activeAdmins.value.length === 1 && activeAdmins.value[0]!.id === user.id

// --- details ------------------------------------------------------------------

const route = useRoute()
const router = useRouter()

/**
 * The open user's details, in the URL (`?user=<id>`), so the mock toolbar and Design Preview can link straight to one.
 * Only the participant admin opens them: everyone else sees the list and acts on nobody.
 */
const openUserId = computed(() => (typeof route.query.user === 'string' ? route.query.user : null))
const openUser = computed(() => (isAdmin.value && openUserId.value ? users.value.find((user) => user.id === openUserId.value) : undefined))

const detail = computed(() => openUser.value && participantUserDetails(openUser.value, openUser.value.id === viewerId.value, t, locale.value))

function openDetails(user: ParticipantUser) {
  void router.replace({ query: { ...route.query, user: user.id } })
}

function closeDetails() {
  const query = { ...route.query }
  delete query.user
  void router.replace({ query })
}

// --- row actions -------------------------------------------------------------

type ConfirmedAction = Exclude<OrgUserAction, 'resendInvitation' | 'inviteAgain'>

const badgeFor: Record<ConfirmedAction, ConfirmationAction> = {
  changeRole: 'changeRole',
  passwordReset: 'passwordReset',
  deactivate: 'suspend',
  revokeInvitation: 'reject',
  reactivate: 'reactivate',
}
const confirmation = ref<{ user: ParticipantUser; action: ConfirmedAction } | null>(null)
/** The password reset did not go through: its dialog stays open, says so and offers a retry. */
const resetFailed = ref(false)
const newRoles = ref<UserRole[]>([])
/**
 * Why the user is deactivated (required) or reactivated (optional): at most 200 characters, kept on the user for the
 * participant admins.
 */
const reason = ref('')
const reasonPressed = ref(false)
const reasonError = computed(() =>
  confirmation.value?.action === 'deactivate' && reasonPressed.value && reason.value.trim() === ''
    ? t('participant.users.deactivateReason.missing')
    : null,
)
const rolesPressed = ref(false)
const roleGroupName = useId()
const changingUser = ref(false)
const roleOptions = computed(() => {
  const selected = confirmation.value
  const lockAdmin = selected?.action === 'changeRole' && isLastAdmin(selected.user)
  return USER_ROLES.map((value) => ({
    value,
    label: t(`usersList.roles.${value}`),
    hint: t(`participant.users.invite.roleHint.${value}`),
    disabledReason: lockAdmin && value === 'PARTICIPANT_ADMIN' ? t('participant.users.actions.lastAdmin') : undefined,
  }))
})
const changingOwnRole = computed(() => confirmation.value?.action === 'changeRole' && confirmation.value.user.id === viewerId.value)
const roleError = computed(() =>
  rolesPressed.value && !newRoles.value.length ? t('participant.users.confirm.roleMissing') : null,
)
const confirmationDescription = computed(() => {
  const selected = confirmation.value
  if (!selected) return ''
  if (selected.action === 'passwordReset') {
    return t('usersList.dialog.passwordReset.text', { name: selected.user.fullName })
  }
  const key = changingOwnRole.value ? 'changeOwnRole' : selected.action
  return t(`participant.users.confirm.${key}`, { name: selected.user.fullName, organisation: organisationName.value })
})
const confirmationTitle = computed(() => {
  const selected = confirmation.value
  if (!selected) return ''
  if (selected.action === 'passwordReset') return t('usersList.dialog.passwordReset.title')
  return t(`participant.users.actions.${changingOwnRole.value ? 'changeOwnRole' : selected.action}`)
})
const confirmLabel = computed(() => {
  const selected = confirmation.value
  if (!selected) return ''
  if (selected.action !== 'passwordReset') return t(`participant.users.actions.${selected.action}`)
  return t(`usersList.dialog.${resetFailed.value ? 'retry' : 'passwordReset.confirm'}`)
})
const confirmDisabled = computed(() => {
  const selected = confirmation.value
  if (selected?.action === 'passwordReset') return changingUser.value
  return selected?.action === 'changeRole'
    && newRoles.value.length > 0
    && newRoles.value.length === selected.user.roles.length
    && newRoles.value.every((role) => selected.user.roles.includes(role))
})

const notice = ref<{ text: string; ok: boolean } | null>(null)
let noticeTimer: ReturnType<typeof setTimeout> | undefined

function showNotice(text: string, ok: boolean) {
  clearTimeout(noticeTimer)
  notice.value = { text, ok }
  noticeTimer = setTimeout(() => (notice.value = null), ok ? 2600 : 5000)
}

onUnmounted(() => clearTimeout(noticeTimer))

function onAction(user: ParticipantUser, action: OrgUserAction) {
  if (changingUser.value || isSuspended.value) return
  if (action === 'resendInvitation' || action === 'inviteAgain') {
    openInvite(user)
    return
  }
  newRoles.value = [...user.roles]
  rolesPressed.value = false
  reason.value = ''
  reasonPressed.value = false
  resetFailed.value = false
  confirmation.value = { user, action }
}

/** Closes the confirmation, and drops the link that opened it, so a reload does not open it again. */
function closeConfirmation() {
  confirmation.value = null
  if (!ACTION_QUERY.some((key) => key in route.query)) return
  const query = { ...route.query }
  for (const key of ACTION_QUERY) delete query[key]
  void router.replace({ query })
}

async function confirmAction() {
  const selected = confirmation.value
  if (!selected || confirmDisabled.value) return
  const { user, action } = selected
  if (action === 'passwordReset') {
    await forcePasswordReset(user)
    return
  }
  if (action === 'changeRole') {
    if (!newRoles.value.length) {
      rolesPressed.value = true
      await nextTick()
      document.querySelector<HTMLInputElement>(`[name="${roleGroupName}"]:enabled`)?.focus()
      return
    }
    void changeUser(user, { kind: action, roles: newRoles.value })
  } else if (action === 'deactivate') {
    // The send stays pressable: pressed without a reason, it says so under the field and puts focus there.
    if (reason.value.trim() === '') {
      reasonPressed.value = true
      await nextTick()
      document.querySelector<HTMLTextAreaElement>('[data-testid="deactivate-reason"]')?.focus()
      return
    }
    void changeUser(user, { kind: action, reason: reason.value.trim() })
  } else if (action === 'reactivate') {
    void changeUser(user, { kind: action, reason: reason.value.trim() || undefined })
  } else {
    void changeUser(user, { kind: action })
  }
  closeConfirmation()
}

async function changeUser(user: ParticipantUser, change: ParticipantUserChange) {
  const id = participantId.value
  if (!id || changingUser.value) return
  changingUser.value = true
  try {
    await onboardingDataSource.changeParticipantUser(id, user.id, change)
    await load({ quiet: true })
    showNotice(t(`participant.users.notice.${change.kind}`, { name: user.fullName }), true)
  } catch {
    showNotice(t('participant.users.notice.failed'), false)
  } finally {
    changingUser.value = false
  }
}

/** Runs from its open dialog, as in the admin portal: only a reset that went through closes it. */
async function forcePasswordReset(user: ParticipantUser) {
  const id = participantId.value
  if (!id || changingUser.value) return
  changingUser.value = true
  resetFailed.value = false
  try {
    await onboardingDataSource.changeParticipantUser(id, user.id, { kind: 'passwordReset' })
    closeConfirmation()
    await load({ quiet: true })
    showNotice(t('usersList.toast.passwordReset', { email: user.email }), true)
  } catch {
    // Closed while the reset ran: the dialog can no longer say it, so the notice does.
    if (confirmation.value) resetFailed.value = true
    else showNotice(t('participant.users.notice.failed'), false)
  } finally {
    changingUser.value = false
  }
}

// --- invite -------------------------------------------------------------------

/**
 * `?invite=1` opens the form, so the mock toolbar and Design Preview can link straight to it. In the mock build,
 * `?invite=deactivated` opens it filled in with a deactivated user's address, which offers to reactivate them.
 */
const inviteOpen = ref(route.query.invite === '1' || route.query.invite === 'deactivated')
const inviteModal = ref<InstanceType<typeof InviteUserModal> | null>(null)
const invitationToReplace = ref<ParticipantUser>()
const inviteSending = ref(false)
const inviteError = ref<string | null>(null)

function openInvite(invitation?: ParticipantUser) {
  invitationToReplace.value = invitation
  inviteError.value = null
  inviteOpen.value = true
}

watch([() => route.query.changeOwnRole, status], ([requested, loadStatus]) => {
  if (requested !== '1' || loadStatus === 'loading') return
  const query = { ...route.query }
  delete query.changeOwnRole
  void router.replace({ query })
  if (loadStatus !== 'ready' || !isAdmin.value || viewer.value?.status !== 'ACTIVE') return
  inviteOpen.value = false
  onAction(viewer.value, 'changeRole')
}, { immediate: true })

/**
 * `?deactivate=<id>`, `?reactivate=<id>` and `?passwordReset=<id>` open that confirmation for that user, so the mock toolbar and Design
 * Preview can link straight to it. In the mock build, `&reason=typed` fills a reason in and `&reason=missing` presses
 * Deactivate without one, for the dialog's filled and error states; `&failed=1` presses Force reset.
 */
const ACTION_QUERY = ['deactivate', 'reactivate', 'passwordReset', 'reason', 'failed'] as const
const SAMPLE_REASON = 'Moved to another team and no longer works on the register.'

watch([() => route.query.deactivate, () => route.query.reactivate, () => route.query.passwordReset, status], async ([deactivateId, reactivateId, resetId, loadStatus]) => {
  if (loadStatus !== 'ready' || !isAdmin.value || confirmation.value) return
  const action = typeof deactivateId === 'string'
    ? 'deactivate'
    : typeof reactivateId === 'string' ? 'reactivate' : typeof resetId === 'string' ? 'passwordReset' : null
  const user = users.value.find((row) => row.id === (deactivateId ?? reactivateId ?? resetId))
  if (!action || !user || isSuspended.value) return
  const isSelf = user.id === viewerId.value
  const allowed = action === 'deactivate'
    ? user.status === 'ACTIVE' && !isSelf && !isLastAdmin(user)
    : action === 'passwordReset' ? !passwordResetBlockedBy(user, isSelf) : user.status === 'INACTIVE' && !user.deactivatedByAssociation
  if (!allowed) return
  onAction(user, action)
  if (!isMockBuild(import.meta.env)) return
  if (action === 'passwordReset' && route.query.failed === '1') await confirmAction()
  if (action !== 'deactivate') return
  if (route.query.reason === 'typed') reason.value = SAMPLE_REASON
  if (route.query.reason === 'missing') await confirmAction()
}, { immediate: true })

/** The form's address belongs to a deactivated user: they get their access back, with the roles they had. */
async function reactivateFromInvite(user: ParticipantUser) {
  if (changingUser.value) return
  inviteOpen.value = false
  await changeUser(user, { kind: 'reactivate' })
}

async function sendInvite(invite: ParticipantInvite, again?: ParticipantUser) {
  const id = participantId.value
  if (!id || inviteSending.value) return
  const existing = invitationToReplace.value ?? again
  inviteSending.value = true
  inviteError.value = null
  try {
    if (existing) {
      await onboardingDataSource.changeParticipantUser(id, existing.id, { kind: 'resendInvitation', invite })
    } else {
      await onboardingDataSource.inviteParticipantUser(id, invite)
    }
    inviteOpen.value = false
    await load({ quiet: true })
    showNotice(t('participant.users.notice.invite', { name: invite.fullName }), true)
  } catch {
    inviteError.value = t('participant.users.invite.errors.failed')
  } finally {
    inviteSending.value = false
  }
}

if (isMockBuild(import.meta.env)) {
  watch([status, inviteModal], async ([loadStatus, modal]) => {
    if (loadStatus !== 'ready' || !modal || route.query.invite !== 'deactivated') return
    const inactive = users.value.find((user) => user.status === 'INACTIVE')
    if (!inactive) return
    await nextTick()
    modal.fill({ fullName: inactive.fullName, email: inactive.email, roles: inactive.roles })
  })
}

/** Nobody but the viewer has access yet: the table shows their own row, and says so under it. */
const alone = computed(() => status.value === 'ready' && users.value.every((user) => user.id === viewerId.value))
</script>

<template>
  <div data-testid="participant-users" class="px-3 py-5 desktop:px-7 desktop:py-7 wide:px-10 wide:py-8">
    <ParticipantSuspendedBanner :participant-id="participantId" />

    <div class="mb-6 flex flex-wrap items-start justify-between gap-5">
      <div>
        <h1 class="text-page-title font-bold tracking-title text-ink">{{ t('participant.users.title') }}</h1>
        <p v-if="organisationName" class="mt-1 text-lead text-ink-secondary">
          {{ t('participant.users.lead', { organisation: organisationName }) }}
        </p>
      </div>
      <ControlButton v-if="isAdmin && !isSuspended" variant="primary" size="md" icon="plus" data-testid="invite-user-button" @click="openInvite()">
        {{ t('participant.users.inviteButton') }}
      </ControlButton>
    </div>

    <ServiceUnavailable v-if="status === 'error'" @retry="load()" />

    <div v-else-if="status === 'unavailable'" class="rounded-card border border-line bg-white">
      <EmptyState data-testid="participant-users-unavailable" :heading="t('participant.users.unavailableTitle')" :hint="t('participant.users.unavailable')" />
    </div>

    <template v-else>
      <!-- Alone in the organisation there is nothing to search or filter. -->
      <div v-if="!alone" class="flex flex-wrap items-center gap-2" data-testid="filter-bar">
        <SearchField ref="searchField" v-model="search" class="w-64" :placeholder="t('usersList.searchPlaceholder')" :label="t('usersList.searchLabel')" />

        <FilterButton v-model:open="roleMenu" :label="t('usersList.filters.role')" :count="roleFilter.size" data-testid="filter-role">
          <FilterOption
            v-for="role in USER_ROLES"
            :key="role"
            :checked="roleFilter.has(role)"
            :count="roleCount(role)"
            @change="roleFilter = toggleIn(roleFilter, role, $event)"
          >
            {{ t(`usersList.roles.${role}`) }}
          </FilterOption>
        </FilterButton>

        <FilterButton
          v-model:open="statusMenu"
          :label="t('usersList.filters.status')"
          :count="statusFilter.size"
          data-testid="filter-status"
        >
          <FilterOption
            v-for="key in statusOptions"
            :key="key"
            :checked="statusFilter.has(key)"
            :count="statusCount(key)"
            @change="statusFilter = toggleIn(statusFilter, key, $event)"
          >
            {{ t(`usersList.status.${key}`) }}
          </FilterOption>
        </FilterButton>
      </div>

      <FilterChips
        v-if="!alone"
        :result-text="t('usersList.resultCount', { count: rows.length }, rows.length)"
        :chips="chips"
        :clearable="anythingOn"
        @clear-all="clearAll"
      />

      <UsersTable
        :rows="rows"
        :columns="columns"
        :layout="isAdmin ? 'organization' : 'member'"
        :openable="isAdmin"
        :loading="status === 'loading'"
        :initial-sort="{ key: 'joined', direction: 'desc' }"
        :class="{ 'mt-2': alone }"
        @open="openDetails($event.user)"
      >
        <template #empty>
          {{ t('usersList.noResults') }}
          <button v-if="anythingOn" type="button" class="cursor-pointer font-semibold text-accent hover:underline" @click="clearAll">
            {{ t('filters.clearAll') }}
          </button>
        </template>
        <template v-if="isAdmin" #actions="{ row }">
          <OrgUserActionsMenu
            :user="row.user"
            :last-admin="isLastAdmin(row.user)"
            :is-self="row.isSelf"
            :suspended="isSuspended"
            @action="onAction(row.user, $event)"
          />
        </template>
        <template #footer>
          <div v-if="alone && rows.length > 0" class="border-t border-line-soft">
            <EmptyState
              data-testid="participant-users-empty"
              :heading="t('participant.users.emptyTitle')"
              :hint="t('participant.users.empty')"
            >
              <template #icon>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </template>
            </EmptyState>
          </div>
        </template>
      </UsersTable>
    </template>

    <DetailsModal v-if="detail" v-bind="detail" test-id="org-user-details" @close="closeDetails" />

    <ConfirmModal
      :visible="!!confirmation && !openUser"
      :action="confirmation ? badgeFor[confirmation.action] : 'sendBack'"
      :title="confirmationTitle"
      :description="confirmationDescription"
      :confirm-label="confirmLabel"
      :cancel-label="t('participant.users.confirm.cancel')"
      :disabled="confirmDisabled"
      v-model="reason"
      :note-label="
        confirmation?.action === 'deactivate' || confirmation?.action === 'reactivate' ? t('participant.users.deactivateReason.label') : undefined
      "
      :note-placeholder="confirmation?.action === 'deactivate' ? t('participant.users.deactivateReason.placeholder') : undefined"
      :note-required="confirmation?.action === 'deactivate'"
      :note-max-length="DEACTIVATION_REASON_MAX_LENGTH"
      :note-error="reasonError"
      :error="resetFailed ? t('usersList.dialog.failed', { name: confirmation?.user.fullName }) : null"
      test-id="org-user-action-confirm"
      :test-ids="
        confirmation?.action === 'reactivate'
          ? { note: 'reactivate-reason', noteCount: 'reactivate-reason-count' }
          : { note: 'deactivate-reason', noteError: 'deactivate-reason-error', noteCount: 'deactivate-reason-count' }
      "
      @cancel="closeConfirmation"
      @confirm="confirmAction"
    >
      <RadioCards
        v-if="confirmation?.action === 'changeRole'"
        v-model="newRoles"
        multiple
        :legend="t('participant.users.confirm.roles')"
        :name="roleGroupName"
        :options="roleOptions"
        :error="roleError"
        class="mb-6"
      />
      <p
        v-if="confirmation?.action === 'passwordReset'"
        class="mb-6 text-meta leading-relaxed text-ink-secondary desktop:-mt-2"
        data-testid="password-reset-whole-account"
      >
        {{ t('usersList.dialog.wholeAccount', { name: confirmation.user.fullName }) }}
      </p>
    </ConfirmModal>

    <div v-if="notice" class="pointer-events-none fixed inset-x-0 bottom-6 z-25 flex justify-center px-4">
      <ActionNotice
        class="max-w-full rounded-card bg-sidebar shadow-modal"
        :text="notice.text"
        :ok="notice.ok"
      />
    </div>

    <InviteUserModal
      ref="inviteModal"
      :visible="inviteOpen && isAdmin && status === 'ready' && !openUser && !confirmation"
      :organisation="organisationName"
      :users="users"
      :invitation="invitationToReplace"
      :sending="inviteSending"
      :error="inviteError"
      @cancel="inviteOpen = false"
      @send="sendInvite"
      @reactivate="reactivateFromInvite"
    />
  </div>
</template>
