<script setup lang="ts">
import { onBeforeMount, onUnmounted, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from 'primevue/dialog'

import ActivityCard, { type ActivityCardItem } from './ActivityCard.vue'
import ControlIcon from './ControlIcon.vue'
import DetailsCard, { type DetailsCardRow } from './DetailsCard.vue'
import StatusChip from './StatusChip.vue'

withDefaults(defineProps<{
  title: string
  subtitle?: string
  /** Hide the subtitle on mobile when its fields are already in the details card. */
  subtitleDesktopOnly?: boolean
  status?: InstanceType<typeof StatusChip>['$props']['status']
  cardTitle?: string
  rows: readonly DetailsCardRow[]
  activity?: { title: string; items: readonly ActivityCardItem[]; emptyLabel: string }
  testId?: string
}>(), { testId: 'details-modal' })
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const titleId = useId()

// The view removes this dialog on close, so PrimeVue's leave transition does not restore focus.
let opener: HTMLElement | undefined
onBeforeMount(() => {
  if (document.activeElement instanceof HTMLElement) opener = document.activeElement
})
onUnmounted(() => {
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})
</script>

<template>
  <Dialog
    :visible="true"
    modal
    dismissable-mask
    :draggable="false"
    :show-header="false"
    :data-testid="testId"
    :aria-labelledby="titleId"
    class="flex max-h-(--modal-details-max-h) w-full max-w-modal flex-col rounded-modal bg-canvas shadow-modal"
    :pt="{
      mask: { 'data-testid': `${testId}-mask`, class: 'desktop:px-4' },
      content: { class: 'flex h-full min-h-0 flex-1 flex-col p-0' },
    }"
    @update:visible="(value: boolean) => { if (!value) emit('close') }"
  >
    <header class="flex items-start gap-3 px-4 pb-4 pt-5 desktop:px-6">
      <div class="min-w-0 flex-1">
        <h2 :id="titleId" class="wrap-anywhere text-modal-title font-bold tracking-tight text-ink">
          {{ title }}
        </h2>
        <p
          v-if="subtitle"
          class="wrap-anywhere text-note text-ink-secondary"
          :class="{ 'hidden desktop:block': subtitleDesktopOnly }"
        >{{ subtitle }}</p>
      </div>
      <StatusChip v-if="status" :status="status" class="mt-1 shrink-0" />
      <button
        type="button"
        autofocus
        :data-testid="`${testId}-close`"
        :aria-label="t('participant.users.details.close')"
        class="-mr-2 -mt-1 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink-secondary hover:bg-line-soft focus-visible:outline-2 focus-visible:outline-accent"
        @click="emit('close')"
      >
        <ControlIcon name="cross" size="md" />
      </button>
    </header>

    <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6 desktop:px-6">
      <DetailsCard
        :data-testid="`${testId}-card`"
        :title="cardTitle ?? t('participant.users.details.general')"
        :rows="rows"
      />
      <ActivityCard
        v-if="activity"
        :data-testid="`${testId}-activity`"
        :title="activity.title"
        :items="activity.items"
        :empty-label="activity.emptyLabel"
      />
    </div>
  </Dialog>
</template>
