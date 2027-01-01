<script setup lang="ts">
/**
 * One field for a whole address, as on a webshop: the applicant types a postcode and house number, or a street, and
 * picks the address from the list that opens under the field. Picking fills the five address parts at once.
 *
 * @implNote A PrimeVue `AutoComplete`, dressed as the inputs beside it, so the list gets the keyboard and screen
 * reader wiring of a combobox for free. Typing after a pick empties the address until a new one is picked: only a
 * picked address is a whole one.
 *
 * An `offered` address (the one a business register returned, next to an address the applicant typed) heads the list
 * as soon as the field gets focus, so the applicant can pick it without typing.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AutoComplete, { type AutoCompleteCompleteEvent, type AutoCompleteOptionSelectEvent } from 'primevue/autocomplete'
import LucideIcon from './icons/LucideIcon.vue'
import { FIELD_CONTROL } from '../lib/formField'
import {
  formatAddress,
  searchAddresses,
  toSuggestion,
  type Address,
  type AddressSuggestion,
} from '../lib/addressSearch'

const props = defineProps<{
  /** The country to search in: NL, BE, DE or CH. */
  country: string
  /** The field's name for a screen reader. */
  label?: string
  placeholder?: string
  testid?: string
  required?: boolean
  invalid?: boolean
  describedby?: string
  readonly?: boolean
  /** A tint as on the other fields: `positive` for an address the register returned. */
  tone?: 'positive' | 'warning'
  /** What a screen reader hears when typing finds no address. */
  emptyMessage?: string
  /** What a screen reader hears when typing finds addresses; `{0}` is their number. */
  resultsMessage?: string
  /** The address is being typed in separate fields beside this one: what is typed here stays as typed. */
  manual?: boolean
  /** An address to offer first in the list, e.g. the register's; not offered while it is the address held. */
  offered?: Address | null
  /**
   * Where the offered address comes from, e.g. `KvK`: that register's logo marks the offered address in the list,
   * and takes the magnifier's place while the field holds that address. The name is the logo's alt text.
   */
  offeredSource?: string
  /** The logo of {@link offeredSource}. */
  offeredLogo?: string
}>()

const model = defineModel<Address>({ required: true })
/** `unpicked` comes just before `blur`: the field is left with text in it that is not an address from the list. */
const emit = defineEmits<{ blur: []; change: []; searched: [count: number]; picked: []; unpicked: [] }>()

const EMPTY: Address = { street: '', houseNumber: '', addition: '', postalCode: '', city: '' }

/** What the field holds: the picked suggestion, or the text typed since. */
const text = ref<AddressSuggestion | string>(initialText(model.value))
const suggestions = ref<AddressSuggestion[]>([])

function initialText(address: Address): AddressSuggestion | string {
  return formatAddress(address) ? toSuggestion(address) : ''
}

// An address set from outside (the register's answer, a reload) shows as picked.
watch(
  model,
  (address) => {
    if (props.manual) return
    const current = typeof text.value === 'string' ? null : text.value.label
    if (formatAddress(address) !== current && formatAddress(address) !== '') text.value = toSuggestion(address)
  },
  { deep: true },
)

/** The offered address as a suggestion, unless the field already holds it. */
const offeredSuggestion = computed<AddressSuggestion | null>(() => {
  const offered = props.offered
  if (!offered || formatAddress(offered) === '' || formatAddress(offered) === formatAddress(model.value)) return null
  return toSuggestion(offered)
})

/** Whether the field holds the offered address, so the source chip replaces the magnifier. */
const holdsOffered = computed(
  () =>
    Boolean(props.offeredLogo && props.offered) &&
    formatAddress(props.offered!) !== '' &&
    formatAddress(props.offered!) === formatAddress(model.value) &&
    typeof text.value !== 'string',
)

/**
 * The input's left padding while the logo shows: the logo's inset (left-3), its fixed box (w-7) and a gap (2).
 * Fixed, not measured: a logo that loads while its step is hidden measures 0 wide and the text ran under it.
 */
const logoPadding = computed(() => (holdsOffered.value ? '3rem' : undefined))

function onComplete(event: AutoCompleteCompleteEvent): void {
  const offered = offeredSuggestion.value
  // On focus the field still holds the address picked before: the offered one is the choice there, not a search.
  if (event.originalEvent.type === 'focus') {
    suggestions.value = offered ? [offered] : []
    return
  }
  const found = searchAddresses(event.query, props.country)
  // The search answers after a short delay: once the field is left, its list no longer opens over what comes below.
  if (!focused) suggestions.value = []
  else suggestions.value = offered ? [offered, ...found.filter((s) => s.label !== offered.label)] : found
  emit('searched', found.length)
}

