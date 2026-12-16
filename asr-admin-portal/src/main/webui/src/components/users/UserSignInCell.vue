<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import type { UserListItem } from '@/data'
import { formatDate, formatDateTime } from '@/lib/format'
import { useActivityTime } from '@/lib/useActivityTime'

/**
 * A user's last sign-in: relative while recent, the exact time on hover. An invited user has none yet, so the cell
 * says when the invitation went out.
 */
const props = defineProps<{ user: UserListItem }>()
const { t, locale } = useI18n()
const activityTime = useActivityTime()
</script>

<template>
  <span class="truncate whitespace-nowrap text-meta text-ink-muted">
    <span v-if="props.user.lastSignInAt" :title="formatDateTime(props.user.lastSignInAt, locale)">{{ activityTime(props.user.lastSignInAt) }}</span>
    <span v-else-if="props.user.invitedAt" :title="formatDateTime(props.user.invitedAt, locale)">{{
      t('usersList.invitedOn', { date: formatDate(props.user.invitedAt, locale) })
    }}</span>
    <template v-else>{{ t('usersList.never') }}</template>
  </span>
</template>
