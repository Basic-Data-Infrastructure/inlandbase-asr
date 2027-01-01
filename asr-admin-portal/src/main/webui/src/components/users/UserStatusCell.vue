<script setup lang="ts">
import StatusChip from '@/components/StatusChip.vue'
import type { UserListItem } from '@/data'
import { userChipStatus } from '@/lib/userPresentation'

/**
 * A user's status cell: the account's chip, and nothing under it, so the column reads as one label per row.
 *
 * @apiNote An unfinished password reset shows on the users page's KPI card, which filters for it. MFA has its own
 * column (UserMfaCell).
 */
const props = defineProps<{ user: UserListItem }>()
</script>

<template>
  <span class="flex items-center">
    <StatusChip :status="userChipStatus(props.user)" />
  </span>
</template>
