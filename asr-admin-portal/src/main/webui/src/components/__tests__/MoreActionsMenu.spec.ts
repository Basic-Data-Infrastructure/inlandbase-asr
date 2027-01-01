import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import MoreActionsItem from '@basic-data-infrastructure/core-ui/components/MoreActionsItem.vue'
import MoreActionsMenu from '@basic-data-infrastructure/core-ui/components/MoreActionsMenu.vue'
import type { MoreActionsVariant } from '@basic-data-infrastructure/core-ui/components/moreActionsMenu.ts'

type Variant = MoreActionsVariant

/**
 * A host rendering one menu with a neutral, a hinted, a destructive, a disabled, a link and a
 * disabled link item. Its enabled items, in order: flag, archive, delete, view.
 */
const Host = defineComponent({
  props: {
    variant: { type: String as PropType<Variant>, default: undefined },
    testid: { type: String, default: 'menu' },
  },
  setup(props) {
    return () =>
      h(
        MoreActionsMenu,
        {
          label: 'More actions',
          variant: props.variant,
          triggerTestid: `${props.testid}-toggle`,
          menuTestid: props.testid,
        },
        () => [
          h(MoreActionsItem, { 'data-testid': 'flag' }, () => 'Flag'),
          h(
            MoreActionsItem,
            { 'data-testid': 'archive', hint: 'Out of the active queue.' },
            () => 'Archive',
          ),
          h(
            MoreActionsItem,
            { 'data-testid': 'delete', tone: 'destructive' },
            () => 'Delete',
          ),
          h(
            MoreActionsItem,
            { 'data-testid': 'remind', disabled: true },
            () => 'Remind',
          ),
          h(MoreActionsItem, { 'data-testid': 'view', to: '/elsewhere' }, () => 'View'),
          h(MoreActionsItem, { 'data-testid': 'gone', to: '/elsewhere', disabled: true }, () => 'Gone'),
        ],
      )
  },
})

function makeRouter() {
  const Blank = defineComponent({ render: () => null })
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Blank },
      { path: '/elsewhere', component: Blank },
    ],
  })
}

const mounted: VueWrapper[] = []

async function mountMenus(...hosts: Array<{ variant?: Variant; testid?: string }>) {
  const router = makeRouter()
  await router.push('/')
  await router.isReady()
  const wrapper = mount(
    defineComponent({ render: () => hosts.map((props) => h(Host, props)) }),
    { global: { plugins: [router] }, attachTo: document.body },
  )
  mounted.push(wrapper)
  return { wrapper, router }
}

async function open(wrapper: VueWrapper, testid = 'menu') {
  await wrapper.get(`[data-testid="${testid}-toggle"]`).trigger('click')
  await flushPromises()
}

