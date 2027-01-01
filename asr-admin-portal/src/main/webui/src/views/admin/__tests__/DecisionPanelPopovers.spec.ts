import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DOMWrapper, mount, type VueWrapper } from '@vue/test-utils'
import { Transition, type ComponentPublicInstance, type TransitionProps } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import DecisionPanel from '@basic-data-infrastructure/admin-portal/views/admin/DecisionPanel.vue'
import ReviewGuideDrawer from '@basic-data-infrastructure/admin-portal/views/admin/ReviewGuideDrawer.vue'
import { i18n } from '@/i18n'
import type { Evaluation } from '@/data'
import * as wire from '@/data/mock/wire'

/**
 * Both popovers render through `Teleport to="body"`, so they land in the real document rather
 * than inside `wrapper`'s own detached element tree — `wrapper.find`/`get` cannot see across
 * that boundary (see RequestsListView.spec.ts's own note on PrimeVue's Dialog for the same
 * reason). Querying `document` directly, wrapped in a `DOMWrapper`, keeps the rest of these
 * assertions (`.find`, `.text()`, …) unchanged.
 */
function teleportedPopup(testId: string): DOMWrapper<Element> | null {
  const el = document.querySelector(`[data-testid="${testId}"]`)
  return el ? new DOMWrapper(el) : null
}

/**
 * The decision confirm dialog and the check-evidence modal append to the document body, so their
 * content is outside `wrapper`'s own element tree and only a document-level lookup finds it.
 * Every mount is unmounted after its test, so no stale body node is found ahead of the live one.
 */
function inBody(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body)
}

const REQUEST_ID = '11111111-1111-1111-1111-111111111111'
const LEGAL_NAME = 'Test Org'

const EVALUATION: Evaluation = {
  rollup: 'ATTENTION',
  checks: [],
  attributeRequirements: [
    wire.attributeRequirement({
      id: 'test-decision',
      labelKey: 'test.label',
      defaultLabel: 'Test Decision',
      suggestedRollup: 'ATTENTION',
      checks: []
    })
  ]
}

