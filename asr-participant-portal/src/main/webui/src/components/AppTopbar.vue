<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'

import { useAuthStore } from '@/stores/auth'
import { useDismissable } from '@/composables/useDismissable'
import type { RequestsEntry, SidebarEntry } from '@/composables/useNavEntries'
import { initials } from '@/lib/format'
import AccountMenu from '@/components/AccountMenu.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import NavEntryIcon from '@/components/NavEntryIcon.vue'
import OrgChip from '@/components/OrgChip.vue'
import { hasParticipantAdminRights, onboardingDataSource } from '@/data'
import { useParticipantsStore } from '@/stores/participants'

/**
 * The signed-in topbar every caller gets: the brand, then on the right the
 * active-organisation chip, the Requests icon and the avatar-only account trigger.
 *
 * The Requests icon and the account trigger belong to the caller, not to an
 * organisation, which is why they sit here and not in the sidebar. The
 * {@link OrgChip} hides itself for a caller who holds no organisation.
 *
 * Below the wide breakpoint the sidebar is hidden and a menu button takes its
 * place, listing the same `menuEntries`. The button exists only when there are
 * entries, so a caller with no accepted organisation never sees it. The menu is a
 * disclosure, not an ARIA menu: the button reports `aria-expanded` and names the
 * panel with `aria-controls`, and the panel holds ordinary links. Escape and a
 * click outside close it. Below the desktop breakpoint the brand shows its mark
 * alone.
 *
 * The account control shows the actual logged-in user (BFF /api/me) instead of
 * the design's placeholder name. The avatar opens the {@link AccountMenu}
 * popover rather than itself carrying the sign-out link: RP-initiated logout is
 * an ADR-00027 requirement and needs some affordance, and the popover is where
 * it and the language switch live.
 */
const props = defineProps<{ requests: RequestsEntry; menuEntries: readonly SidebarEntry[] }>()

const { t } = useI18n()
const route = useRoute()
const auth = useAuthStore()
const participants = useParticipantsStore()

const userName = computed(() => auth.user?.name ?? '')
const userEmail = computed(() => auth.user?.email ?? undefined)
const userInitials = computed(() => initials(userName.value))

/** The account popover's open state, toggled by the avatar trigger. */
const accountMenuOpen = ref(false)
/** The trigger and popover wrapper, so a click on either reads as "inside" to the composable below. */
const accountMenuRef = ref<HTMLElement | null>(null)
const accountTrigger = ref<HTMLButtonElement | null>(null)
useDismissable(accountMenuOpen, () => (accountMenuOpen.value = false), { panelRef: accountMenuRef })

const participantId = computed(() => {
  const id = route.params.participantId
  return typeof id === 'string' && id ? id : participants.soleParticipantId
})
const canChangeOwnRole = ref(false)
watch([accountMenuOpen, participantId], async ([open, id], _, onCleanup) => {
  canChangeOwnRole.value = false
  if (!open || !id) return
  let current = true
  onCleanup(() => { current = false })
  const listed = await onboardingDataSource.listMyParticipantUsers(id).catch(() => undefined)
  if (!current) return
  canChangeOwnRole.value = listed?.users.some((user) =>
    user.id === listed.viewerId && user.status === 'ACTIVE' && hasParticipantAdminRights(user.roles),
  ) ?? false
})

function closeAccountMenu() {
  accountMenuOpen.value = false
  accountTrigger.value?.focus()
}
// A navigation the popover did not trigger itself still closes it, rather than
// leaving it open over the new screen.
watch(
  () => route.fullPath,
  () => (accountMenuOpen.value = false),
)

/** The id the menu button's `aria-controls` names; there is one topbar per page. */
const NAV_MENU_PANEL_ID = 'nav-menu-panel'

/** The compact menu's open state, toggled by the menu button. */
const menuOpen = ref(false)
/** The button and menu wrapper, so a click on either reads as "inside" to the composable below. */
const menuRef = ref<HTMLElement | null>(null)
useDismissable(menuOpen, () => (menuOpen.value = false), { panelRef: menuRef })
// Selecting an entry closes the menu itself; this watch also closes it for a
// navigation the menu did not trigger.
watch(
  () => route.fullPath,
  () => (menuOpen.value = false),
)

/** The Requests icon owns its whole path subtree, `/my-requests/:id` included. */
const requestsActive = computed(() => route.path.startsWith(props.requests.to))

const requestsLabel = computed(() =>
  props.requests.dot
    ? `${t(props.requests.labelKey)}, ${t('nav.requestsAwaiting')}`
    : t(props.requests.labelKey),
)
</script>

