<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'

import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import { useAuthStore } from '@/stores/auth'
import { useAdminAccess } from '@/composables/useAdminAccess'
import { useDismissable } from '@/composables/useDismissable'
import { useNavCollapsed } from '@/composables/useNavCollapsed'
import { isMockBuild } from '@/data'
import { initials } from '@/lib/format'
import AccountMenu from '@/components/AccountMenu.vue'

/**
 * The admin portal's side menu: the dark sidebar rebuilt 1:1 from the design
 * export (design/2026-07-15-onboarding/AdminNav.dc.html) — entry rows with
 * their icons at design padding, the open-requests badge on Onboarding, and
 * the account footer. The rail is 216px wide and collapses to a 64px icon
 * rail; the choice is kept per browser ({@link useNavCollapsed}). Collapsed, the
 * labels are not rendered, so each link carries its label as `aria-label` and
 * `title` (Onboarding adds its open count), and the badge sits on the icon's corner.
 *
 * Nothing on it depends on a role: the admin portal signs in against the
 * Admin Realm only (ADR-00033), and a caller without association-admin never
 * reaches this menu — AdminShell shows them the no-access card instead. The
 * participant-side entries belong to the participant portal.
 *
 * Deviations from the export: the account footer shows the actual logged-in
 * user (BFF /api/me) instead of the design's placeholder "A. Smit". The avatar
 * opens the {@link AccountMenu} popover, where sign-out and the language switch
 * live, one control instead of three.
 */
const { t } = useI18n()
const route = useRoute()
const requests = useOnboardingRequestsStore()
const auth = useAuthStore()
const { collapsed, toggle: toggleCollapsed } = useNavCollapsed()

// The badge's queue load waits for AdminShell to know the caller is an admin —
// before that, or for anyone else, the call could only be refused — and never
// asks for the identity a second time.
const access = useAdminAccess()
watch(
  access,
  (current) => {
    if (current === 'admin') void requests.load()
  },
  { immediate: true },
)

const userName = computed(() => auth.user?.name ?? '')
const userEmail = computed(() => auth.user?.email ?? undefined)
const userInitials = computed(() => initials(userName.value))

/** The account popover's open state — toggled by the avatar trigger. */
const accountMenuOpen = ref(false)
/** The trigger+popover wrapper, so a click on either reads as "inside" to the composable below. */
const accountMenuRef = ref<HTMLElement | null>(null)
useDismissable(accountMenuOpen, () => (accountMenuOpen.value = false), { panelRef: accountMenuRef })
// A navigation the popover didn't itself trigger still closes it.
watch(
  () => route.fullPath,
  () => (accountMenuOpen.value = false),
)

const dashboardActive = computed(() => route.name === 'admin-dashboard')
const onboardingActive = computed(() => route.path.startsWith('/admin/requests'))
const settingsActive = computed(() => route.path.startsWith('/admin/settings'))
const usersActive = computed(() => route.path.startsWith('/admin/users'))
const participantsActive = computed(() => route.path.startsWith('/admin/participants'))
const systemsActive = computed(() => route.path.startsWith('/admin/systems'))

const rowBase = 'relative mb-[3px] flex items-center rounded-control py-[10px] text-[13.5px]'

/** The active row reads heavier (600) than the rest (500), per design/admin-portal 2026-08-31. */
const rowClass = (active: boolean) =>
  [
    rowBase,
    collapsed.value ? 'justify-center px-0' : 'gap-[11px] px-[12px]',
    active ? 'font-semibold' : 'font-medium',
    active ? 'bg-sidebar-raised text-white' : 'text-sidebar-ink',
  ].join(' ')

/** The label a collapsed link still announces; expanded, the visible text is the name. */
const collapsedName = (label: string) => (collapsed.value ? label : undefined)

const onboardingCount = computed(() =>
  isMockBuild(import.meta.env) ? requests.dashboardOpenTasks.length : requests.needsActionCount,
)

/**
 * The collapsed Onboarding link's name. An `aria-label` on the link replaces its content, so the badge's own
 * label is not announced with it; the open count is folded into the name instead.
 */