describe('DecisionPanel Popovers v2', () => {
  // The dismissal behaviour under test here (outside-click, Escape) is wired through `window`
  // listeners (see DecisionPanel.vue's `closePopovers`/`onKeydown`), which only see events that
  // actually reach `window` — an event dispatched on a node that vue-test-utils left detached
  // from `document` never bubbles that far. Attaching every mount keeps that path real; both
  // popovers still teleport to document.body, so an un-unmounted wrapper would leave its node
  // there for the next test's own `teleportedPopup` lookup to find first.
  let mounted: VueWrapper[] = []

  beforeEach(() => {
    setActivePinia(createPinia())
    mounted = []
  })

  afterEach(() => {
    mounted.forEach((wrapper) => wrapper.unmount())
  })

  function mountPanel() {
    const wrapper = mount(DecisionPanel, {
      attachTo: document.body,
      global: { plugins: [i18n] },
      props: {
        requestId: REQUEST_ID,
        legalName: LEGAL_NAME,
        evaluation: EVALUATION,
        decidable: true
      }
    })
    mounted.push(wrapper)
    return wrapper
  }

  it('shows an "x" close button in "How the review works" popover', async () => {
    const wrapper = mountPanel()
    
    await wrapper.get('[data-testid="how-review-works"]').trigger('click')

    const popup = teleportedPopup('how-review-works-popup')!
    const closeBtn = popup.get('[data-testid="how-review-works-close"]')

    // Should have an SVG (the 'x') and no "Close" text content (only aria-label)
    expect(closeBtn.find('svg').exists()).toBe(true)
    expect(closeBtn.text()).toBe('')
    expect(closeBtn.attributes('aria-label')).toBe('Close')

    await closeBtn.trigger('click')
    expect(teleportedPopup('how-review-works-popup')).toBeNull()
  })

  it('shows the new headers in the ReviewGuide', async () => {
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="how-review-works"]').trigger('click')

    const popup = teleportedPopup('how-review-works-popup')!

    // Steps header
    const headers = popup.findAll('h5')
    expect(headers[0].text().toUpperCase()).toBe('STEPS')

    // Your decision header
    expect(headers[1].text().toUpperCase()).toBe('YOUR DECISION')
  })

  it('closes status pill popover with the "x" button', async () => {
    const wrapper = mountPanel()

    const pill = wrapper.get('[data-testid="decision-status-pill-test-decision"]')
    await pill.trigger('click')

    const popup = teleportedPopup('decision-status-popup')!
    const closeBtn = popup.get('[data-testid="decision-status-popup-close"]')

    expect(closeBtn.find('svg').exists()).toBe(true)
    expect(closeBtn.attributes('aria-label')).toBe('Close')

    await closeBtn.trigger('click')
    expect(teleportedPopup('decision-status-popup')).toBeNull()
  })

  it('closes the "How the review works" popover on an outside click, even one landing on a decision\'s status pill', async () => {
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="how-review-works"]').trigger('click')
    expect(teleportedPopup('how-review-works-popup')).not.toBeNull()

    // A click anywhere outside is handled by a `window` listener, so it has to be dispatched
    // on `window` itself rather than simulated through vue-test-utils' `trigger`.
    const pill = wrapper.get('[data-testid="decision-status-pill-test-decision"]').element
    pill.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await wrapper.vm.$nextTick()

    expect(teleportedPopup('how-review-works-popup')).toBeNull()
  })

  it('closes the "How the review works" popover on an outside click landing on the kebab menu', async () => {
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="how-review-works"]').trigger('click')
    expect(teleportedPopup('how-review-works-popup')).not.toBeNull()

    const kebab = wrapper.get('[data-testid="decision-menu-toggle-test-decision"]').element
    kebab.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await wrapper.vm.$nextTick()

    expect(teleportedPopup('how-review-works-popup')).toBeNull()
  })

  it('closes an open status popover on Escape while focus is on the pill\'s own popover close button', async () => {
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="decision-status-pill-test-decision"]').trigger('click')
    expect(teleportedPopup('decision-status-popup')).not.toBeNull()

    const closeBtn = teleportedPopup('decision-status-popup')!.get('[data-testid="decision-status-popup-close"]').element
    // Escape is handled by a `window` listener, so dispatch it on the focused element and let it
    // bubble, the same way a real keypress would.
    closeBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wrapper.vm.$nextTick()

    expect(teleportedPopup('decision-status-popup')).toBeNull()
  })

  it('closes an open status popover on Escape while focus is on the Yes/No menu', async () => {
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="decision-status-pill-test-decision"]').trigger('click')
    expect(teleportedPopup('decision-status-popup')).not.toBeNull()

    await wrapper.get('[data-testid="decision-menu-toggle-test-decision"]').trigger('click')
    const yesBtn = wrapper.get('[data-testid="decision-yes-test-decision"]').element
    yesBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wrapper.vm.$nextTick()

    expect(teleportedPopup('decision-status-popup')).toBeNull()
  })

  it('does not open the evidence modal when Escape is pressed on the Yes/No menu', async () => {
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="decision-menu-toggle-test-decision"]').trigger('click')
    const yesBtn = wrapper.get('[data-testid="decision-yes-test-decision"]').element
    yesBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wrapper.vm.$nextTick()

    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(false)
  })
})

/**
 * `popoverFixedStyle` clamps against `window.innerHeight`, mirroring the treatment already
 * given to the Review column's horizontal placement. `popoverFixedStyle` itself is not
 * exported, so every case here observes it through the popover's own inline `style` attribute.
 */
