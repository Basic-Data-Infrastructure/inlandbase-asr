<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import DataTableRowHeading from '../table/DataTableRowHeading.vue'
import DataTableRowLink from '../table/DataTableRowLink.vue'
import { useToasts } from '../../composables/useToasts'
import { shortId } from '../../lib/format'

const props = defineProps<{
  name?: string | null
  clientId?: string | null
  archived?: boolean
  wrapName?: boolean
  alwaysShowCopy?: boolean
  /** Makes the name the row's {@link DataTableRowLink} (the row must be `openable`), and emits `open`. */
  openLabel?: string
}>()
const emit = defineEmits<{ open: [] }>()

const { t } = useI18n()
const toasts = useToasts()
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(copiedTimer))

async function copyClientId() {
  if (!props.clientId) return
  try {
    await navigator.clipboard.writeText(props.clientId)
  } catch {
    return
  }
  copied.value = true
  toasts.push(t('systemsList.copied'))
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 1600)
}
</script>

<template>
  <span role="cell" class="flex min-w-0 flex-col">
    <DataTableRowHeading>
      <DataTableRowLink
        v-if="openLabel"
        data-testid="system-row-name"
        :muted="archived"
        :wrap="wrapName"
        :title="name ?? undefined"
        :label="openLabel"
        @open="emit('open')"
      >{{ name }}</DataTableRowLink>
      <span
        v-else
        data-testid="system-row-name"
        class="text-body font-semibold"
        :class="[archived ? 'text-ink-secondary' : 'text-ink', wrapName ? 'wrap-anywhere' : 'truncate']"
        :title="name ?? undefined"
      >{{ name }}</span>
    </DataTableRowHeading>
    <span v-if="clientId" class="flex min-w-0 items-center gap-1">
      <span data-testid="system-row-client-id" class="truncate font-mono text-note text-ink-muted" :title="clientId">
        {{ shortId(clientId) }}
      </span>
      <button
        type="button"
        data-testid="system-row-copy-id"
        class="relative z-10 grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-mark text-ink-muted hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent"
        :class="[
          alwaysShowCopy ? '' : 'opacity-0 group-hover/row:opacity-100 pointer-coarse:opacity-100',
          copied ? 'opacity-100 text-status-approved' : '',
        ]"
        :aria-label="copied ? t('systemsList.copied') : t('systemsList.copyId')"
        :title="copied ? t('systemsList.copied') : t('systemsList.copyId')"
        @click="copyClientId"
      >
        <svg v-if="copied" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true">
          <path d="m5 12 5 5 9-10" />
        </svg>
        <svg v-else width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
          <rect x="8" y="8" width="12" height="12" rx="2" />
          <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
        </svg>
      </button>
    </span>
  </span>
</template>