function onSelect(event: AutoCompleteOptionSelectEvent): void {
  model.value = { ...(event.value as AddressSuggestion).address }
  emit('picked')
  emit('change')
}

function onInput(): void {
  if (props.manual) return
  if (formatAddress(model.value) !== '') {
    model.value = { ...EMPTY }
    emit('change')
  }
}

const holdsUnpickedText = () => typeof text.value === 'string' && text.value.trim() !== ''

/**
 * Whether the mouse is down: then the blur comes from a press on something else on the page. Mouse events, not pointer
 * events: a tap sends its `pointerup` before the blur, but its `mouseup` after it.
 */
let pressing = false
const onPress = () => (pressing = true)
const onRelease = () => (pressing = false)
onMounted(() => {
  window.addEventListener('mousedown', onPress, true)
  window.addEventListener('mouseup', onRelease, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('mousedown', onPress, true)
  window.removeEventListener('mouseup', onRelease, true)
})

let focused = false

function leave(): void {
  if (holdsUnpickedText()) emit('unpicked')
  emit('blur')
}

/**
 * Leaving with unpicked text can open fields under this one. When a press on a button further down causes the blur,
 * that waits until the press is done: otherwise the button moves from under the pointer and the click is lost.
 */
function onBlur(): void {
  focused = false
  if (pressing && holdsUnpickedText()) window.addEventListener('mouseup', () => setTimeout(leave), { once: true })
  else leave()
}
</script>

<template>
  <!-- The magnifier of the filter bars' search field, so the field reads as a search at a glance. -->
  <div class="relative">
  <img
    v-if="holdsOffered"
    data-testid="address-source"
    :src="offeredLogo"
    :alt="offeredSource"
    class="pointer-events-none absolute left-3 top-1/2 z-1 h-4 w-7 -translate-y-1/2 object-contain object-left"
  />
  <svg
    v-else
    class="pointer-events-none absolute left-3 top-1/2 z-1 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    aria-hidden="true"
  >
    <circle cx="7" cy="7" r="5" />
    <path d="M11 11l3.5 3.5" stroke-linecap="round" />
  </svg>
  <AutoComplete
    v-model="text"
    :suggestions="suggestions"
    option-label="label"
    :delay="150"
    :min-length="1"
    :complete-on-focus="Boolean(offeredSuggestion) && !manual"
    :show-empty-message="false"
    :empty-search-message="emptyMessage"
    :search-message="resultsMessage"
    :placeholder="placeholder"
    :readonly="readonly"
    fluid
    :pt="{
      root: { class: 'relative block w-full' },
      pcInputText: {
        root: {
          class: `${FIELD_CONTROL} pl-8.5`,
          style: logoPadding ? { paddingLeft: logoPadding } : undefined,
          'data-testid': testid,
          'data-tone': tone,
          'aria-label': label,
          'aria-required': required ? 'true' : undefined,
          'aria-invalid': invalid ? 'true' : undefined,
          'aria-describedby': describedby,
          autocomplete: 'off',
        },
      },
      overlay: {
        // A press on the list keeps the focus in the field, so picking an address never counts as leaving it.
        onMousedown: (event: MouseEvent) => event.preventDefault(),
        class:
          'mt-1 overflow-hidden rounded-card border border-line bg-surface shadow-[0_8px_24px_rgb(16_24_40/0.12)]',
      },
      listContainer: { class: 'max-h-80 overflow-auto' },
      list: { class: 'p-1' },
      option: {
        class:
          'flex cursor-pointer items-center gap-3 rounded-control px-2.5 py-2 text-body text-ink ' +
          '[&.p-focus]:bg-line-soft hover:bg-line-soft',
      },
    }"
    @complete="onComplete"
    @option-select="onSelect"
    @input="onInput"
    @focus="focused = true"
    @blur="onBlur"
  >
    <template #option="{ option }">
      <span class="grid size-7 shrink-0 place-items-center rounded-full bg-canvas text-ink-secondary">
        <LucideIcon name="map-pin" :size="14" />
      </span>
      <span class="min-w-0 truncate">
        <span class="font-medium text-ink">{{ option.main }}</span>
        <span class="text-ink-muted">&nbsp;{{ option.secondary }}</span>
      </span>
      <img
        v-if="offeredLogo && option.label === offeredSuggestion?.label"
        data-testid="address-option-source"
        :src="offeredLogo"
        :alt="offeredSource"
        class="ml-auto h-4 w-auto max-w-7 shrink-0 object-contain"
      />
    </template>
  </AutoComplete>
  </div>
</template>