describe('DecisionPanel popover viewport clamp', () => {
  let wrapper: ReturnType<typeof mount> | undefined
  let originalInnerHeight: number

  beforeEach(() => {
    setActivePinia(createPinia())
    originalInnerHeight = window.innerHeight
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    Object.defineProperty(window, 'innerHeight', { value: originalInnerHeight, configurable: true })
  })

  function setInnerHeight(px: number) {
    Object.defineProperty(window, 'innerHeight', { value: px, configurable: true })
  }

  function stubRect(el: Element, rect: Partial<DOMRect>) {
    const full: DOMRect = {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      toJSON: () => ({}),
      ...rect,
    }
    ;(el as HTMLElement).getBoundingClientRect = () => full
  }

  function mountPanel() {
    wrapper = mount(DecisionPanel, {
      global: { plugins: [i18n] },
      props: {
        requestId: REQUEST_ID,
        legalName: LEGAL_NAME,
        evaluation: EVALUATION,
        decidable: true,
      },
    })
    return wrapper
  }

  it('clamps the status popover when its anchor sits low in the viewport', async () => {
    const w = mountPanel()
    setInnerHeight(200)
    const pill = w.get('[data-testid="decision-status-pill-test-decision"]')
    stubRect(pill.element, { top: 170, bottom: 190, left: 20, right: 100 })

    await pill.trigger('click')

    const style = teleportedPopup('decision-status-popup')!.attributes('style')!
    const top = Number(/top:\s*(-?\d+(?:\.\d+)?)px/.exec(style)![1])
    const maxHeightMatch = /max-height:\s*(\d+(?:\.\d+)?)px/.exec(style)
    expect(maxHeightMatch).not.toBeNull()
    expect(style).toContain('overflow-y: auto')
    const maxHeight = Number(maxHeightMatch![1])
    expect(top + maxHeight).toBeLessThanOrEqual(200)
    expect(top).toBeGreaterThanOrEqual(0)
  })

  it('does not flip a status popover whose anchor fits below it, but still caps it against the viewport', async () => {
    const w = mountPanel()
    setInnerHeight(768)
    const pill = w.get('[data-testid="decision-status-pill-test-decision"]')
    stubRect(pill.element, { top: 100, bottom: 120, left: 20, right: 100 })

    await pill.trigger('click')

    const style = teleportedPopup('decision-status-popup')!.attributes('style')!
    // Unclamped placement: still at the natural rect.bottom + POPOVER_GAP_PX offset, not flipped
    // to the viewport's top margin.
    expect(style).toContain('top: 124px')
    // The safety-net cap is present regardless — sized to the real room below the popover, not
    // the 320px estimate — so real content taller than guessed still cannot overflow the
    // viewport unreachably.
    const maxHeightMatch = /max-height:\s*(\d+(?:\.\d+)?)px/.exec(style)
    expect(maxHeightMatch).not.toBeNull()
    expect(Number(maxHeightMatch![1])).toBe(768 - 124 - 8)
    expect(style).toContain('overflow-y: auto')
  })

  it('keeps the horizontal clamp unchanged for a normal and a left-edge anchor', async () => {
    const w = mountPanel()
    setInnerHeight(768)
    const pill = w.get('[data-testid="decision-status-pill-test-decision"]')

    stubRect(pill.element, { top: 100, bottom: 120, left: 400, right: 500 })
    await pill.trigger('click')
    let style = teleportedPopup('decision-status-popup')!.attributes('style')!
    expect(style).toContain(`left: ${Math.max(8, 500 - 320)}px`)
    await pill.trigger('click')

    stubRect(pill.element, { top: 100, bottom: 120, left: 0, right: 50 })
    await pill.trigger('click')
    style = teleportedPopup('decision-status-popup')!.attributes('style')!
    expect(style).toContain('left: 8px')
  })

  it('never places a clamped popover at a negative top for an anchor near the top', async () => {
    const w = mountPanel()
    setInnerHeight(100)
    const pill = w.get('[data-testid="decision-status-pill-test-decision"]')
    stubRect(pill.element, { top: 5, bottom: 25, left: 20, right: 100 })

    await pill.trigger('click')

    const style = teleportedPopup('decision-status-popup')!.attributes('style')!
    const top = Number(/top:\s*(-?\d+(?:\.\d+)?)px/.exec(style)![1])
    expect(top).toBeGreaterThanOrEqual(0)
  })

  it('reapplies the clamp on scroll and resize for the status popover', async () => {
    const w = mountPanel()
    setInnerHeight(768)

    const pill = w.get('[data-testid="decision-status-pill-test-decision"]')
    stubRect(pill.element, { top: 100, bottom: 120, left: 20, right: 100 })
    await pill.trigger('click')
    expect(teleportedPopup('decision-status-popup')!.attributes('style')).toContain('top: 124px')

    setInnerHeight(200)
    stubRect(pill.element, { top: 170, bottom: 190, left: 20, right: 100 })
    window.dispatchEvent(new Event('resize'))
    await w.vm.$nextTick()
    const style = teleportedPopup('decision-status-popup')!.attributes('style')!
    expect(style).toContain('max-height')
    expect(style).toContain('top: 8px')
  })
})

