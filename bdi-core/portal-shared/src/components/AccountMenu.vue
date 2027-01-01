<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import { LOCALE_OPTIONS } from '../i18n'
import type { AppVersions as Versions } from '../lib/appVersions'
import AppVersions from './AppVersions.vue'

/**
 * The account popover opened from the topbar avatar in AppTopbar (COMP-1023):
 * identity (name + optional email), the language list, Log out and the versions, replacing
 * what used to be three separate footer controls (the avatar-as-sign-out-link,
 * the always-visible name label, and a standalone locale selector block).
 *
 * The languages are an inline radio group (`menuitemradio`), one row per
 * {@link LOCALE_OPTIONS} entry with a check on the active one, so the list is
 * open the moment the menu is: a dropdown nested in a popover costs a second
 * click for a three-way choice. The same menu serves the participant and the
 * admin portal.
 *
 * Log out stays a real, full-page `<a href="/logout">` (COMP-803): a click
 * handler here would drop middle-click-to-open-in-a-new-tab and keyboard
 * activation, which is the whole reason RP-initiated logout needs *some*
 * affordance beyond a JS side effect.
 */
defineProps<{
  /** The signed-in caller's display name. */
  name: string
  /** The signed-in caller's email, when the auth payload carries one. */
  email?: string
  /** Only for a story; the portals show what is running. */
  versions?: Versions
}>()

const { t, locale } = useI18n()
</script>

<template>
  <div
    data-testid="account-menu"
    role="menu"
    class="w-[220px] rounded-card border border-line bg-white p-3 shadow-lg"
  >
    <div class="border-b border-line px-1 pb-2">
      <div data-testid="account-menu-name" class="truncate text-[13px] font-medium text-ink">
        {{ name }}
      </div>
      <div
        v-if="email"
        data-testid="account-menu-email"
        class="truncate text-[12px] text-ink-secondary"
      >
        {{ email }}
      </div>
    </div>
    <div role="group" :aria-label="t('adminNav.language')" class="border-b border-line py-2">
      <div class="px-1 pb-1 text-[11px] font-medium uppercase text-ink-secondary">
        {{ t('adminNav.language') }}
      </div>
      <button
        v-for="option in LOCALE_OPTIONS"
        :key="option.locale"
        type="button"
        role="menuitemradio"
        :aria-checked="locale === option.locale"
        :data-testid="`account-menu-locale-${option.locale}`"
        class="flex w-full items-center justify-between rounded-icon px-1 py-[7px] text-left text-[13px] text-ink hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        :class="{ 'font-semibold text-accent': locale === option.locale }"
        @click="locale = option.locale"
      >
        <span>{{ option.name }}</span>
        <svg
          v-if="locale === option.locale"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m5 12 5 5 9-10" />
        </svg>
      </button>
    </div>
    <slot name="actions" />
    <a
      href="/logout"
      data-testid="nav-logout"
      role="menuitem"
      class="block rounded-icon px-1 py-2 text-[13px] font-medium text-status-rejected hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
    >
      {{ t('nav.logOut') }}
    </a>
    <AppVersions :versions="versions" class="mt-1 flex-col border-t border-line px-1 pt-2" />
  </div>
</template>