<template>
  <header
    data-testid="app-topbar"
    class="flex min-h-[60px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-white px-[18px] py-2 desktop:px-7 wide:px-6"
  >
    <div class="flex items-center gap-3">
      <div v-if="menuEntries.length > 0" ref="menuRef" class="relative">
        <button
          type="button"
          data-testid="nav-menu-button"
          :aria-expanded="menuOpen"
          :aria-controls="NAV_MENU_PANEL_ID"
          :aria-label="t('nav.menu')"
          class="flex h-[36px] w-[36px] items-center justify-center rounded-control border border-line bg-white text-ink-secondary hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent wide:hidden"
          @click="menuOpen = !menuOpen"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <div
          v-if="menuOpen"
          :id="NAV_MENU_PANEL_ID"
          data-testid="nav-menu"
          class="absolute left-0 top-full z-30 mt-[10px] flex w-[252px] flex-col gap-[3px] rounded-card border border-line-strong bg-white p-2 shadow-[0_18px_40px_rgba(24,27,36,0.14)] wide:hidden"
        >
          <RouterLink
            v-for="entry in menuEntries"
            :key="entry.key"
            :to="entry.to"
            :data-testid="`nav-menu-${entry.key}`"
            @click="menuOpen = false"
            :aria-current="entry.activeRouteNames.includes(String(route.name)) ? 'page' : undefined"
            :class="[
              'flex items-center gap-[11px] rounded-control px-[12px] py-[10px] text-[13.5px] no-underline',
              entry.activeRouteNames.includes(String(route.name))
                ? 'bg-accent-soft font-semibold text-accent'
                : 'font-medium text-ink-secondary hover:bg-canvas',
            ]"
          >
            <NavEntryIcon :icon="entry.icon" />
            {{ t(entry.labelKey) }}
          </RouterLink>
        </div>
      </div>
      <div class="flex items-center gap-[9px]">
        <div class="h-[18px] w-[18px] rotate-45 rounded-mark bg-accent" aria-hidden="true"></div>
        <span
          data-testid="nav-brand"
          class="hidden text-[14px] font-semibold text-ink desktop:inline"
          >{{ t('applicant.brand') }}</span
        >
      </div>
    </div>

    <div class="ml-auto flex items-center gap-3">
      <OrgChip />

      <RouterLink
        :to="requests.to"
        :data-testid="requests.testId"
        :aria-label="requestsLabel"
        :aria-current="requestsActive ? 'page' : undefined"
        :class="[
          'relative flex h-[36px] w-[36px] items-center justify-center rounded-control border',
          requestsActive
            ? 'border-accent bg-accent-soft text-accent'
            : 'border-line bg-white text-ink-secondary hover:bg-canvas hover:text-ink',
        ]"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m3 6 2 2 3-3" />
          <path d="m3 14 2 2 3-3" />
          <path d="M12 7h9" />
          <path d="M12 15h9" />
        </svg>
        <span
          v-if="requests.dot"
          data-testid="nav-requests-dot"
          class="absolute right-[5px] top-[5px] h-[8px] w-[8px] rounded-full border border-white bg-status-rejected"
          aria-hidden="true"
        ></span>
      </RouterLink>

      <div ref="accountMenuRef" class="relative shrink-0">
        <!-- A button, not a link: it navigates nowhere on its own. -->
        <button
          ref="accountTrigger"
          type="button"
          data-testid="nav-account-trigger"
          aria-haspopup="menu"
          :aria-label="t('nav.account')"
          :aria-expanded="accountMenuOpen"
          class="flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          @click="accountMenuOpen = !accountMenuOpen"
        >
          <span
            class="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full bg-accent"
          >
            <span aria-hidden="true" class="text-[11px] font-semibold text-white">{{
              userInitials
            }}</span>
          </span>
        </button>

        <AccountMenu
          v-if="accountMenuOpen"
          :name="userName"
          :email="userEmail"
          class="absolute right-0 top-full z-20 mt-2"
          @click.stop
        >
          <template #actions>
            <MoreActionsItem
              v-if="canChangeOwnRole"
              :to="{ name: 'participant-users', params: { participantId }, query: { changeOwnRole: '1' } }"
              class="w-full px-1! py-2! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-testid="account-menu-change-role"
              @select="closeAccountMenu"
            >
              {{ t('participant.users.actions.changeOwnRole') }}
            </MoreActionsItem>
          </template>
        </AccountMenu>
      </div>
    </div>
  </header>
</template>