describe('MoreActionsMenu', () => {
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  })

  it('renders a closed ⋮ trigger that announces a menu popup under its label', async () => {
    const { wrapper } = await mountMenus({})
    const trigger = wrapper.get('[data-testid="menu-toggle"]')

    expect(trigger.text()).toBe('⋮')
    expect(trigger.attributes('aria-label')).toBe('More actions')
    expect(trigger.attributes('aria-haspopup')).toBe('menu')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
  })

  it('opens a role="menu" panel the trigger controls, with every item a menuitem', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)

    const trigger = wrapper.get('[data-testid="menu-toggle"]')
    const panel = wrapper.get('[data-testid="menu"]')
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(panel.attributes('role')).toBe('menu')
    expect(panel.attributes('id')).toBeTruthy()
    expect(trigger.attributes('aria-controls')).toBe(panel.attributes('id'))
    expect(panel.findAll('[role="menuitem"]')).toHaveLength(6)
  })

  it('closes again on a second click of its own trigger', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)
    await open(wrapper)

    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
  })

  it('closes once an item is chosen', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)
    await wrapper.get('[data-testid="archive"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
  })

  it('emits select from the chosen item only', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)
    const archive = wrapper.findAllComponents(MoreActionsItem).find((item) => item.text().startsWith('Archive'))!
    await archive.trigger('click')

    expect(archive.emitted('select')).toHaveLength(1)
    const others = wrapper.findAllComponents(MoreActionsItem).filter((item) => item !== archive)
    expect(others.every((item) => item.emitted('select') === undefined)).toBe(true)
  })

  it('closes on Escape', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()

    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
  })

  it('closes on a click outside it', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)
    document.body.click()
    await flushPromises()

    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
  })

  it('keeps one menu open at a time: opening a second closes the first', async () => {
    const { wrapper } = await mountMenus({ testid: 'first' }, { testid: 'second' })
    wrapper.get<HTMLElement>('[data-testid="first-toggle"]').element.click()
    await flushPromises()
    wrapper.get<HTMLElement>('[data-testid="second-toggle"]').element.click()
    await flushPromises()

    expect(wrapper.find('[data-testid="first"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="second"]').exists()).toBe(true)
  })

  it('renders a disabled item as disabled: choosing it neither reports nor closes', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)
    const remind = wrapper.findAllComponents(MoreActionsItem).find((item) => item.text() === 'Remind')!
    await remind.trigger('click')
    await flushPromises()

    expect(remind.attributes('disabled')).toBeDefined()
    expect(remind.emitted('select')).toBeUndefined()
    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(true)
  })

  it('styles a destructive item red, and only that one', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)

    expect(wrapper.get('[data-testid="delete"]').classes()).toEqual(
      expect.arrayContaining(['text-status-rejected', 'hover:bg-status-rejected-soft']),
    )
    expect(wrapper.get('[data-testid="flag"]').classes()).not.toContain('hover:bg-status-rejected-soft')
    expect(wrapper.get('[data-testid="flag"]').classes()).not.toContain('text-status-rejected')
  })

  it('keeps a hint at normal weight, whatever its label weight', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)

    expect(wrapper.get('[data-testid="archive"]').classes()).toContain('font-medium')
    expect(wrapper.get('[data-testid="archive"] span + span').classes()).toContain('font-normal')
  })

  it('renders an item hint as a second line under its label', async () => {
    const { wrapper } = await mountMenus({})
    await open(wrapper)
    const lines = wrapper.get('[data-testid="archive"]').findAll('span').map((line) => line.text())

    expect(lines).toEqual(['Archive', 'Out of the active queue.'])
  })

  it('renders a `to` item as a link that navigates and closes the menu', async () => {
    const { wrapper, router } = await mountMenus({})
    await open(wrapper)
    const view = wrapper.get('[data-testid="view"]')

    expect(view.element.tagName).toBe('A')
    expect(view.attributes('href')).toBe('/elsewhere')
    await view.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/elsewhere')
    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
  })

  /**
   * The menu shares behaviour, not a new design: each variant keeps, class for class, the look its
   * screen hand-built before the menu was extracted.
   */
  it('renders a disabled `to` item as a disabled button that neither navigates nor closes', async () => {
    const { wrapper, router } = await mountMenus({})
    await open(wrapper)
    const gone = wrapper.get('[data-testid="gone"]')

    expect(gone.element.tagName).toBe('BUTTON')
    expect(gone.attributes('disabled')).toBeDefined()
    expect(gone.attributes('href')).toBeUndefined()
    await gone.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
    expect(wrapper.find('[data-testid="menu"]').exists()).toBe(true)
  })

  it.each(['header', 'document-row', 'queue-row'] as const)(
    'stacks a hinted item\'s label over its hint in the %s variant',
    async (variant) => {
      const { wrapper } = await mountMenus({ variant })
      await open(wrapper)

      expect(wrapper.get('[data-testid="archive"]').classes()).toEqual(
        expect.arrayContaining(['flex', 'flex-col', 'gap-[2px]']),
      )
      expect(wrapper.get('[data-testid="archive"]').classes()).not.toContain('block')
    },
  )

  it('restyles its items when the variant changes after they rendered', async () => {
    const router = makeRouter()
    await router.push('/')
    const wrapper = mount(Host, {
      props: { variant: 'header' },
      global: { plugins: [router] },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await open(wrapper)
    expect(wrapper.get('[data-testid="flag"]').classes()).toContain('py-[9px]')

    await wrapper.setProps({ variant: 'queue-row' })

    expect(wrapper.get('[data-testid="flag"]').classes()).toEqual(expect.arrayContaining(['rounded-icon', 'px-3', 'py-2']))
  })

  describe('keyboard and focus', () => {
    const focused = () => (document.activeElement as HTMLElement | null)?.dataset.testid
    const press = async (wrapper: VueWrapper, key: string) => {
      await wrapper.get(`[data-testid="${focused()}"]`).trigger('keydown', { key })
      await flushPromises()
    }

    it('moves focus to the first enabled item when it opens', async () => {
      const { wrapper } = await mountMenus({})
      await open(wrapper)

      expect(focused()).toBe('flag')
    })

    it('cycles the enabled items with ArrowDown and ArrowUp, skipping disabled ones and wrapping', async () => {
      const { wrapper } = await mountMenus({})
      await open(wrapper)

      const seen: Array<string | undefined> = []
      for (let i = 0; i < 4; i++) {
        await press(wrapper, 'ArrowDown')
        seen.push(focused())
      }
      expect(seen).toEqual(['archive', 'delete', 'view', 'flag'])

      await press(wrapper, 'ArrowUp')
      expect(focused()).toBe('view')
    })

    it('jumps to the last and first enabled item with End and Home', async () => {
      const { wrapper } = await mountMenus({})
      await open(wrapper)

      await press(wrapper, 'End')
      expect(focused()).toBe('view')
      await press(wrapper, 'Home')
      expect(focused()).toBe('flag')
    })

    it('opens from the trigger with ArrowDown onto the first item, and ArrowUp onto the last', async () => {
      const { wrapper } = await mountMenus({})
      const trigger = wrapper.get<HTMLElement>('[data-testid="menu-toggle"]')

      trigger.element.focus()
      await trigger.trigger('keydown', { key: 'ArrowDown' })
      await flushPromises()
      expect(wrapper.find('[data-testid="menu"]').exists()).toBe(true)
      expect(focused()).toBe('flag')

      await press(wrapper, 'Escape')
      await trigger.trigger('keydown', { key: 'ArrowUp' })
      await flushPromises()
      expect(focused()).toBe('view')
    })

    it('closes on Escape and returns focus to the trigger', async () => {
      const { wrapper } = await mountMenus({})
      await open(wrapper)
      await press(wrapper, 'Escape')

      expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
      expect(focused()).toBe('menu-toggle')
    })

    it('closes on Tab without holding focus back', async () => {
      const { wrapper } = await mountMenus({})
      await open(wrapper)
      await press(wrapper, 'Tab')

      expect(wrapper.find('[data-testid="menu"]').exists()).toBe(false)
    })

    it('has focus back on the trigger by the time the choice is reported', async () => {
      const router = makeRouter()
      await router.push('/')
      let focusedOnSelect: string | undefined
      const wrapper = mount(
        defineComponent({
          render: () =>
            h(MoreActionsMenu, { label: 'More actions', triggerTestid: 'menu-toggle', menuTestid: 'menu' }, () =>
              h(
                MoreActionsItem,
                { 'data-testid': 'delete', onSelect: () => (focusedOnSelect = focused()) },
                () => 'Delete',
              ),
            ),
        }),
        { global: { plugins: [router] }, attachTo: document.body },
      )
      mounted.push(wrapper)
      await open(wrapper)
      await wrapper.get('[data-testid="delete"]').trigger('click')

      expect(focusedOnSelect).toBe('menu-toggle')
    })
  })

  describe('keeps each screen\'s pre-extraction look', () => {
    const LOOKS: Record<
      Variant,
      { trigger: string; panel: string; neutral: string; destructive: string; root: string }
    > = {
      header: {
        root: 'relative shrink-0',
        trigger:
          'flex h-9 w-9 cursor-pointer items-center justify-center rounded-control border border-line-strong bg-white text-body-lg font-bold text-ink-secondary hover:bg-canvas',
        panel:
          'absolute right-0 top-[42px] z-10 flex w-[240px] flex-col rounded-row border border-line bg-white p-[6px] shadow-lg',
        neutral:
          'flex cursor-pointer flex-col gap-[2px] rounded-icon px-3 py-[9px] text-left text-[13px] font-medium text-ink hover:bg-canvas',
        destructive:
          'flex cursor-pointer flex-col gap-[2px] rounded-icon px-3 py-[9px] text-left text-[13px] font-semibold text-status-rejected hover:bg-status-rejected-soft',
      },
      'document-row': {
        root: 'relative shrink-0',
        trigger:
          'flex h-8 w-8 cursor-pointer items-center justify-center rounded-icon border border-line text-meta font-bold text-ink-secondary hover:bg-canvas',
        panel:
          'absolute right-0 top-[32px] z-10 flex w-[190px] flex-col rounded-row border border-line bg-white p-[6px] shadow-lg',
        neutral: 'cursor-pointer rounded-icon px-3 py-[7px] text-left text-[13px] font-medium text-ink hover:bg-canvas',
        destructive:
          'cursor-pointer rounded-icon px-3 py-[7px] text-left text-[13px] font-semibold text-status-rejected hover:bg-status-rejected-soft',
      },
      // Placed against its own cell, below the trigger, like every table row's menu.
      'queue-row': {
        root: 'relative',
        trigger:
          'flex h-8 w-8 cursor-pointer items-center justify-center rounded-icon text-ink-secondary hover:bg-line hover:text-ink aria-expanded:bg-line aria-expanded:text-ink',
        panel: 'absolute right-0 top-full z-10 mt-1 w-[180px] rounded-row border border-line bg-white p-1.5 shadow-menu',
        neutral: 'block w-full cursor-pointer rounded-icon px-3 py-2 text-left text-[13px] text-ink hover:bg-canvas',
        destructive:
          'block w-full cursor-pointer rounded-icon px-3 py-2 text-left text-[13px] font-semibold text-status-rejected hover:bg-status-rejected-soft',
      },
      // The queue row's trigger, with a positioned wrapper and a panel wide enough for an item's hint.
      'user-row': {
        root: 'relative',
        trigger:
          'flex h-8 w-8 cursor-pointer items-center justify-center rounded-icon text-ink-secondary hover:bg-line hover:text-ink aria-expanded:bg-line aria-expanded:text-ink',
        panel: 'absolute right-0 top-full z-10 mt-1 w-72 rounded-row border border-line bg-white p-1.5 shadow-menu',
        neutral: 'block w-full cursor-pointer rounded-icon px-3 py-2 text-left text-[13px] font-medium text-ink hover:bg-canvas',
        destructive:
          'block w-full cursor-pointer rounded-icon px-3 py-2 text-left text-[13px] font-semibold text-status-rejected hover:bg-status-rejected-soft',
      },
    }

    const classesOf = (wrapper: VueWrapper, selector: string) =>
      wrapper
        .get(selector)
        .classes()
        .filter((c) => !c.startsWith('disabled:'))
        .sort()
    const split = (classes: string) => classes.split(' ').filter(Boolean).sort()

    it.each(Object.keys(LOOKS) as Variant[])('%s', async (variant) => {
      const look = LOOKS[variant]
      const { wrapper } = await mountMenus({ variant })
      await open(wrapper)

      expect(wrapper.get('[data-testid="menu-toggle"]').element.parentElement!.className).toBe(look.root)
      expect(classesOf(wrapper, '[data-testid="menu-toggle"]')).toEqual(split(look.trigger))
      expect(classesOf(wrapper, '[data-testid="menu"]')).toEqual(split(look.panel))
      expect(classesOf(wrapper, '[data-testid="flag"]')).toEqual(split(look.neutral))
      expect(classesOf(wrapper, '[data-testid="delete"]')).toEqual(split(look.destructive))
    })

    it('draws the queue-row trigger as the three-dot icon, every other variant as ⋮', async () => {
      const { wrapper: queue } = await mountMenus({ variant: 'queue-row' })
      const { wrapper: header } = await mountMenus({ variant: 'header', testid: 'header' })

      expect(queue.get('[data-testid="menu-toggle"]').findAll('svg circle')).toHaveLength(3)
      expect(queue.get('[data-testid="menu-toggle"]').text()).toBe('')
      expect(header.get('[data-testid="header-toggle"]').text()).toBe('⋮')
    })

    it('defaults to the header look', async () => {
      const { wrapper } = await mountMenus({})

      expect(classesOf(wrapper, '[data-testid="menu-toggle"]')).toEqual(split(LOOKS.header.trigger))
    })
  })

  describe('placement', () => {
    /** Lays out a trigger at `triggerTop` (32px tall), the panel 4px under it (180px tall), in an anchor ending at 500. */
    function layOut(triggerTop: number, viewportHeight: number) {
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(viewportHeight)
      vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const testid = this.dataset.testid
        if (testid === 'menu-toggle') return new DOMRect(0, triggerTop, 32, 32)
        if (testid === 'menu') return new DOMRect(0, triggerTop + 36, 180, 180)
        return new DOMRect(0, 0, 1000, 500)
      })
    }

    afterEach(() => vi.restoreAllMocks())

    it('opens downwards when the panel fits below the trigger', async () => {
      layOut(100, 800)
      const { wrapper } = await mountMenus({ variant: 'queue-row' })
      await open(wrapper)

      expect(wrapper.get('[data-testid="menu"]').attributes('style')).toBeUndefined()
    })

    it('opens upwards, keeping its gap to the trigger, when there is no room below but there is above', async () => {
      layOut(400, 500)
      const { wrapper } = await mountMenus({ variant: 'queue-row' })
      await open(wrapper)

      // anchor bottom 500 − trigger top 400 + gap 4
      expect(wrapper.get('[data-testid="menu"]').attributes('style')).toBe('top: auto; bottom: 104px;')
    })

    it('stays downwards when it fits neither below nor above', async () => {
      layOut(100, 200)
      const { wrapper } = await mountMenus({ variant: 'queue-row' })
      await open(wrapper)

      expect(wrapper.get('[data-testid="menu"]').attributes('style')).toBeUndefined()
    })

    it('forgets an upward placement once it closes', async () => {
      layOut(400, 500)
      const { wrapper } = await mountMenus({ variant: 'queue-row' })
      await open(wrapper)
      await open(wrapper)
      layOut(100, 800)
      await open(wrapper)

      expect(wrapper.get('[data-testid="menu"]').attributes('style')).toBeUndefined()
    })
  })
})
