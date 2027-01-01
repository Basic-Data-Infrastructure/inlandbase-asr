import { computed, ref, type Ref, type WritableComputedRef } from 'vue'

/**
 * What the admin lists with a filter bar and KPI cards share (the participants and systems lists; the request list
 * still carries its own copy). Each list keeps its own filters type; these pieces only open menus and switch cards.
 */

/**
 * Returns an open flag per filter, for its FilterButton's `v-model:open`, with one menu open at a time.
 *
 * @implNote opening a menu closes the other; closing a menu that is not the open one leaves the open one be.
 */
export function useFilterMenus<K extends string>(keys: readonly K[]) {
  const openMenu = ref<K | null>(null) as Ref<K | null>
  const menus = Object.fromEntries(
    keys.map((key) => [
      key,
      computed({
        get: () => openMenu.value === key,
        set: (value: boolean) => {
          openMenu.value = value ? key : openMenu.value === key ? null : openMenu.value
        },
      }),
    ]),
  ) as Record<K, WritableComputedRef<boolean>>
  return { openMenu, menus }
}

/** The list state a KPI card switches: the filters, the card that is on, and the filters it put aside. */
export interface QuickFilterState<F, C> {
  filters: Ref<F>
  activeKpi: Ref<C | null>
  filtersBeforeKpi: Ref<F | null>
}

/**
 * Returns `toggleKpi`, which switches a KPI card on as a quick filter, or off when it is already on. One card is on at
 * a time.
 *
 * @apiNote a card counts over the whole list, so switching one on puts the other filters aside and switching it off
 * brings them back; the search stays as typed.
 */
export function useQuickFilterCards<F extends { search: string }, C>(
  state: QuickFilterState<F, C>,
  empty: () => F,
  clone: (filters: F) => F,
) {
  const { filters, activeKpi, filtersBeforeKpi } = state
  function toggleKpi(key: C) {
    const search = filters.value.search
    if (activeKpi.value === key) {
      filters.value = { ...(filtersBeforeKpi.value ?? empty()), search }
      activeKpi.value = null
      filtersBeforeKpi.value = null
      return
    }
    if (activeKpi.value === null) filtersBeforeKpi.value = clone(filters.value)
    filters.value = { ...empty(), search }
    activeKpi.value = key
  }
  return { toggleKpi }
}
