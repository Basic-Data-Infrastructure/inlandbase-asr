<script setup lang="ts">
/**
 * The shared empty/unavailable-state card (2026-08-31 design drop): a 14px-radius white
 * card, 56px vertical / 32px horizontal padding, a 54x54 accent-soft circular icon well, a
 * 17px/600 heading and 13.5px body. Before this component the same
 * padding block was hand-copied at three call sites (UsersView, ParticipantsListView,
 * ParticipantDetailView), each drifting slightly from the others — one owner now, one
 * place a future geometry change lands.
 *
 * The icon defaults to a generic marker via the `icon` slot; a caller names its own icon by
 * filling that slot instead. The retry action is optional and carries no second variant
 * class string of its own: passing `retryLabel` is what turns it on, so a caller with
 * nothing retryable (UsersView's read-only placeholder) renders no button at all.
 */
/**
 * The root testid attribute is deliberately NOT one of this component's own props: it rides
 * ordinary attrs-fallthrough onto the single root element instead, the same way any other
 * plain HTML attribute passed at a call site would. Binding it to a local prop here instead
 * would risk tripping the SPA-wide scan that admits a file's own literal test-hook strings
 * wholesale once it sees that shape of binding — none of this file's own strings need that
 * concession, so it stays plain attrs-fallthrough.
 */
const props = withDefaults(
  defineProps<{
    compact?: boolean
    heading?: string
    body?: string
    /** Renders the retry button with this label; omit to render no retry control at all. */
    retryLabel?: string
    /** The retry button's own `data-testid`, so an existing screen's test can keep its anchor. */
    retryTestId?: string
  }>(),
  {
    retryTestId: 'empty-state-retry',
  },
)

const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div
    data-testid="empty-state-card"
    class="flex items-center rounded-card"
    :class="compact ? 'gap-3 bg-status-approved-soft p-4' : 'flex-col justify-center border border-line bg-white px-8 py-14 text-center'"
  >
    <div
      data-testid="empty-state-icon-well"
      class="flex shrink-0 items-center justify-center rounded-full"
      :class="compact ? 'size-6 text-status-approved' : 'mb-4.5 size-13.5 bg-accent-soft text-accent'"
    >
      <slot name="icon">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5v5" stroke-linecap="round" />
          <circle cx="12" cy="16.25" r="1" fill="currentColor" stroke="none" />
        </svg>
      </slot>
    </div>
    <div v-if="heading || body">
      <p v-if="heading" data-testid="empty-state-heading" class="font-semibold text-ink" :class="compact ? 'text-body' : 'text-empty-title'">
        {{ heading }}
      </p>
      <p v-if="body" data-testid="empty-state-body" class="max-w-90 text-body-sm text-ink-secondary" :class="{ 'mt-2': !compact }">
        {{ body }}
      </p>
    </div>
    <!-- A caller's own next step, such as a link; sits where the retry button would. -->
    <div v-if="$slots.action" class="mt-4.5">
      <slot name="action" />
    </div>
    <button
      v-if="retryLabel"
      type="button"
      :data-testid="props.retryTestId"
      class="mt-4.5 flex h-10 items-center gap-1.75 rounded-control bg-accent px-4.5 text-body font-semibold text-white"
      @click="emit('retry')"
    >
      {{ retryLabel }}
    </button>
  </div>
</template>
