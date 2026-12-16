<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import HoverTip from '@/components/HoverTip.vue'
import LucideIcon from '@/components/icons/LucideIcon.vue'
import UserAccessMark from '@/components/users/UserAccessMark.vue'
import type { UserListItem } from '@/data'
import { hasMfa } from '@/lib/userFilters'

/**
 * A user's MFA cell: set up, or not set up with the No MFA card's mark and a hover tip.
 *
 * @apiNote Only an active account can set up MFA, so an invited or inactive user shows a dash.
 * @implNote In a narrow list (its `@container/list` below `--container-user-list`) only the shield shows; the words
 * stay for screen readers and come back on hover.
 */
const props = defineProps<{ user: UserListItem }>()
const { t } = useI18n()

/** A tooltip that only shows once the list is narrow, where the words it repeats are hidden. */
const NARROW_TIP = '@max-user-list/list:group-hover/tip:block @max-user-list/list:group-focus-visible/tip:block'
</script>

<template>
  <span class="flex min-w-0">
    <span v-if="props.user.status !== 'ACTIVE'" data-testid="user-row-mfa-none" class="relative text-note text-ink-muted">
      <span aria-hidden="true">—</span>
      <span class="sr-only">{{ t('usersList.mfa.notApplicable') }}</span>
    </span>
    <span v-else-if="hasMfa(props.user)" data-testid="user-row-mfa-set" class="group/tip relative flex whitespace-nowrap text-note text-ink-muted">
      <LucideIcon name="shield-check" class="hidden translate-y-0.5 @max-user-list/list:block" />
      <span class="@max-user-list/list:sr-only">{{ t('usersList.mfa.setUp') }}</span>
      <HoverTip aria-hidden="true" :show="NARROW_TIP">{{ t('usersList.mfa.setUp') }}</HoverTip>
    </span>
    <span
      v-else
      data-testid="user-row-no-mfa"
      class="group/tip relative flex"
      tabindex="0"
      :aria-label="`${t('usersList.mfa.notSetUp')}. ${t('usersList.noMfaTip')}`"
    >
      <UserAccessMark mark="noMfa" size="note"
        ><span class="@max-user-list/list:sr-only">{{ t('usersList.mfa.notSetUp') }}</span></UserAccessMark
      >
      <HoverTip aria-hidden="true">{{ t('usersList.noMfaTip') }}</HoverTip>
    </span>
  </span>
</template>
