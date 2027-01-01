<script setup lang="ts">
import { computed, nextTick, ref, useId, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import HoverTip from '@/components/HoverTip.vue'
import { useDismissable } from '@/composables/useDismissable'
import { isAccessBlocked } from '@/lib/organisationAccess'
import { PARTICIPANT_STATUS_TONE } from '@/lib/participantStatusTone'
import { useParticipantsStore } from '@/stores/participants'
import type { ParticipantSummary } from '@/data'

/**
 * The participant portal's active-organisation chip, rendered by {@link ./AppTopbar.vue} in the right-hand cluster,
 * before the Requests icon and the avatar. It names the organisation the person works in now. A person with several
 * organisations opens it as a dropdown and switches there; with one it is a plain label. On desktop the chip and its
 * dropdown are one width, so the list reads as the chip folding open.
 *
 * An organisation where the person's own access was deactivated stays in the list greyed out, and a tooltip says their access there was deactivated; choosing it
 * opens the No access page instead of the organisation. Their other organisations stay reachable. A design proposal,
 * pending the PO's answer to Q40.
 *
 * The list comes from {@link useParticipantsStore}, which the shell loads once the identity is known.
 */
const { t } = useI18n()
const participants = useParticipantsStore()
const router = useRouter()

const activeSummary = computed(() => participants.soleSummary)
const activeOrgName = computed(() => activeSummary.value?.legalName)
/** The dot follows the participant status, in the tones ParticipantStatusChip uses. */
const dotTone = computed(() => {
  const status = activeSummary.value?.status
  return status ? PARTICIPANT_STATUS_TONE[status].dot : undefined
})

const canSwitch = computed(() => participants.summaries.length > 1)
const rows = computed(() =>
  participants.summaries.map((summary) => ({
    summary,
    active: summary.participantId === activeSummary.value?.participantId,
    blocked: isAccessBlocked(summary.participantId),
  })),
)

/**
 * Never open in an organisation the person is blocked from: fall to the first one they can still open. When none is
 * left (their only organisation, or every one), sign-in lands on No access for it instead.
 */
watchEffect(() => {
  const active = activeSummary.value?.participantId
  if (!active || !isAccessBlocked(active)) return
  const open = rows.value.find((row) => !row.blocked)?.summary.participantId
  if (open) participants.selectParticipant(open)
  else void router.replace({ name: 'no-access', params: { participantId: active } })
})

const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const close = () => (open.value = false)
useDismissable(open, close, { panelRef: rootRef })

function items(): HTMLElement[] {
  return Array.from(panelRef.value?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])
}

async function toggle() {
  open.value = !open.value
  if (!open.value) return
  await nextTick()
  ;(panelRef.value?.querySelector<HTMLElement>('[aria-checked="true"]') ?? items()[0])?.focus()
}

function onPanelKeydown(event: KeyboardEvent) {
  const list = items()
  const current = list.indexOf(document.activeElement as HTMLElement)
  const focusAt = (index: number) => {
    event.preventDefault()
    list[(index + list.length) % list.length]?.focus()
  }
  if (event.key === 'ArrowDown') focusAt(current + 1)
  else if (event.key === 'ArrowUp') focusAt(current - 1)
  else if (event.key === 'Escape') {
    event.preventDefault()
    close()
    triggerRef.value?.focus()
  } else if (event.key === 'Tab') close()
}

async function choose(summary: ParticipantSummary, blocked: boolean) {
  if (!summary.participantId) return
  close()
  if (blocked) {
    await router.push({ name: 'no-access', params: { participantId: summary.participantId } })
    return
  }
  triggerRef.value?.focus()
  if (summary.participantId === activeSummary.value?.participantId) return
  participants.selectParticipant(summary.participantId)
  await router.push({ name: 'participant-overview' })
}

const menuId = useId()
const chipClass =
  'flex h-[34px] items-center gap-2 rounded-control border bg-white px-[10px] text-[13px] font-medium text-ink'
</script>

<template>
  <div v-if="activeOrgName" ref="rootRef" class="relative flex items-center">
    <button
      v-if="canSwitch"
      ref="triggerRef"
      type="button"
      data-testid="org-chip"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      :aria-label="t('participant.orgChip.ariaLabel')"
      :class="[chipClass, open ? 'border-accent' : 'border-line hover:border-line-strong']"
      class="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent desktop:w-72"
      @click="toggle"
    >
      <span
        data-testid="org-chip-status-dot"
        class="h-[7px] w-[7px] shrink-0 rounded-full"
        :class="dotTone"
        aria-hidden="true"
      ></span>
      <span class="max-w-[88px] truncate text-left desktop:max-w-none desktop:flex-1" data-testid="org-chip-name">{{
        activeOrgName
      }}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        class="shrink-0 text-ink-secondary transition-transform"
        :class="open ? 'rotate-180' : ''"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    <div v-else data-testid="org-chip" :aria-label="t('participant.orgChip.ariaLabel')" :class="[chipClass, 'border-line']">
      <span
        data-testid="org-chip-status-dot"
        class="h-[7px] w-[7px] shrink-0 rounded-full"
        :class="dotTone"
        aria-hidden="true"
      ></span>
      <span class="max-w-[88px] truncate desktop:max-w-[150px] wide:max-w-[190px]" data-testid="org-chip-name">{{
        activeOrgName
      }}</span>
    </div>

    <div
      v-if="open"
      :id="menuId"
      ref="panelRef"
      data-testid="org-chip-menu"
      role="menu"
      :aria-label="t('participant.orgChip.ariaLabel')"
      class="absolute right-0 top-full z-20 mt-2 w-72 rounded-card desktop:left-0 desktop:w-auto border border-line bg-white p-1.5 shadow-lg"
      @keydown="onPanelKeydown"
    >
      <button
        v-for="row in rows"
        :key="row.summary.participantId"
        type="button"
        role="menuitemradio"
        :aria-checked="row.active"
        data-testid="org-chip-option"
        :data-participant-id="row.summary.participantId"
        :data-inactive="row.blocked || undefined"
        :aria-describedby="row.blocked ? `${menuId}-blocked-${row.summary.participantId}` : undefined"
        class="group/tip relative flex w-full cursor-pointer items-center justify-between gap-3 rounded-icon px-3 py-2 text-left text-[13px] hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        :class="row.blocked ? 'text-ink-muted' : row.active ? 'font-semibold text-accent' : 'text-ink'"
        @click="choose(row.summary, row.blocked)"
      >
        <span class="truncate">{{ row.summary.legalName }}</span>
        <!-- Rendered, not a native title: it also shows on keyboard focus. -->
        <HoverTip
          v-if="row.blocked"
          :id="`${menuId}-blocked-${row.summary.participantId}`"
          data-testid="org-chip-inactive-tooltip"
        >{{ t('participant.orgChip.deactivatedTip') }}</HoverTip
        >
        <svg
          v-if="row.active"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="shrink-0"
          aria-hidden="true"
        >
          <path d="m5 12 5 5 9-10" />
        </svg>
      </button>
    </div>
  </div>
</template>
