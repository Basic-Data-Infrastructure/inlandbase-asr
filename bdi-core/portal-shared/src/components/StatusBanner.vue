<script setup lang="ts">
/**
 * The one banner over a request's detail page. It says where the request stands: the status as a title, and one line
 * under it with who decided and when, and the decision's note (always one line: a long note is cut off with an
 * ellipsis, the full line in the tooltip and the activity feed). Tinted by the status, no border.
 *
 * It carries the page's other news too, rather than a box of its own: the lines below the first one say what an
 * approval just did (the new participant, the requests it closed), or, with the banner turned red, what could not be
 * fetched and why. A fetch that failed shows here every time, so it is never missed; the step it belongs to keeps
 * its own message and the button to fetch again.
 */
export interface BannerLine {
  readonly text: string
  /** Bold, in the banner's title colour (the new participant); otherwise the plain secondary ink. */
  readonly strong?: boolean
  readonly testid?: string
}

const props = defineProps<{
  /** The banner's tint, its title's colour, and its title. */
  tint: string
  titleClass: string
  title: string
  /** The one line under the title. */
  line?: string
  /** Further lines, each in full. */
  lines?: readonly BannerLine[]
  linesTestid?: string
  /** Something went wrong: read out at once. */
  alert?: boolean
}>()
</script>

<template>
  <div
    data-testid="details-banner"
    class="flex min-h-(--decision-bar-h) flex-col justify-center gap-1 rounded-card px-5 py-4"
    :class="props.tint"
    :role="props.alert ? 'alert' : undefined"
  >
    <span data-testid="details-banner-title" class="text-body-sm font-semibold" :class="props.titleClass">{{
      props.title
    }}</span>
    <span v-if="props.line" data-testid="details-banner-text" class="truncate text-meta text-ink-secondary" :title="props.line">
      {{ props.line }}
    </span>
    <div v-if="props.lines?.length" :data-testid="props.linesTestid" class="flex flex-col gap-1 text-meta">
      <p
        v-for="(item, index) in props.lines"
        :key="index"
        :data-testid="item.testid"
        :class="item.strong ? ['font-semibold', props.titleClass] : 'text-ink-secondary'"
      >
        {{ item.text }}
      </p>
    </div>
    <div v-if="$slots.default" class="text-meta"><slot /></div>
  </div>
</template>