/**
 * The "How the review works" explainer renders as a fixed-geometry, viewport-edge drawer rather
 * than an anchor-computed popover, so its own coverage lives apart from the anchor-clamp suite
 * above: nothing here depends on the trigger's bounding rect.
 */
describe('DecisionPanel "How the review works" drawer', () => {
  let wrapper: VueWrapper | undefined

  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
  })

  function mountPanel() {
    wrapper = mount(DecisionPanel, {
      attachTo: document.body,
      global: { plugins: [i18n] },
      props: {
        requestId: REQUEST_ID,
        legalName: LEGAL_NAME,
        evaluation: EVALUATION,
        decidable: true,
      },
    })
    return wrapper
  }

  it('opens a right-anchored, full-height, 390px drawer with a dimmed scrim', async () => {
    const w = mountPanel()

    await w.get('[data-testid="how-review-works"]').trigger('click')

    const drawer = teleportedPopup('review-guide-drawer')!
    expect(drawer.classes()).toContain('w-[390px]')
    expect(drawer.classes()).toContain('h-full')
    expect(drawer.classes()).toContain('right-0')

    const scrim = teleportedPopup('how-review-works-scrim')!
    expect(scrim.attributes('style')).toContain('background-color: rgba(15, 16, 21, 0.4)')
  })

  it('closes the drawer when the scrim is clicked', async () => {
    const w = mountPanel()

    await w.get('[data-testid="how-review-works"]').trigger('click')
    expect(teleportedPopup('review-guide-drawer')).not.toBeNull()

    await teleportedPopup('how-review-works-scrim')!.trigger('click')

    expect(teleportedPopup('review-guide-drawer')).toBeNull()
  })

  it('renders the unchanged ReviewGuide content inside the drawer', async () => {
    const w = mountPanel()

    await w.get('[data-testid="how-review-works"]').trigger('click')

    const drawer = teleportedPopup('review-guide-drawer')!
    expect(drawer.find('[data-testid="review-guide-criteria"]').exists()).toBe(true)
  })

  it('moves focus into the drawer on open and back to the trigger on close', async () => {
    const w = mountPanel()

    const trigger = w.get('[data-testid="how-review-works"]').element as HTMLElement
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    await w.get('[data-testid="how-review-works"]').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    const drawer = teleportedPopup('review-guide-drawer')!.element as HTMLElement
    expect(document.activeElement).toBe(drawer)

    await teleportedPopup('how-review-works-close')!.trigger('click')

    expect(document.activeElement).toBe(trigger)
  })

  // jsdom implements no computed CSS transitions and fires no transitionend, so a mount-and-close
  // test cannot observe the leave animation itself playing (or not). What it CAN observe is the
  // contract that makes it play: Vue only waits out a `<Transition>`'s leave phase when it knows
  // a duration, either by reading `transition-duration` off the toggled ROOT's computed style (0
  // here, since the root itself declares no `transition` — only its two children do) or from an
  // explicit `:duration` binding. Asserting the binding is what catches a future edit that drops
  // it and silently reintroduces the instant-disappear bug.
  it('declares an explicit Transition duration so the leave animation is not skipped', () => {
    wrapper = mount(ReviewGuideDrawer, {
      global: { plugins: [i18n] },
      props: { open: true }
    })

    // Vue declares the DOM `Transition` as a `FunctionalComponent`, so @vue/test-utils picks its
    // functional-component overload and types this call as a `DOMWrapper<Node>` — which has no
    // `props()`. At runtime it returns a real `VueWrapper` (component `transition`) whose props
    // read back fine, so the overload is wrong for this one component, not the call. Name what
    // actually comes back rather than reading props off a DOM wrapper.
    const transition = wrapper.findComponent(Transition) as unknown as VueWrapper<
      ComponentPublicInstance<TransitionProps>
    >
    expect(transition.exists()).toBe(true)
    expect(transition.props('duration')).toEqual({ enter: 220, leave: 220 })
  })
})