const onboardingName = computed(() => {
  const label = t('adminNav.onboarding')
  const count = onboardingCount.value
  if (!collapsed.value) return undefined
  return count > 0 ? `${label}, ${t('adminNav.openCountLabel', { count })}` : label
})

const badgeClass = computed(() =>
  collapsed.value
    ? 'absolute right-[2px] top-[2px] flex h-[16px] min-w-[16px] items-center justify-center rounded-pill bg-status-review-soft px-[4px] text-[10px] font-medium text-status-review'
    : 'ml-auto flex h-[20px] min-w-[20px] items-center justify-center rounded-pill bg-status-review-soft px-[6px] text-[11px] font-medium text-status-review',
)

/** Chevron pointing the way the rail will move: left to collapse, right to expand. */
const toggleIconPath = computed(() => (collapsed.value ? 'M9 18l6-6-6-6' : 'M15 18l-6-6 6-6'))
</script>

<template>
  <nav
    class="flex h-full shrink-0 flex-col bg-sidebar py-[22px]"
    :class="collapsed ? 'w-[64px] px-[10px]' : 'w-[216px] px-[14px]'"
  >
    <div
      class="flex items-center pb-[22px]"
      :class="collapsed ? 'justify-center' : 'gap-[9px] px-[10px]'"
    >
      <div class="h-[18px] w-[18px] rotate-45 rounded-mark bg-accent" aria-hidden="true"></div>
      <div v-if="!collapsed" class="leading-[1.2]">
        <div data-testid="nav-brand" class="text-[14px] font-semibold text-sidebar-ink-active">
          {{ t('adminNav.title') }}
        </div>
        <div
          data-testid="nav-overline"
          class="font-mono text-[10px] uppercase tracking-[0.1em] text-sidebar-ink-dim"
        >
          {{ t('adminNav.overline') }}
        </div>
      </div>
    </div>

    <!-- Only the link list scrolls internally when it outgrows the
         viewport. The account footer below is a non-scrolling sibling, not a
         child of this box: an `overflow-y-auto` box computes
         `overflow-x: visible` to `auto`, so the footer's
         absolutely-positioned AccountMenu popover would otherwise be clipped
         by, and could grow a horizontal scrollbar on, this same box.
         `min-h-0` lets this flex child shrink below its content height, which
         is what makes it scroll instead of pushing the footer off-screen. -->
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
    <RouterLink
      to="/admin"
      data-testid="nav-dashboard"
      :aria-label="collapsedName(t('adminNav.dashboard'))"
      :title="collapsedName(t('adminNav.dashboard'))"
      :class="rowClass(dashboardActive)"
      :aria-current="dashboardActive ? 'page' : undefined"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <rect x="3" y="3" width="7" height="9" />
        <rect x="14" y="3" width="7" height="5" />
        <rect x="14" y="12" width="7" height="9" />
        <rect x="3" y="16" width="7" height="5" />
      </svg>
      <span v-if="!collapsed">{{ t('adminNav.dashboard') }}</span>
    </RouterLink>

    <RouterLink
      to="/admin/requests"
      data-testid="nav-onboarding"
      :aria-label="onboardingName"
      :title="onboardingName"
      :class="rowClass(onboardingActive)"
      :aria-current="onboardingActive ? 'page' : undefined"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
      </svg>
      <span v-if="!collapsed">{{ t('adminNav.onboarding') }}</span>
      <span
        v-if="onboardingCount > 0"
        data-testid="nav-open-count"
        :class="badgeClass"
        :aria-label="t('adminNav.openCountLabel', { count: onboardingCount })"
        >{{ onboardingCount }}</span
      >
    </RouterLink>

    <RouterLink
      to="/admin/participants"
      data-testid="nav-participants"
      :aria-label="collapsedName(t('adminNav.participants'))"
      :title="collapsedName(t('adminNav.participants'))"
      :class="rowClass(participantsActive)"
      :aria-current="participantsActive ? 'page' : undefined"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M3 21h18M6 21V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v17M15 9h3a1 1 0 0 1 1 1v11M9 7h3M9 11h3M9 15h3" />
      </svg>
      <span v-if="!collapsed">{{ t('adminNav.participants') }}</span>
    </RouterLink>

    <RouterLink
      to="/admin/systems"
      data-testid="nav-systems"
      :aria-label="collapsedName(t('adminNav.systems'))"
      :title="collapsedName(t('adminNav.systems'))"
      :class="rowClass(systemsActive)"
      :aria-current="systemsActive ? 'page' : undefined"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </svg>
      <span v-if="!collapsed">{{ t('adminNav.systems') }}</span>
    </RouterLink>

    <RouterLink
      to="/admin/users"
      data-testid="nav-users"
      :aria-label="collapsedName(t('adminNav.users'))"
      :title="collapsedName(t('adminNav.users'))"
      :class="rowClass(usersActive)"
      :aria-current="usersActive ? 'page' : undefined"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
      <span v-if="!collapsed">{{ t('adminNav.users') }}</span>
    </RouterLink>

    <RouterLink
      to="/admin/settings"
      data-testid="nav-settings"
      :aria-label="collapsedName(t('adminNav.settings'))"
      :title="collapsedName(t('adminNav.settings'))"
      :class="[rowClass(settingsActive), 'mt-auto']"
      :aria-current="settingsActive ? 'page' : undefined"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.1a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      <span v-if="!collapsed">{{ t('adminNav.settings') }}</span>
    </RouterLink>
    </div>

    <!-- Rail-width toggle; the choice is persisted by useNavCollapsed. -->
    <button
      type="button"
      data-testid="nav-collapse-toggle"
      class="mb-[6px] flex h-[36px] shrink-0 items-center rounded-control text-[13px] font-medium text-sidebar-ink-dim hover:text-sidebar-ink-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"
      :class="collapsed ? 'justify-center' : 'gap-[11px] px-[12px]'"
      :aria-label="collapsed ? t('adminNav.expandMenu') : t('adminNav.collapseMenu')"
      :title="collapsed ? t('adminNav.expandMenu') : t('adminNav.collapseMenu')"
      :aria-expanded="!collapsed"
      @click="toggleCollapsed"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path :d="toggleIconPath" />
      </svg>
      <span v-if="!collapsed">{{ t('adminNav.collapse') }}</span>
    </button>

    <!-- Outside the scrolling box above, so it never scrolls with the link
         list and its popover is never subject to that box's overflow
         clipping. It sits at the rail's bottom because it is the flex column's
         last non-growing sibling, not because of any margin trick. -->
    <div ref="accountMenuRef" class="relative shrink-0 pb-[10px]" :class="collapsed ? '' : 'px-[12px]'">
      <!-- The avatar opens the AccountMenu, which holds the /logout link.
           A <button>, not a link: it navigates nowhere on its own. -->
      <button
        type="button"
        data-testid="nav-account-trigger"
        aria-haspopup="menu"
        :aria-expanded="accountMenuOpen"
        :aria-label="collapsed ? userName || t('adminNav.userRole') : undefined"
        class="flex w-full items-center rounded-control py-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"
        :class="collapsed ? 'justify-center' : 'gap-[10px]'"
        @click="accountMenuOpen = !accountMenuOpen"
      >
        <span
          class="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full bg-accent"
        >
          <span aria-hidden="true" class="text-[11px] font-semibold text-white">{{ userInitials }}</span>
        </span>
        <div v-if="!collapsed" class="min-w-0 flex-1 text-left leading-[1.2]">
          <div
            data-testid="nav-user-name"
            class="truncate text-[12.5px] font-medium text-sidebar-ink-active"
            :title="userName"
          >
            {{ userName }}
          </div>
          <div
            data-testid="nav-user-role"
            class="text-[10.5px] text-sidebar-ink-dim"
          >
            {{ t('adminNav.userRole') }}
          </div>
        </div>
      </button>

      <AccountMenu
        v-if="accountMenuOpen"
        :name="userName"
        :email="userEmail"
        class="absolute z-10"
        :class="collapsed ? 'bottom-0 left-full ml-2' : 'bottom-full left-[12px] mb-2'"
        @click.stop
      />
    </div>
  </nav>
</template>
