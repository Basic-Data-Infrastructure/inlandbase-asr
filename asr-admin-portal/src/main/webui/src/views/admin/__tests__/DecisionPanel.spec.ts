import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import PrimeVue from 'primevue/config'

import DecisionPanel from '@basic-data-infrastructure/admin-portal/views/admin/DecisionPanel.vue'
import { i18n } from '@/i18n'
import { ConflictError, onboardingDataSource } from '@/data'
import type {
  AttestationRead,
  CheckResult,
  Evaluation,
  Evidence,
  Identifier,
  OnboardingActivity,
  OnboardingStatus,
  Rollup,
} from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { useAuthStore } from '@/stores/auth'
import { legalEvidenceVerdicts, type EvidenceValidationStatus } from '@/lib/evidenceVocabulary'
import { formatDateTime } from '@/lib/format'
import * as wire from '@/data/mock/wire'

/** One attestation a check read, naming the evidence row the modal resolves by `evidenceId`. */
function attestationRead(evidenceId: string, evidenceType: string): AttestationRead {
  return {
    attestationId: `attestation-${evidenceId}`,
    evidenceId,
    evidenceType,
    attestationType: 'accepted',
    support: 'AwaitingJudgement',
  }
}

/**
 * A seeded NeedsReview request, not an invented id: the panel now persists each
 * answer through the data source (COMP-896), so a request the mock does not
 * hold would refuse every write and no answer would stick.
 */
const REQUEST_ID = '11111111-1111-1111-1111-111111111111'
const LEGAL_NAME = 'Nordwind Fracht GmbH'
const IDENTIFIER_ID = '33333333-3333-3333-3333-333333333333'
const PENDING_IDENTIFIERS: Identifier[] = [
  wire.identifier({
    id: IDENTIFIER_ID,
    label: 'HRB 88221 (Amtsgericht Hamburg)',
    identifierUri: { scheme: { value: 'urn:xoev:hrb' }, value: 'HRB88221' },
    primary: true,
    validationStatus: 'Pending',
  }),
]

/**
 * A group as the evaluation response states it: the decision, the
 * ids of its own evidence, and the backend's own suggested light. Every
 * `suggestedRollup` below is a stated payload value, never derived from the
 * checks here — the panel renders what the payload says, so a fixture that
 * recomputed it could not tell a rendering bug from a rule bug.
 */
type Group = { id: string; defaultLabel: string; suggestedRollup?: Rollup; checkIds: string[] }

function evaluation(rollup: Rollup, checks: CheckResult[], groups: Group[]): Evaluation {
  return {
    rollup,
    checks,
    attributeRequirements: groups.map((group) =>
      wire.attributeRequirement({
        id: group.id,
        labelKey: `onboarding.evaluation.decision.${group.id}`,
        defaultLabel: group.defaultLabel,
        suggestedRollup: group.suggestedRollup ?? null,
        checks: group.checkIds
          .map((checkId) => checks.find((check) => check.checkId === checkId))
          .filter((check): check is CheckResult => check !== undefined),
      }),
    ),
  }
}

const NL_CHECKS: CheckResult[] = [
  wire.checkResult({
    checkId: 'registry.identifier',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'BLOCKS',
    overridableAtApproval: true,
    defaultMessage: 'Business registration number is present',
  }),
  wire.checkResult({
    checkId: 'identifier.verified',
    outcome: 'MISSING',
    submitObs: 'ADVISORY',
    acceptObs: 'BLOCKS',
    overridableAtApproval: true,
    defaultMessage: 'Registration number is verified',
  }),
  wire.checkResult({
    checkId: 'identifier.available',
    outcome: 'FAILED',
    submitObs: 'ADVISORY',
    acceptObs: 'BLOCKS_TECHNICAL',
    messageKey: 'onboarding.evaluation.identifier.available',
    defaultMessage: 'This company is not yet a participant',
  }),
  // The check the many-to-many test below hands to two decisions at once.
  wire.checkResult({
    checkId: 'register.active',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Company is active in the business register',
  }),
  wire.checkResult({
    checkId: 'terms.signed',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Terms and conditions are signed',
  }),
  wire.checkResult({
    checkId: 'terms.signatory-authorized',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Signatory is authorised to represent the company',
  }),
]

const NL_GROUPS: Group[] = [
  {
    id: 'valid-registered-company',
    defaultLabel: 'Company registration is valid',
    suggestedRollup: 'RED',
    checkIds: ['registry.identifier', 'identifier.verified', 'identifier.available', 'register.active'],
  },
  // The real evaluator declares this one with no evidence at all, so the
  // response offers no suggestion for it.
  { id: 'contact-person-identity', defaultLabel: 'Identity of the contact person', checkIds: [] },
  {
    id: 'terms-and-conditions-accepted',
    defaultLabel: 'Terms & conditions signed',
    suggestedRollup: 'ATTENTION',
    checkIds: ['terms.signed', 'terms.signatory-authorized'],
  },
]

/** Mirrors CtnNlOnboardingEvaluator's three-decision NL shape (TDR-CORE-0016). */
const NL_EVALUATION: Evaluation = evaluation('WAITING', NL_CHECKS, NL_GROUPS)

/**
 * The same NL shape with `identifier.available` satisfied, so nothing is left
 * at acceptObs=BLOCKS_TECHNICAL — the shape every approve-click case needs, since a
 * hard block disables the Approve button outright.
 */
const NL_EVALUATION_APPROVABLE: Evaluation = evaluation(
  'ATTENTION',
  NL_CHECKS.map((check) =>
    check.checkId === 'identifier.available' ? { ...check, outcome: 'SATISFIED' as const } : check,
  ),
  NL_GROUPS.map((group) =>
    group.id === 'valid-registered-company' ? { ...group, suggestedRollup: 'WAITING' as const } : group,
  ),
)

/** A country whose evaluator declares a different-shaped decision set entirely. */
const BE_EVALUATION: Evaluation = evaluation(
  'GREEN',
  [
    wire.checkResult({
      checkId: 'registry.enterpriseNumber',
      outcome: 'SATISFIED',
      submitObs: 'ADVISORY',
      acceptObs: 'BLOCKS',
      overridableAtApproval: true,
      defaultMessage: 'Valid enterprise number',
    }),
    wire.checkResult({
      checkId: 'register.vatValid',
      outcome: 'SATISFIED',
      submitObs: 'ADVISORY',
      acceptObs: 'ADVISORY',
      defaultMessage: 'VAT number valid',
    }),
  ],
  [
    {
      id: 'enterprise-number-verified',
      defaultLabel: 'Enterprise number verified',
      suggestedRollup: 'GREEN',
      checkIds: ['registry.enterpriseNumber'],
    },
    {
      id: 'vat-status-confirmed',
      defaultLabel: 'VAT status confirmed',
      suggestedRollup: 'GREEN',
      checkIds: ['register.vatValid'],
    },
  ],
)

let pinia: Pinia

/**
 * Every `mountPanel` call is tracked here so the module-scope `afterEach` below can unmount it.
 * Unmounting matters beyond the usual test hygiene: DecisionPanel's two popovers render through
 * `Teleport to="body"`, so a mount nobody unmounts leaves its teleported node sitting in the
 * real `document.body` forever — where `document.querySelector` (see `teleportedPopup` below)
 * would find it ahead of a later test's own, freshly-opened popup with the same `data-testid`.
 */
const mountedPanels: Array<ReturnType<typeof mount>> = []

function mountPanel(
  evaluationProp: Evaluation | undefined,
  decidable = true,
  identifiers: Identifier[] | undefined = undefined,
  evidencePool: Evidence[] | undefined = undefined,
) {
  const wrapper = mount(DecisionPanel, {
    props: { requestId: REQUEST_ID, legalName: LEGAL_NAME, evaluation: evaluationProp, decidable, identifiers, evidencePool },
    global: { plugins: [pinia, i18n, PrimeVue], stubs: { transition: false } },
    attachTo: document.body,
  })
  mountedPanels.push(wrapper)
  return wrapper
}

// The confirm modal is a PrimeVue Dialog: its open transition and Escape-listener
// binding settle over a real double requestAnimationFrame, not a single microtask
// flush (see StatusGuidePanel.spec.ts).
async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 50))
  await flushPromises()
}

afterEach(() => {
  while (mountedPanels.length > 0) {
    const wrapper = mountedPanels.pop()!
    // A test that needs a mid-test unmount (the locale loop below) already called this; Vue
    // warns rather than throws on a repeat unmount, so guard it instead of letting that warning
    // fail an otherwise-passing test.
    try {
      wrapper.unmount()
    } catch {
      // already unmounted
    }
  }
})

/**
 * Both popovers render through `Teleport to="body"`, so they land in the real document rather
 * than inside `wrapper`'s own detached element tree — `wrapper.find`/`get` cannot see across
 * that boundary. Querying `document` directly, wrapped in a `DOMWrapper`, keeps the rest of
 * these assertions (`.find`, `.text()`, …) unchanged.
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

/**
 * The Yes/No actions sit behind a per-row kebab. Opens every row's menu, so a test that answers
 * two decisions still finds both — the kebabs toggle independently by design.
 */
async function openDecisionMenus(wrapper: ReturnType<typeof mountPanel>) {
  for (const toggle of wrapper.findAll('[data-testid^="decision-menu-toggle-"]')) {
    const id = toggle.attributes('data-testid')!.replace('decision-menu-toggle-', '')
    if (!wrapper.find(`[data-testid="decision-yes-${id}"]`).exists()) {
      await toggle.trigger('click')
    }
  }
}

/** The reason the evidence modal's verdict form is given. */
const VERDICT_REASON = 'Matches the source document'

/** Types the mandatory reason into an open verdict form and confirms it. */
async function giveVerdictReason(
  wrapper: ReturnType<typeof mountPanel>,
  verdict: 'approve' | 'reject',
  checkId: string,
  reason = VERDICT_REASON,
) {
  await inBody().get(`[data-testid="modal-verdict-${verdict}-reason-${checkId}"]`).setValue(reason)
  await inBody().get(`[data-testid="modal-verdict-${verdict}-confirm-${checkId}"]`).trigger('click')
}

/** The reason {@link answer} gives an override. */
const OVERRIDE_REASON = 'Checked by hand'

/**
 * Answers one decision the way the admin does: clicks Yes or No, then gives the reason every answer
 * asks for and confirms.
 */
async function answer(wrapper: ReturnType<typeof mountPanel>, decisionId: string, value: 'yes' | 'no') {
  await wrapper.get(`[data-testid="decision-${value}-${decisionId}"]`).trigger('click')
  const reason = wrapper.find(`[data-testid="decision-override-reason-${decisionId}"]`)
  if (reason.exists()) {
    await reason.setValue(OVERRIDE_REASON)
    await wrapper.get(`[data-testid="decision-override-confirm-${decisionId}"]`).trigger('click')
  }
}

/** A register extract on the request. */
const WAIVER_POOL: Evidence[] = [
  wire.evidence({ id: 'waiver-extract', type: 'RegisterExtract', validationStatus: 'Approved', source: 'Automatic', createdAt: '2026-11-01T00:00:00Z', details: { fileName: 'kvk-extract.pdf' } }),
]

function rowFor(wrapper: ReturnType<typeof mountPanel>, label: string) {
  const row = wrapper.findAll('[data-testid="decision-row"]').find((candidate) => candidate.text().includes(label))
  expect(row).toBeTruthy()
  return row!
}

describe('DecisionPanel', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
    vi.spyOn(onboardingDataSource, 'getEvaluation').mockResolvedValue(NL_EVALUATION)
  })

  it('renders one row per decision in payload order, not one row per check', () => {
    const wrapper = mountPanel(NL_EVALUATION)

    const rows = wrapper.findAll('[data-testid="decision-row"]')
    expect(rows).toHaveLength(NL_EVALUATION.attributeRequirements!.length)
    expect(rows.length).not.toBe(NL_EVALUATION.checks!.length)
    const labels = [
      'Company registration is valid',
      'Identity of the contact person',
      'Terms & conditions signed',
    ]
    labels.forEach((label, index) => expect(rows[index]!.text().startsWith(label)).toBe(true))
  })

  it("lists exactly the decision's own evidence in each row, straight from the payload", () => {
    const wrapper = mountPanel(NL_EVALUATION)

    const signingRow = rowFor(wrapper, 'Terms & conditions signed')
    const messages = signingRow.findAll('[data-testid="decision-check"]').map((check) => check.text())
    // COMP-1184: an undecided outcome (PENDING/AWAITING_JUDGEMENT) now renders a `?` glyph in
    // CheckOutcomeIcon rather than an empty ring, so it is part of this row's rendered text.
    expect(messages).toEqual([
      '? Terms and conditions are signed',
      '? Signatory is authorised to represent the company',
    ])
    expect(signingRow.text()).not.toContain('Business registration number is present')
  })

  it('hides checks enforced at submission time from the decision checklist (option A)', () => {
    const submitBlockCheck: CheckResult = wire.checkResult({
      checkId: 'address.line1-present',
      outcome: 'SATISFIED',
      submitObs: 'BLOCKS',
      acceptObs: 'BLOCKS',
      defaultMessage: 'Registered office address is present',
    })
    const evalWithSubmit = evaluation('WAITING', [submitBlockCheck, ...NL_CHECKS], [
      {
        id: 'valid-registered-company',
        defaultLabel: 'Company registration is valid',
        suggestedRollup: 'RED',
        checkIds: ['address.line1-present', 'registry.identifier'],
      },
    ])
    const wrapper = mountPanel(evalWithSubmit)
    const validRow = rowFor(wrapper, 'Company registration is valid')
    const messages = validRow.findAll('[data-testid="decision-check"]').map((check) => check.text())
    expect(messages).not.toContain('Registered office address is present')
    expect(messages).toContain('Business registration number is present')
  })

  it('orders checks in the decision card according to the canonical admin presentation order', () => {
    const checks: CheckResult[] = [
      wire.checkResult({
        checkId: 'custom.other',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'ADVISORY',
        defaultMessage: 'Some other check',
      }),
      wire.checkResult({
        checkId: 'register.name-match',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'ADVISORY',
        defaultMessage: 'Company name matches the register',
      }),
      wire.checkResult({
        checkId: 'identifier.euid.verified',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'ADVISORY',
        defaultMessage: 'EUID is verified',
      }),
      wire.checkResult({
        checkId: 'register.active',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'ADVISORY',
        defaultMessage: 'Company is active in the business register',
      }),
      wire.checkResult({
        checkId: 'register.entry-present',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'ADVISORY',
        defaultMessage: 'Company entry is present in the business register',
      }),
      wire.checkResult({
        checkId: 'identifier.available',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'ADVISORY',
        defaultMessage: 'This company is not yet a participant',
      }),
    ]
    const evalData = evaluation('WAITING', checks, [
      {
        id: 'valid-registered-company',
        defaultLabel: 'Company registration is valid',
        suggestedRollup: 'GREEN',
        checkIds: checks.map((c) => c.checkId!),
      },
    ])
    const wrapper = mountPanel(evalData)
    const validRow = rowFor(wrapper, 'Company registration is valid')
    const messages = validRow.findAll('[data-testid="decision-check"]').map((check) => check.text())
    expect(messages).toEqual([
      'This company is not yet a participant',
      'Company entry is present in the business register',
      'Company is active in the business register',
      'Company name matches the register',
      'EUID is verified',
      'Some other check',
    ])
  })

  it('renders a check shared by two decisions under both — the many-to-many evidence a tag could not express', () => {
    const sharedCheck = evaluation('GREEN', NL_CHECKS, [
      { id: 'decision-a', defaultLabel: 'Decision A', suggestedRollup: 'GREEN', checkIds: ['register.active'] },
      { id: 'decision-b', defaultLabel: 'Decision B', suggestedRollup: 'GREEN', checkIds: ['register.active'] },
    ])
    const wrapper = mountPanel(sharedCheck)

    expect(rowFor(wrapper, 'Decision A').text()).toContain('Company is active in the business register')
    expect(rowFor(wrapper, 'Decision B').text()).toContain('Company is active in the business register')
  })

  it('renders correctly for a country with a wholly different decision set, no code change', () => {
    const wrapper = mountPanel(BE_EVALUATION)

    const rows = wrapper.findAll('[data-testid="decision-row"]')
    expect(rows).toHaveLength(2)
    expect(wrapper.text()).toContain('Enterprise number verified')
    expect(wrapper.text()).toContain('VAT status confirmed')
  })

  it('still renders a row for a decision with no evidence at all', () => {
    const wrapper = mountPanel(NL_EVALUATION)

    const identityRow = rowFor(wrapper, 'Identity of the contact person')
    expect(identityRow.findAll('[data-testid="decision-check"]')).toHaveLength(0)
  })

  it('answers a decision without deciding the request, and leaves the approve body carrying only its reason', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approve')
    const rejectSpy = vi.spyOn(onboardingDataSource, 'reject')
    const sendBackSpy = vi.spyOn(onboardingDataSource, 'sendBack')
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE, true, undefined, WAIVER_POOL)
    await openDecisionMenus(wrapper)

    await wrapper.find('[data-testid="decision-yes-valid-registered-company"]').trigger('click')
    await wrapper.find('[data-testid="decision-no-terms-and-conditions-accepted"]').trigger('click')

    expect(approveSpy).not.toHaveBeenCalled()
    expect(rejectSpy).not.toHaveBeenCalled()
    expect(sendBackSpy).not.toHaveBeenCalled()

    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await wrapper.find('[data-testid="modal-note"]').setValue('All checks satisfied.')
    await wrapper.find('[data-testid="modal-confirm"]').trigger('click')

    // The answers ride on their own rows, not on this body: approve takes the
    // request id, the one reason, and the per-check waivers — and nothing else.
    // In particular no decision answer leaks in here (COMP-913).
    expect(approveSpy).toHaveBeenCalledWith(REQUEST_ID, 'All checks satisfied.', [
      { checkId: 'identifier.verified', reason: 'All checks satisfied.' },
    ])
    expect(approveSpy.mock.calls[0]).toHaveLength(3)
  })

  it('closes the confirm modal on Escape', async () => {
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)
    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await settle()
    expect(inBody().find('[data-testid="decision-confirm-modal"]').exists()).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    // The close runs a leave transition; under load it can outlast one settle().
    await vi.waitFor(() => {
      expect(inBody().find('[data-testid="decision-confirm-modal"]').exists()).toBe(false)
    })
  })

  // dismissable-mask (index.mjs onMaskMouseDown/onMaskMouseUp): PrimeVue judges
  // by where the mousedown originated, not by a plain `click`.
  it('closes the confirm modal on a click on the mask itself', async () => {
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)
    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await settle()
    expect(inBody().find('[data-testid="decision-confirm-modal"]').exists()).toBe(true)

    const mask = inBody().find('[data-testid="decision-confirm-modal-mask"]').element
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    // The close runs a leave transition; under load it can outlast one settle().
    await vi.waitFor(() => {
      expect(inBody().find('[data-testid="decision-confirm-modal"]').exists()).toBe(false)
    })
  })

  it.each(['approve', 'reject'] as const)(
    'demands a non-empty reason before %s can be confirmed',
    async (decision) => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE, true, undefined, WAIVER_POOL)
      await openDecisionMenus(wrapper)
      const testId =
        decision === 'approve'
          ? 'action-approve'
          : 'action-reject'

      await wrapper.find(`[data-testid="${testId}"]`).trigger('click')
      expect(inBody().find('[data-testid="modal-confirm"]').attributes('disabled')).toBeDefined()

      await inBody().find('[data-testid="modal-note"]').setValue('A reason.')
      // Accept has a second condition beyond the reason — the waivers — so tick
      // them here to isolate what this spec is about. Their own gate is pinned
      // by the waiver specs below.
      expect(wrapper.find('[data-testid="modal-confirm"]').attributes('disabled')).toBeUndefined()
    },
  )

  it.each(['', '   '])('allows sendBack to be confirmed with the optional note %j', async (typed) => {
    const sendBackSpy = vi.spyOn(onboardingDataSource, 'sendBack')
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)
    await openDecisionMenus(wrapper)
    await wrapper.find('[data-testid="action-send-back"]').trigger('click')

    const note = inBody().get('[data-testid="modal-note"]')
    expect(note.attributes('required')).toBeUndefined()
    expect(note.element.closest('label')?.textContent).toContain('(optional)')
    await inBody().find('[data-testid="modal-note"]').setValue(typed)
    expect(inBody().find('[data-testid="modal-confirm"]').attributes('disabled')).toBeUndefined()

    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(sendBackSpy).toHaveBeenCalledWith('11111111-1111-1111-1111-111111111111', undefined)
  })

  describe('confirm modal styling', () => {
    it.each([
      ['action-approve', 'approve', 'max-w-modal'],
      ['action-reject', 'reject', 'max-w-modal'],
      ['action-send-back', 'sendBack', 'max-w-modal'],
    ] as const)('renders a 48px action-coloured icon badge and the right width for %s', async (trigger, decision, widthClass) => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)
      await openDecisionMenus(wrapper)

      await wrapper.find(`[data-testid="${trigger}"]`).trigger('click')

      const badge = wrapper.get('[data-testid="modal-icon-badge"]')
      expect(badge.classes()).toContain('size-12')
      expect(badge.find('svg').exists()).toBe(true)

      expect(inBody().get('[data-testid="decision-confirm-modal"]').classes()).toContain('max-w-modal')
    })

    it('renders decline as a solid destructive button (filled status-rejected, white text)', async () => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)
      await openDecisionMenus(wrapper)

      await wrapper.find('[data-testid="action-reject"]').trigger('click')

      const confirm = inBody().get('[data-testid="modal-confirm"]')
      expect(confirm.classes()).toContain('bg-status-rejected')
      expect(confirm.classes()).toContain('text-white')
    })

    it('keeps the reason required with a plain label', async () => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)
      await openDecisionMenus(wrapper)

      await wrapper.find('[data-testid="action-approve"]').trigger('click')

      const note = inBody().get('[data-testid="modal-note"]')
      expect(note.attributes('required')).toBeDefined()
      expect(note.element.closest('label')?.textContent?.trim()).toBe('Decision note')
    })

    it('uses the shared disabled opacity on the confirm button', async () => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)
      await openDecisionMenus(wrapper)

      await wrapper.find('[data-testid="action-approve"]').trigger('click')

      expect(wrapper.get('[data-testid="modal-confirm"]').classes()).toContain('disabled:opacity-50')
    })

    it('makes the three decision buttons 42px high', () => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

      for (const testId of ['action-approve', 'action-reject', 'action-send-back']) {
        const classes = wrapper.get(`[data-testid="${testId}"]`).classes()
        expect(classes).toContain('h-10.5')
        expect(classes).not.toContain('h-10')
      }
    })

    it('renders inline SVGs on the three action triggers, not Unicode glyphs', () => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

      for (const testId of ['action-approve', 'action-reject', 'action-send-back']) {
        const button = wrapper.get(`[data-testid="${testId}"]`)
        expect(button.find('svg').exists()).toBe(true)
        expect(button.text()).not.toMatch(/[✓✕↺]/)
      }
    })
  })

  it('never disables answering Yes on a decision carrying a red (MISSING/FAILED) check', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    // valid-registered-company carries a MISSING check above.
    const yesButton = wrapper.find('[data-testid="decision-yes-valid-registered-company"]')
    expect(yesButton.attributes('disabled')).toBeUndefined()

    await answer(wrapper, 'valid-registered-company', 'yes')
    expect(yesButton.attributes('aria-pressed')).toBe('true')
  })

  it('warns naming the red check when answering Yes on a decision carrying one, without disabling anything', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approve')
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    expect(wrapper.find('[data-testid="decision-red-warning"]').exists()).toBe(false)

    const yesButton = wrapper.find('[data-testid="decision-yes-valid-registered-company"]')
    await answer(wrapper, 'valid-registered-company', 'yes')

    const warning = wrapper.find('[data-testid="decision-red-warning"]')
    expect(warning.exists()).toBe(true)
    expect(warning.text()).toContain('This company is not yet a participant')

    // Yes stays enabled, and no second confirmation dialog appears.
    expect(yesButton.attributes('disabled')).toBeUndefined()
    expect(inBody().find('[role="dialog"]').exists()).toBe(false)
    expect(approveSpy).not.toHaveBeenCalled()
  })

  it('raises no warning for a decision whose only not-good checks are ADVISORY/AWAITING_JUDGEMENT (authorised to sign)', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await answer(wrapper, 'terms-and-conditions-accepted', 'yes')

    expect(wrapper.get('[data-testid="decision-yes-terms-and-conditions-accepted"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-testid="decision-red-warning"]').exists()).toBe(false)
  })

  it('clears the warning on answering No, and raises it again on answering Yes', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)
    const yesButton = wrapper.find('[data-testid="decision-yes-valid-registered-company"]')

    await answer(wrapper, 'valid-registered-company', 'yes')
    await flushPromises()
    expect(wrapper.find('[data-testid="decision-red-warning"]').exists()).toBe(true)

    await answer(wrapper, 'valid-registered-company', 'no')
    await flushPromises()
    expect(wrapper.find('[data-testid="decision-red-warning"]').exists()).toBe(false)

    await answer(wrapper, 'valid-registered-company', 'yes')
    await flushPromises()
    expect(wrapper.find('[data-testid="decision-red-warning"]').exists()).toBe(true)

    // Clicking the standing Yes again re-affirms it rather than clearing it:
    // there is no verb that returns a decision to unanswered (COMP-896).
    await yesButton.trigger('click')
    expect(wrapper.find('[data-testid="decision-red-warning"]').exists()).toBe(true)
  })

  // COMP-788: the kebab toggle and the Yes/No buttons all carry the named
  // `rounded-icon` token, not the arbitrary `rounded-[7px]` literal swept
  // off this file.
  it('renders the kebab toggle and the Yes/No buttons with rounded-icon, not the arbitrary literal', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    const kebab = wrapper.find('[data-testid^="decision-menu-toggle-"]')
    expect(kebab.classes()).toContain('rounded-icon')
    expect(kebab.classes()).not.toContain('rounded-[7px]')

    const yesButton = wrapper.find('[data-testid="decision-yes-valid-registered-company"]')
    expect(yesButton.classes()).toContain('rounded-icon')
    expect(yesButton.classes()).not.toContain('rounded-[7px]')

    const noButton = wrapper.find('[data-testid="decision-no-valid-registered-company"]')
    expect(noButton.classes()).toContain('rounded-icon')
    expect(noButton.classes()).not.toContain('rounded-[7px]')
  })
})

describe('DecisionPanel — Approve is hard-blocked by acceptObs, never by check id', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
  })

  /** A hard block that has nothing to do with identifiers or uniqueness. */
  const SANCTIONS_EVALUATION: Evaluation = evaluation(
    'RED',
    [
      wire.checkResult({
        checkId: 'sanctions.clear',
        outcome: 'FAILED',
        submitObs: 'ADVISORY',
        acceptObs: 'BLOCKS_TECHNICAL',
        defaultMessage: 'The organisation appears on a sanctions list',
      }),
    ],
    [
      {
        id: 'valid-registered-company',
        defaultLabel: 'Company registration is valid',
        suggestedRollup: 'RED',
        checkIds: ['sanctions.clear'],
      },
    ],
  )

  it('blocks Approve while a check is failing at acceptObs=BLOCKS_TECHNICAL', () => {
    const wrapper = mountPanel(NL_EVALUATION)

    expect(wrapper.find('[data-testid="action-approve"]').attributes('aria-disabled')).toBe('true')
  })

  it('keeps the blocked Approve button reachable by keyboard, and points it at the explanation', () => {
    // A natively `disabled` button leaves the tab order, and no browser
    // announces `title` on focus — so the explanation would be unreachable to a
    // keyboard user. `aria-disabled` on a focusable button plus
    // `aria-describedby` is what makes it reachable.
    const wrapper = mountPanel(NL_EVALUATION)

    const approve = wrapper.find('[data-testid="action-approve"]')
    expect(approve.attributes('disabled')).toBeUndefined()
    expect(approve.attributes('tabindex')).toBeUndefined()
    expect(approve.attributes('aria-disabled')).toBe('true')
    expect(approve.attributes('title')).toBeUndefined()

    const reason = approve.attributes('aria-describedby')
    expect(reason).toBe('approve-blocked-reason')
    const explanation = wrapper.find(`#${reason}`)
    expect(explanation.exists()).toBe(true)
    expect(explanation.text()).toContain(i18n.global.t('details.approveNotWaivable'))
  })

  it('sets aria-disabled to the string "false" and describes nothing while Approve is available', () => {
    const approve = mountPanel(NL_EVALUATION_APPROVABLE).find('[data-testid="action-approve"]')

    expect(approve.attributes('aria-disabled')).toBe('false')
    expect(approve.attributes('aria-describedby')).toBeUndefined()
  })

  it('surfaces an alert naming the offending hard-block check, and does not reuse the action-error channel', () => {
    const wrapper = mountPanel(NL_EVALUATION)

    const banner = wrapper.find('[data-testid="approve-blocked"]')
    expect(banner.exists()).toBe(true)
    expect(banner.text()).toContain('This company is not yet a participant')
    // The parent's `error` banner is a one-shot action failure it clears on the
    // next action; a standing condition pushed there outlives the block and is
    // erased by an unrelated one, so the panel must not emit it.
    expect(wrapper.emitted('error')).toBeUndefined()
  })

  /** identifier.alias-scheme as the CTN evaluators now state it: it blocks submit and approval. */
  const aliasEvaluation = (outcome: CheckResult['outcome']): Evaluation =>
    evaluation(
      outcome === 'SATISFIED' ? 'GREEN' : 'RED',
      [
        wire.checkResult({
          checkId: 'identifier.alias-scheme',
          outcome,
          submitObs: 'BLOCKS',
          acceptObs: 'BLOCKS_TECHNICAL',
          defaultMessage: 'Valid registration number for the intake country',
        }),
        wire.checkResult({
          checkId: 'register.active',
          outcome: 'SATISFIED',
          submitObs: 'ADVISORY',
          acceptObs: 'ADVISORY',
          defaultMessage: 'Company is active in the business register',
        }),
      ],
      [
        {
          id: 'valid-registered-company',
          defaultLabel: 'Company registration is valid',
          suggestedRollup: 'GREEN',
          checkIds: ['identifier.alias-scheme', 'register.active'],
        },
      ],
    )

  it('keeps a satisfied identifier.alias-scheme out of the review panel', () => {
    const wrapper = mountPanel(aliasEvaluation('SATISFIED'))

    const texts = wrapper.findAll('[data-testid="decision-check"]').map((check) => check.text())
    expect(texts).toEqual(['Company is active in the business register'])
    expect(wrapper.find('[data-testid="approve-blocked"]').exists()).toBe(false)
  })

  it('shows identifier.alias-scheme when the approve-blocked banner names it', () => {
    const wrapper = mountPanel(aliasEvaluation('MISSING'))

    expect(wrapper.find('[data-testid="approve-blocked"]').text()).toContain(
      'Valid registration number for the intake country',
    )
    const texts = wrapper.findAll('[data-testid="decision-check"]').map((check) => check.text())
    expect(texts.some((text) => text.includes('Valid registration number for the intake country'))).toBe(true)
  })

  it('says nothing on a request that offers no Approve button at all', () => {
    const wrapper = mountPanel(NL_EVALUATION, false)

    expect(wrapper.find('[data-testid="action-approve"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="approve-blocked"]').exists()).toBe(false)
    expect(wrapper.emitted('error')).toBeUndefined()
  })

  it('clicking the blocked Approve button opens no modal and calls nothing — the openModal guard, not the DOM', async () => {
    // The button is only `aria-disabled`, so this click really is dispatched
    // and the guard inside openModal is the one thing under test. Against a
    // natively `disabled` button, @vue/test-utils' trigger() short-circuits and
    // never dispatches at all, so the test passed without the guard existing.
    const approveSpy = vi.spyOn(onboardingDataSource, 'approve')
    const wrapper = mountPanel(NL_EVALUATION)
    const approve = wrapper.find('[data-testid="action-approve"]')
    expect(approve.attributes('disabled')).toBeUndefined()

    await approve.trigger('click')

    expect(inBody().find('[role="dialog"]').exists()).toBe(false)
    expect(approveSpy).not.toHaveBeenCalled()
  })

  it('gives the admin a visible signal on a blocked Approve click, rather than swallowing it silently', async () => {
    // A click on the aria-disabled button dispatches and returns with no other
    // observable effect (no modal, no call) — which reads to the admin as
    // nothing having happened. Moving focus onto the explanation the button
    // already points at via aria-describedby re-announces it to a screen
    // reader and gives a sighted admin a visible landing spot, on every
    // blocked click, not only the first render of the banner.
    const wrapper = mountPanel(NL_EVALUATION, true, undefined)
    document.body.appendChild(wrapper.element)
    try {
      const approve = wrapper.find('[data-testid="action-approve"]')

      await approve.trigger('click')

      const reason = wrapper.find('#approve-blocked-reason')
      expect(reason.exists()).toBe(true)
      expect(document.activeElement).toBe(reason.element)
    } finally {
      wrapper.element.remove()
    }
  })

  it('blocks on a fabricated non-identifier hard check too — the rule keys off acceptObs', () => {
    const wrapper = mountPanel(SANCTIONS_EVALUATION)

    expect(wrapper.find('[data-testid="action-approve"]').attributes('aria-disabled')).toBe('true')
    expect(wrapper.find('[data-testid="approve-blocked"]').text()).toContain(
      'The organisation appears on a sanctions list',
    )
  })

  it('leaves Approve clickable when the only failures are overridable acceptObs=BLOCKS or ADVISORY', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approve')
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE, true, undefined, WAIVER_POOL)

    const approve = wrapper.find('[data-testid="action-approve"]')
    expect(approve.attributes('aria-disabled')).toBe('false')
    expect(wrapper.find('[data-testid="approve-blocked"]').exists()).toBe(false)

    await approve.trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    await wrapper.find('[data-testid="modal-note"]').setValue('Overriding the unverified KvK number knowingly.')
    await wrapper.find('[data-testid="modal-confirm"]').trigger('click')

    // "Knowingly" is now the literal shape of the call: the waived check is
    // named in the body rather than left for the service to refuse.
    expect(approveSpy).toHaveBeenCalledWith(
      REQUEST_ID,
      'Overriding the unverified KvK number knowingly.',
      [
        {
          checkId: 'identifier.verified',
          reason: 'Overriding the unverified KvK number knowingly.',
        },
      ],
    )
  })

  it('leaves Approve clickable when no check is not-good above ADVISORY', () => {
    const wrapper = mountPanel(BE_EVALUATION)

    expect(wrapper.find('[data-testid="action-approve"]').attributes('aria-disabled')).toBe('false')
    expect(wrapper.find('[data-testid="approve-blocked"]').exists()).toBe(false)
    expect(wrapper.emitted('error')).toBeUndefined()
  })

  it('leaves Send back and Reject untouched — only Approve is gated', () => {
    const wrapper = mountPanel(NL_EVALUATION)

    expect(wrapper.find('[data-testid="action-reject"]').attributes('aria-disabled')).toBeUndefined()
    expect(wrapper.find('[data-testid="action-send-back"]').attributes('aria-disabled')).toBeUndefined()
  })

  // The applicant cannot edit an identifier after submission, so a rejected
  // one makes the request unfixable — Decline is the only way out.
  it('does not offer Send back when any identifier is rejected, and says why', () => {
    const wrapper = mountPanel(BE_EVALUATION, true, [
      wire.identifier({ label: 'KvK 68750110', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: IDENTIFIER_ID, validationStatus: 'Verified' }),
      wire.identifier({ label: 'KvK 68750110', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: '44444444-4444-4444-4444-444444444444', validationStatus: 'Rejected' }),
    ])

    expect(wrapper.find('[data-testid="action-send-back"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="send-back-unavailable"]').text()).toBe(
      i18n.global.t('details.sendBackUnavailable'),
    )
    expect(wrapper.find('[data-testid="action-reject"]').exists()).toBe(true)
  })

  it('offers Send back while no identifier is rejected', () => {
    const wrapper = mountPanel(BE_EVALUATION, true, PENDING_IDENTIFIERS)

    expect(wrapper.find('[data-testid="action-send-back"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="send-back-unavailable"]').exists()).toBe(false)
  })

  it('names a hard-blocking check by its id when the payload states no message for it', () => {
    // A check can reach the GUI before the register has any prose for it, and
    // the banner must still name it rather than trail off after the colon.
    const nameless: CheckResult = wire.checkResult({
      checkId: 'future.unmapped-check',
      outcome: 'FAILED',
      submitObs: 'ADVISORY',
      acceptObs: 'BLOCKS_TECHNICAL',
      defaultMessage: '',
    })
    const wrapper = mountPanel(
      evaluation('RED', [nameless], [
        { id: 'valid-registered-company', defaultLabel: 'Valid, registered company', suggestedRollup: 'RED', checkIds: ['future.unmapped-check'] },
      ]),
    )

    const banner = wrapper.find('[data-testid="approve-blocked"]')
    expect(banner.text()).toContain('future.unmapped-check')
    // Scoped to the reasons paragraph alone: the banner's second `<p>` always
    // follows it, so asserting against the whole banner text would never see
    // a trailing colon regardless of what this paragraph renders.
    expect(banner.find('p').text()).not.toMatch(/:\s*$/)
  })

  it('joins a named and a nameless hard check without a dangling separator', () => {
    const named: CheckResult = wire.checkResult({
      checkId: 'sanctions.clear',
      outcome: 'FAILED',
      submitObs: 'ADVISORY',
      acceptObs: 'BLOCKS_TECHNICAL',
      defaultMessage: 'The organisation appears on a sanctions list',
    })
    const nameless: CheckResult = wire.checkResult({
      checkId: 'future.unmapped-check',
      outcome: 'FAILED',
      submitObs: 'ADVISORY',
      acceptObs: 'BLOCKS_TECHNICAL',
      // The contract always sends a message; a check from a newer service may still send a blank one.
      defaultMessage: '',
    })
    const wrapper = mountPanel(
      evaluation('RED', [named, nameless], [
        { id: 'valid-registered-company', defaultLabel: 'Valid, registered company', suggestedRollup: 'RED', checkIds: ['sanctions.clear', 'future.unmapped-check'] },
      ]),
    )

    const text = wrapper.find('[data-testid="approve-blocked"]').text()
    expect(text).toContain('The organisation appears on a sanctions list; future.unmapped-check')
  })
})

describe('DecisionPanel — company registration decision and scheme checks', () => {
  it('answering Yes on valid-registered-company calls verifyDecision without locking the row', async () => {
    const verifyDecisionSpy = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue(undefined)
    const verifyIdentifierSpy = vi.spyOn(onboardingDataSource, 'verifyIdentifier')
    const wrapper = mountPanel(NL_EVALUATION, true, PENDING_IDENTIFIERS)
    await openDecisionMenus(wrapper)

    const yesBtn = wrapper.find('[data-testid="decision-yes-valid-registered-company"]')
    const noBtn = wrapper.find('[data-testid="decision-no-valid-registered-company"]')

    await answer(wrapper, 'valid-registered-company', 'yes')
    await flushPromises()

    expect(verifyDecisionSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, 'valid-registered-company', OVERRIDE_REASON)
    expect(verifyIdentifierSpy).not.toHaveBeenCalled()
    expect(yesBtn.attributes('disabled')).toBeUndefined()
    expect(noBtn.attributes('disabled')).toBeUndefined()
    expect(yesBtn.attributes('aria-pressed')).toBe('true')
  })

  it('answering No on valid-registered-company calls rejectDecision and remains revisable', async () => {
    const rejectDecisionSpy = vi.spyOn(onboardingDataSource, 'rejectDecision').mockResolvedValue(undefined)
    const rejectIdentifierSpy = vi.spyOn(onboardingDataSource, 'rejectIdentifier')
    const wrapper = mountPanel(NL_EVALUATION, true, PENDING_IDENTIFIERS)
    await openDecisionMenus(wrapper)

    const yesBtn = wrapper.find('[data-testid="decision-yes-valid-registered-company"]')
    const noBtn = wrapper.find('[data-testid="decision-no-valid-registered-company"]')

    await answer(wrapper, 'valid-registered-company', 'no')
    await flushPromises()

    expect(rejectDecisionSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, 'valid-registered-company', OVERRIDE_REASON)
    expect(rejectIdentifierSpy).not.toHaveBeenCalled()
    expect(yesBtn.attributes('disabled')).toBeUndefined()
    expect(noBtn.attributes('disabled')).toBeUndefined()
    expect(noBtn.attributes('aria-pressed')).toBe('true')
  })

  it('renders individual scheme verification checks under valid-registered-company', () => {
    const schemeEvaluation = evaluation(
      'WAITING',
      [
        wire.checkResult({
          checkId: 'identifier.kvk.verified',
          outcome: 'SATISFIED',
          submitObs: 'ADVISORY',
          acceptObs: 'BLOCKS',
          defaultMessage: 'KvK number is verified',
        }),
        wire.checkResult({
          checkId: 'identifier.vat-valid',
          outcome: 'PENDING',
          submitObs: 'ADVISORY',
          acceptObs: 'ADVISORY',
          defaultMessage: 'VAT number is valid',
        }),
      ],
      [
        {
          id: 'valid-registered-company',
          defaultLabel: 'Company registration is valid',
          suggestedRollup: 'WAITING',
          checkIds: ['identifier.kvk.verified', 'identifier.vat-valid'],
        },
      ],
    )

    const wrapper = mountPanel(schemeEvaluation)
    const checks = wrapper.findAll('[data-testid="decision-check"]')
    const checkTexts = checks.map((c) => c.text())

    // COMP-1184: VAT verification is undecided here, so its row now carries the CheckOutcomeIcon
    // `?` glyph — KvK's is SATISFIED (a checkmark svg, no text), so it stays unprefixed.
    expect(checkTexts).toEqual(
      expect.arrayContaining(['KvK number is verified', '? VAT number is valid']),
    )
  })
})

describe('DecisionPanel — one reason, and the card names what it overrides', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
  })

  /** Nothing negative anywhere: every decision the payload states is GREEN. */
  const ALL_GREEN: Evaluation = evaluation(
    'GREEN',
    [
      wire.checkResult({
        checkId: 'registry.identifier',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'BLOCKS',
        overridableAtApproval: true,
        defaultMessage: 'Business registration number is present',
      }),
    ],
    [
      {
        id: 'valid-registered-company',
        defaultLabel: 'Company registration is valid',
        suggestedRollup: 'GREEN',
        checkIds: ['registry.identifier'],
      },
      { id: 'contact-person-identity', defaultLabel: 'Identity of the contact person', checkIds: [] },
    ],
  )

  it.each(['approve', 'reject'] as const)(
    'shows exactly one reason input on the %s card, and confirm stays disabled until it is non-blank',
    async (decision) => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE, true, undefined, WAIVER_POOL)
      await openDecisionMenus(wrapper)

      await wrapper.find(`[data-testid="action-${decision}"]`).trigger('click')

      expect(inBody().findAll('[data-testid="modal-note"]')).toHaveLength(1)
      expect(inBody().findAll('textarea')).toHaveLength(1)
      expect(inBody().find('[data-testid="modal-confirm"]').attributes('disabled')).toBeDefined()

      await inBody().find('[data-testid="modal-note"]').setValue('   ')
      expect(inBody().find('[data-testid="modal-confirm"]').attributes('disabled')).toBeDefined()

      await wrapper.find('[data-testid="modal-note"]').setValue('The register agrees.')
      expect(wrapper.find('[data-testid="modal-confirm"]').attributes('disabled')).toBeUndefined()
    },
  )

  it('carries the typed reason through to approve', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approve')
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE, true, undefined, WAIVER_POOL)

    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await wrapper.find('[data-testid="modal-note"]').setValue('  Spoke to the KvK by phone.  ')
    await wrapper.find('[data-testid="modal-confirm"]').trigger('click')

    // Trimmed once, and the same trimmed reason rides each waiver: there is one
    // judgement here, not one per check.
    expect(approveSpy).toHaveBeenCalledWith(REQUEST_ID, 'Spoke to the KvK by phone.', [
      { checkId: 'identifier.verified', reason: 'Spoke to the KvK by phone.' },
    ])
  })

  it('carries the typed reason through to reject', async () => {
    const rejectSpy = vi.spyOn(onboardingDataSource, 'reject')
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

    await wrapper.find('[data-testid="action-reject"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('Not a transport operator.')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')

    expect(rejectSpy).toHaveBeenCalledWith(REQUEST_ID, 'Not a transport operator.')
  })

  // COMP-776: WHICH decisions are overridden and WHAT their negative evidence
  // says is now `evaluateReview`'s own rule, proven purely in
  // `reviewDecision.spec.ts` with no mounting at all. What is left here is the
  // wiring: that the panel actually renders `evaluateReview`'s overridden set
  // into the override card on Approve, and shows none when there is nothing
  // to show.
  it.each(['approve'] as const)(
    'renders the overridden decisions evaluateReview computes into the %s card',
    async (decision) => {
      const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

      await wrapper.find(`[data-testid="action-${decision}"]`).trigger('click')

      const overridden = inBody().findAll('[data-testid="modal-overridden-decision"]')
      expect(overridden).toHaveLength(2)
      expect(overridden.map((card) => card.text())).toEqual([
        'Step 1 approved by hand, not every check passed.',
        'Step 3 approved by hand, not every check passed.',
      ])
    },
  )

  it('shows no override block at all when evaluateReview finds nothing overridden', async () => {
    const wrapper = mountPanel(ALL_GREEN)

    await wrapper.find('[data-testid="action-approve"]').trigger('click')

    expect(inBody().find('[data-testid="modal-overridden"]').exists()).toBe(false)
    expect(inBody().findAll('[data-testid="modal-overridden-decision"]')).toHaveLength(0)
  })

  it('shows no override block on Decline — the steps already show what is not good', async () => {
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

    await wrapper.find('[data-testid="action-reject"]').trigger('click')

    expect(wrapper.find('[data-testid="modal-overridden"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="modal-note"]')).toHaveLength(1)
  })

  it('leaves Send back alone — it decides nothing, so it overrides nothing', async () => {
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

    await wrapper.find('[data-testid="action-send-back"]').trigger('click')

    expect(inBody().find('[data-testid="modal-overridden"]').exists()).toBe(false)
    expect(inBody().findAll('[data-testid="modal-note"]')).toHaveLength(1)
  })
})

describe('DecisionPanel — the review guide and the decision-row kebab', () => {
  /**
   * The review guide carries the 2026-08-17 design copy. Asserted by i18n KEY, not by the English
   * sentence — a copy edit is not a behaviour change, and pinning the prose here would make every
   * wording tweak a red.
   */
  describe('the review guide', () => {
    const CRITERIA = [
      'valid-registered-company',
      'contact-person-identity',
      'terms-and-conditions-accepted',
    ]
    const DECISIONS = ['approve', 'decline', 'sendBack']

    function openGuide(wrapper: ReturnType<typeof mountPanel>) {
      return wrapper.get('[data-testid="how-review-works"]').trigger('click')
    }

    it('lists the three acceptance criteria, numbered and in the declared order', async () => {
      const wrapper = mountPanel(NL_EVALUATION)
      await openGuide(wrapper)

      const popup = teleportedPopup('how-review-works-popup')!
      const items = popup.findAll('[data-testid^="review-guide-criterion-"]')
      expect(items.map((item) => item.attributes('data-testid'))).toEqual(
        CRITERIA.map((id) => `review-guide-criterion-${id}`),
      )
      CRITERIA.forEach((id, index) => {
        expect(items[index]!.text()).toContain(
          i18n.global.t(`details.reviewGuide.criteria.${id}.title`),
        )
        expect(items[index]!.text()).toContain(
          i18n.global.t(`details.reviewGuide.criteria.${id}.body`),
        )
      })
      // Numbered: an <ol> is what makes "criterion 3" mean anything to a screen reader too.
      expect(popup.find('ol[data-testid="review-guide-criteria"]').exists()).toBe(true)
    })

    it('explains the three decisions below a divider, after the criteria', async () => {
      const wrapper = mountPanel(NL_EVALUATION)
      await openGuide(wrapper)

      const popup = teleportedPopup('how-review-works-popup')!
      expect(popup.find('[data-testid="review-guide-divider"]').exists()).toBe(true)
      DECISIONS.forEach((id) => {
        const item = popup.get(`[data-testid="review-guide-decision-${id}"]`)
        expect(item.text()).toContain(i18n.global.t(`details.reviewGuide.decisions.${id}.title`))
        expect(item.text()).toContain(i18n.global.t(`details.reviewGuide.decisions.${id}.body`))
      })
      expect(popup.html().indexOf('review-guide-criteria')).toBeLessThan(
        popup.html().indexOf('review-guide-divider'),
      )
      expect(popup.html().indexOf('review-guide-divider')).toBeLessThan(
        popup.html().indexOf('review-guide-decision-approve'),
      )
    })

    it('carries the copy in Dutch and German too, with no silent fallback to English', async () => {
      for (const locale of ['nl-NL', 'de-DE'] as const) {
        i18n.global.locale.value = locale
        const wrapper = mountPanel(NL_EVALUATION)
        await openGuide(wrapper)
        const text = teleportedPopup('how-review-works-popup')!.text()

        for (const id of CRITERIA) {
          const english = i18n.global.t(`details.reviewGuide.criteria.${id}.body`, {}, { locale: 'en-GB' })
          expect(text).toContain(i18n.global.t(`details.reviewGuide.criteria.${id}.body`))
          expect(text).not.toContain(english)
        }
        // Unmount before the next locale's mount: its popup is teleported to the same
        // document.body, and a leftover one here would shadow the next iteration's lookup
        // (document.querySelector returns document order, not mount recency).
        wrapper.unmount()
      }
      i18n.global.locale.value = 'en-GB'
    })

    it('shows the same guide from a decision row status pill, which had only a placeholder', async () => {
      const wrapper = mountPanel(NL_EVALUATION)

      await wrapper.get('[data-testid="decision-status-pill-valid-registered-company"]').trigger('click')

      const popup = teleportedPopup('decision-status-popup')!
      expect(popup.findAll('[data-testid^="review-guide-criterion-"]')).toHaveLength(CRITERIA.length)
      expect(popup.find('[data-testid="review-guide-decision-approve"]').exists()).toBe(true)
    })

    it('no longer shows a coming-soon placeholder anywhere in the panel', () => {
      const wrapper = mountPanel(NL_EVALUATION)

      expect(wrapper.text()).not.toContain('coming soon')
      expect(i18n.global.te('details.reviewStatus.comingSoon')).toBe(false)
      expect(i18n.global.te('details.howReviewWorks.comingSoon')).toBe(false)
    })
  })

  /**
   * The Yes/No answers sit behind a per-row kebab, which affects reachability only — the
   * assertions below are on the ANSWER (the pill's own read-out and the decision write), not on
   * the buttons, so a regression that reaches setAnswer some other way still fails here.
   */
  describe('the decision-row kebab', () => {
    const DECISION = 'valid-registered-company'

    it('keeps Yes and No out of the row until the kebab is opened', async () => {
      const wrapper = mountPanel(NL_EVALUATION)

      expect(wrapper.find(`[data-testid="decision-yes-${DECISION}"]`).exists()).toBe(false)
      expect(wrapper.find(`[data-testid="decision-no-${DECISION}"]`).exists()).toBe(false)

      await wrapper.get(`[data-testid="decision-menu-toggle-${DECISION}"]`).trigger('click')

      expect(wrapper.find(`[data-testid="decision-yes-${DECISION}"]`).exists()).toBe(true)
      expect(wrapper.find(`[data-testid="decision-no-${DECISION}"]`).exists()).toBe(true)
    })

    it('answers through the same setAnswer path, read back off the status pill', async () => {
      const wrapper = mountPanel(NL_EVALUATION)

      await wrapper.get(`[data-testid="decision-menu-toggle-${DECISION}"]`).trigger('click')
      await answer(wrapper, DECISION, 'yes')

      expect(wrapper.get(`[data-testid="decision-status-pill-${DECISION}"]`).text()).toContain(
        i18n.global.t('details.reviewStatus.confirmed'),
      )

      await answer(wrapper, DECISION, 'no')

      expect(wrapper.get(`[data-testid="decision-status-pill-${DECISION}"]`).text()).toContain(
        i18n.global.t('details.reviewStatus.flagged'),
      )
    })

    it('retains the decision as revisable in the menu without locking', async () => {
      const verifyDecision = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
      vi.spyOn(onboardingDataSource, 'getEvaluation').mockResolvedValue(NL_EVALUATION)
      const wrapper = mountPanel(NL_EVALUATION, true, PENDING_IDENTIFIERS)

      const identifierDecision = 'valid-registered-company'
      await wrapper.get(`[data-testid="decision-menu-toggle-${identifierDecision}"]`).trigger('click')
      await answer(wrapper, identifierDecision, 'yes')
      await flushPromises()

      expect(verifyDecision).toHaveBeenCalled()
      // The menu stays open across an answer, and the buttons remain enabled (revisable)
      expect(
        wrapper.get(`[data-testid="decision-yes-${identifierDecision}"]`).attributes('disabled'),
      ).toBeUndefined()
      expect(
        wrapper.get(`[data-testid="decision-no-${identifierDecision}"]`).attributes('disabled'),
      ).toBeUndefined()
    })

    it('leaves the status pill visible and clickable beside the kebab', async () => {
      const wrapper = mountPanel(NL_EVALUATION)

      const pill = wrapper.get(`[data-testid="decision-status-pill-${DECISION}"]`)
      expect(pill.isVisible()).toBe(true)
      await pill.trigger('click')

      expect(teleportedPopup('decision-status-popup')).not.toBeNull()
      expect(wrapper.find(`[data-testid="decision-yes-${DECISION}"]`).exists()).toBe(false)
    })
  })
})

/**
 * COMP-896: the admin's answers are stored, not held in the page. Each of these
 * pins one half of that — what the panel reads back on arrival, and what it
 * writes on a click — because a panel that only wrote would lose the judgement
 * on the next visit, and one that only read would never gain one.
 */
describe('DecisionPanel — the answers are persisted and revisable', () => {
  const DECISION = 'terms-and-conditions-accepted'

  /** The same NL payload with the stated decisions already answered. */
  function answered(statuses: Record<string, 'Verified' | 'Rejected'>): Evaluation {
    return {
      ...NL_EVALUATION,
      attributeRequirements: NL_EVALUATION.attributeRequirements!.map((decision) => ({
        ...decision,
        validationStatus: statuses[decision.id!] ?? 'Pending',
      })),
    }
  }

  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
    vi.restoreAllMocks()
  })

  it('reads each row back from the stored answer, so a returning admin finds her judgement', async () => {
    const wrapper = mountPanel(
      answered({ 'terms-and-conditions-accepted': 'Verified', 'contact-person-identity': 'Rejected' }),
    )
    await openDecisionMenus(wrapper)

    expect(wrapper.get('[data-testid="decision-yes-terms-and-conditions-accepted"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-testid="decision-no-contact-person-identity"]').attributes('aria-pressed')).toBe('true')
    // A decision the payload leaves Pending stays unanswered — no answer is inferred from its checks.
    expect(
      wrapper.get('[data-testid="decision-yes-valid-registered-company"]').attributes('aria-pressed'),
    ).toBe('false')
  })

  it('reads the stored answer out on the status pill too, not just the buttons', () => {
    const wrapper = mountPanel(answered({ 'terms-and-conditions-accepted': 'Rejected' }))

    expect(wrapper.get('[data-testid="decision-status-pill-terms-and-conditions-accepted"]').text()).toBe('Flagged')
  })

  /**
   * COMP-914: on Accept, an unanswered declared decision is auto-filled to Yes, attributed to the
   * accepting admin. This panel has no fill logic of its own — the fill is a backend write to the
   * same `validationStatus` this pill already reads — so the row rendering it as `Confirmed`
   * ("Yes") rather than `To review` on the very next evaluation read IS the panel's whole
   * contribution to that rule. Proven for a mixed set (a filled Yes, an untouched No, and one still
   * `Pending`) so the pill states are read off the payload, not off some derived "answered vs not".
   */
  it('renders a filled Yes, an untouched No and an unanswered Pending each on their own pill (COMP-914)', () => {
    const wrapper = mountPanel(
      answered({ 'terms-and-conditions-accepted': 'Verified', 'contact-person-identity': 'Rejected' }),
    )

    expect(wrapper.get('[data-testid="decision-status-pill-terms-and-conditions-accepted"]').text()).toBe('Confirmed')
    expect(wrapper.get('[data-testid="decision-status-pill-contact-person-identity"]').text()).toBe('Flagged')
    expect(wrapper.get('[data-testid="decision-status-pill-valid-registered-company"]').text()).toBe('To review')
  })

  it('stores a Yes, and a No, against the decision answered', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectDecision')
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await answer(wrapper, DECISION, 'yes')
    await flushPromises()
    expect(verifySpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, DECISION, OVERRIDE_REASON)

    await answer(wrapper, 'contact-person-identity', 'no')
    await flushPromises()
    expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, 'contact-person-identity', OVERRIDE_REASON)
  })

  it('stores the change of mind: answering the other way overwrites the answer standing', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectDecision')
    const wrapper = mountPanel(answered({ [DECISION]: 'Verified' }))
    await openDecisionMenus(wrapper)

    await answer(wrapper, DECISION, 'no')
    await flushPromises()

    expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, DECISION, OVERRIDE_REASON)
    expect(verifySpy).not.toHaveBeenCalled()
    expect(wrapper.get(`[data-testid="decision-no-${DECISION}"]`).attributes('aria-pressed')).toBe('true')
    expect(wrapper.get(`[data-testid="decision-yes-${DECISION}"]`).attributes('aria-pressed')).toBe('false')
  })

  it('writes nothing when the standing answer is clicked again, and leaves it standing', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const wrapper = mountPanel(answered({ [DECISION]: 'Verified' }))
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-yes-${DECISION}"]`).trigger('click')
    await flushPromises()

    expect(verifySpy).not.toHaveBeenCalled()
    expect(wrapper.get(`[data-testid="decision-yes-${DECISION}"]`).attributes('aria-pressed')).toBe('true')
  })

  it('rolls the answer back and reports the failure when the write is refused', async () => {
    vi.spyOn(onboardingDataSource, 'verifyDecision').mockRejectedValue(new Error('conflict'))
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await answer(wrapper, DECISION, 'yes')
    await flushPromises()

    expect(wrapper.emitted('error')).toBeTruthy()
    expect(wrapper.get(`[data-testid="decision-yes-${DECISION}"]`).attributes('aria-pressed')).toBe('false')
  })

  it('takes no answer at all once the request is past review, rather than writing one the service refuses', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const wrapper = mountPanel(answered({ [DECISION]: 'Verified' }), false)
    await openDecisionMenus(wrapper)

    const noButton = wrapper.get(`[data-testid="decision-no-${DECISION}"]`)
    expect(noButton.attributes('disabled')).toBeDefined()

    await noButton.trigger('click')
    await flushPromises()

    // The stored answer still reads back, it just cannot be changed.
    expect(verifySpy).not.toHaveBeenCalled()
    expect(wrapper.get(`[data-testid="decision-yes-${DECISION}"]`).attributes('aria-pressed')).toBe('true')
  })

  it('re-seeds every row from a freshly read evaluation, keeping no answer the read did not carry', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await wrapper.setProps({ evaluation: answered({ [DECISION]: 'Verified' }) })
    await flushPromises()

    expect(wrapper.get(`[data-testid="decision-yes-${DECISION}"]`).attributes('aria-pressed')).toBe('true')
  })
})

/**
 * An answer against a decision's advice is an override the service refuses without a reason, so
 * the row asks for one inline before it posts; an answer agreeing with the advice posts at once.
 */
describe('DecisionPanel — an answer against the advice asks for a reason', () => {
  const ATTENTION_DECISION = 'terms-and-conditions-accepted'
  const GREEN_DECISION = 'valid-registered-company'
  const REASON = 'Checked the deed of incorporation by hand'

  /** NL with the company decision advised GREEN, so a No on it is the override. */
  const WITH_A_GREEN_DECISION: Evaluation = {
    ...NL_EVALUATION,
    attributeRequirements: NL_EVALUATION.attributeRequirements!.map((decision) =>
      decision.id === GREEN_DECISION ? { ...decision, suggestedRollup: 'GREEN' as const } : decision,
    ),
  }

  const prompt = (wrapper: ReturnType<typeof mountPanel>, id: string) =>
    wrapper.find(`[data-testid="decision-override-${id}"]`)

  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
    vi.restoreAllMocks()
  })

  // The refusal spies below would otherwise outlive this block into the next one.
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('asks for a reason on a Yes against a not-GREEN advice, and posts nothing while it is blank', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).trigger('click')
    await flushPromises()

    expect(prompt(wrapper, ATTENTION_DECISION).exists()).toBe(true)
    const confirm = wrapper.get(`[data-testid="decision-override-confirm-${ATTENTION_DECISION}"]`)
    expect(confirm.attributes('disabled')).toBeDefined()
    await wrapper.get(`[data-testid="decision-override-reason-${ATTENTION_DECISION}"]`).setValue('   ')
    await confirm.trigger('click')
    await flushPromises()
    expect(verifySpy).not.toHaveBeenCalled()
    expect(wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).attributes('aria-pressed')).toBe('false')
  })

  it('posts the Yes with the reason once one is given', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).trigger('click')
    await wrapper.get(`[data-testid="decision-override-reason-${ATTENTION_DECISION}"]`).setValue(REASON)
    await wrapper.get(`[data-testid="decision-override-confirm-${ATTENTION_DECISION}"]`).trigger('click')
    await flushPromises()

    expect(verifySpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, ATTENTION_DECISION, REASON)
    expect(prompt(wrapper, ATTENTION_DECISION).exists()).toBe(false)
    expect(wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).attributes('aria-pressed')).toBe('true')
  })

  it('posts nothing when the request stops being decidable while the reason prompt is open', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).trigger('click')
    await wrapper.get(`[data-testid="decision-override-reason-${ATTENTION_DECISION}"]`).setValue(REASON)
    await wrapper.setProps({ decidable: false })
    const confirm = wrapper.find(`[data-testid="decision-override-confirm-${ATTENTION_DECISION}"]`)
    if (confirm.exists()) await confirm.trigger('click')
    await flushPromises()

    expect(verifySpy).not.toHaveBeenCalled()
  })

  it('asks for a reason on a No against a GREEN advice, and posts it with the reason', async () => {
    const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectDecision').mockResolvedValue()
    const wrapper = mountPanel(WITH_A_GREEN_DECISION)
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-no-${GREEN_DECISION}"]`).trigger('click')
    await flushPromises()
    expect(rejectSpy).not.toHaveBeenCalled()
    await wrapper.get(`[data-testid="decision-override-reason-${GREEN_DECISION}"]`).setValue(REASON)
    await wrapper.get(`[data-testid="decision-override-confirm-${GREEN_DECISION}"]`).trigger('click')
    await flushPromises()

    expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, GREEN_DECISION, REASON)
  })

  it('asks for a reason on an answer agreeing with the advice too, and posts nothing until it is given', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
    const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectDecision').mockResolvedValue()
    const wrapper = mountPanel(WITH_A_GREEN_DECISION)
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-no-${ATTENTION_DECISION}"]`).trigger('click')
    await flushPromises()
    expect(rejectSpy).not.toHaveBeenCalled()
    expect(wrapper.get(`[data-testid="decision-override-confirm-${ATTENTION_DECISION}"]`).attributes('disabled')).toBeDefined()
    await wrapper.get(`[data-testid="decision-override-reason-${ATTENTION_DECISION}"]`).setValue('   ')
    expect(wrapper.get(`[data-testid="decision-override-confirm-${ATTENTION_DECISION}"]`).attributes('disabled')).toBeDefined()
    await wrapper.get(`[data-testid="decision-override-reason-${ATTENTION_DECISION}"]`).setValue('Agrees with the register')
    await wrapper.get(`[data-testid="decision-override-confirm-${ATTENTION_DECISION}"]`).trigger('click')

    await answer(wrapper, GREEN_DECISION, 'yes')
    await flushPromises()

    expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, ATTENTION_DECISION, 'Agrees with the register')
    expect(verifySpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, GREEN_DECISION, OVERRIDE_REASON)
  })

  it('cancelling the prompt posts nothing and leaves the answer standing', async () => {
    const verifySpy = vi.spyOn(onboardingDataSource, 'verifyDecision').mockResolvedValue()
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).trigger('click')
    await wrapper.get(`[data-testid="decision-override-cancel-${ATTENTION_DECISION}"]`).trigger('click')
    await flushPromises()

    expect(prompt(wrapper, ATTENTION_DECISION).exists()).toBe(false)
    expect(verifySpy).not.toHaveBeenCalled()
    expect(wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).attributes('aria-pressed')).toBe('false')
  })

  it('rolls the Yes back and shows the message when the ceiling refuses it with a 409', async () => {
    const refusal = 'Acceptance decision terms-and-conditions-accepted cannot be verified over failing checks that no override clears'
    vi.spyOn(onboardingDataSource, 'verifyDecision').mockRejectedValue(new ConflictError(refusal))
    const wrapper = mountPanel(NL_EVALUATION)
    await openDecisionMenus(wrapper)

    await wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).trigger('click')
    await wrapper.get(`[data-testid="decision-override-reason-${ATTENTION_DECISION}"]`).setValue(REASON)
    await wrapper.get(`[data-testid="decision-override-confirm-${ATTENTION_DECISION}"]`).trigger('click')
    await flushPromises()

    // The backend's English refusal is never shown; an unworded failure reads as the translated generic sentence.
    expect(wrapper.emitted('error')).toEqual([[i18n.global.t('details.actionFailed')]])
    expect(wrapper.get(`[data-testid="decision-yes-${ATTENTION_DECISION}"]`).attributes('aria-pressed')).toBe('false')
  })
})

/**
 * COMP-1184 (design/admin-portal 2026-08-31): the whole decision card is now the click/hover/
 * focus target for the evidence modal, with the status pill, kebab and Yes/No buttons carved out
 * as their own targets.
 */
describe('DecisionPanel — whole-card click target', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
  })

  function firstDecisionId(wrapper: ReturnType<typeof mountPanel>): string {
    return wrapper.get('[data-testid="decision-row"]').find('[data-testid^="decision-view-evidence-"]').attributes('data-testid')!.replace('decision-view-evidence-', '')
  }

  // Not `[role="dialog"]`: the status-pill's own review-guide popup carries that role too, so
  // this asserts on `evidence-modal-close`, unique to the evidence modal itself.
  //
  // Clicked via the `decision-view-evidence-<id>` element rather than the outer `decision-row`
  // wrapper: the wrapper contributes only the border/radius/fill, with zero padding of its own,
  // so the inner element already fills the whole visible card — there is no click surface on
  // the outer node a real click could land on that isn't also on the inner one.
  it('opens the evidence modal on a click anywhere on the card body', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const card = wrapper.get(`[data-testid="decision-view-evidence-${firstDecisionId(wrapper)}"]`)

    await card.trigger('click')
    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(true)
  })

  it('opens the evidence modal on Enter and on Space, from the card itself', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const target = wrapper.get(`[data-testid="decision-view-evidence-${firstDecisionId(wrapper)}"]`)

    await target.trigger('keydown', { key: 'Enter' })
    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(true)

    await inBody().get('[data-testid="evidence-modal-close"]').trigger('click')
    await target.trigger('keydown', { key: ' ' })
    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(true)
  })

  // The footer is the drop's footer: the logging note and the Close button on ONE row, note
  // left and button right. Asserted as a shared parent rather than by reading the flex classes
  // off a class string — a Tailwind class assertion over `justify-between` is satisfied by any
  // co-present `justify-*` token and proves nothing about where the two nodes actually sit.
  it('renders the logging note and Close on one footer row, and the close button says Close', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    await wrapper.get(`[data-testid="decision-view-evidence-${firstDecisionId(wrapper)}"]`).trigger('click')

    const done = inBody().get('[data-testid="evidence-modal-done"]')
    expect(done.text()).toBe('Close')
    expect(inBody().get('[data-testid="evidence-modal-close"]').attributes('aria-label')).toBe('Close')

    const note = wrapper.get('[data-testid="evidence-modal-logged"]')
    expect(note.text()).toBe('Every decision is recorded in the audit trail.')
    expect(note.element.parentElement).toBe(done.element.parentElement)
  })

  it('is keyboard-focusable with a visible focus style', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const target = wrapper.get(`[data-testid="decision-view-evidence-${firstDecisionId(wrapper)}"]`)

    expect(target.attributes('tabindex')).toBe('0')
    expect(target.classes()).toContain('focus-visible:ring-2')
  })

  it('opens only the review-guide popover on a status-pill click, never the evidence modal', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const decisionId = firstDecisionId(wrapper)

    await wrapper.get(`[data-testid="decision-status-pill-${decisionId}"]`).trigger('click')

    // The popup renders through `Teleport to="body"`, landing outside `wrapper`'s own detached
    // element tree — see DecisionPanelPopovers.spec.ts's `teleportedPopup` note.
    expect(document.querySelector('[data-testid="decision-status-popup"]')).not.toBeNull()
    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(false)
  })

  it('opens only the Yes/No kebab menu on a kebab click, never the evidence modal', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const decisionId = firstDecisionId(wrapper)

    await wrapper.get(`[data-testid="decision-menu-toggle-${decisionId}"]`).trigger('click')

    expect(wrapper.find(`[data-testid="decision-menu-${decisionId}"]`).exists()).toBe(true)
    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(false)
  })

  it('records only the answer on a Yes/No click, never opening the evidence modal', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const decisionId = firstDecisionId(wrapper)
    await wrapper.get(`[data-testid="decision-menu-toggle-${decisionId}"]`).trigger('click')

    await answer(wrapper, decisionId, 'yes')
    await flushPromises()

    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(false)
    expect(wrapper.get(`[data-testid="decision-yes-${decisionId}"]`).attributes('aria-pressed')).toBe('true')
  })

  it('renders the card with the canvas fill, 13px radius and 14px/16px padding', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const row = wrapper.get('[data-testid="decision-row"]')
    const target = row.find('[data-testid^="decision-view-evidence-"]')

    expect(row.classes()).toContain('bg-canvas')
    expect(row.classes()).toContain('rounded-card')
    expect(target.classes()).toContain('px-4')
    expect(target.classes()).toContain('py-[14px]')
  })

  it('recolours the card border to accent on hover, covering the whole card', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    expect(wrapper.get('[data-testid="decision-row"]').classes()).toContain('hover:border-accent')
  })

  it('renders the status pill outlined — white fill, full-opacity tone border/text, not mono, not uppercase', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const decisionId = firstDecisionId(wrapper)
    const pill = wrapper.get(`[data-testid="decision-status-pill-${decisionId}"]`)

    expect(pill.classes()).toContain('bg-white')
    expect(pill.classes().some((c) => /^border-status-\w+$/.test(c))).toBe(true)
    expect(pill.classes()).not.toContain('uppercase')
    expect(pill.classes()).not.toContain('font-mono')
    expect(pill.classes()).toContain('text-hint')
    expect(pill.classes()).toContain('font-semibold')
  })

  it('does not underline the "How the review works" trigger', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    expect(wrapper.get('[data-testid="how-review-works"]').classes()).not.toContain('underline')
  })
})

/**
 * A role/aria-label pair on the card wrapper collapses the accessibility tree of everything
 * nested inside it (the status pill, the kebab, the Yes/No group) down to a single labelled
 * button, hiding them from assistive tech. These assertions pin the fix: the wrapper carries
 * neither, the nested controls stay individually reachable, and "view evidence" gets its own
 * accessible name from a real button rather than from an attribute on an ancestor.
 */
describe('DecisionPanel — decision card accessibility semantics', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
  })

  function firstCard(wrapper: ReturnType<typeof mountPanel>): DOMWrapper<Element> {
    return wrapper.get('[data-testid="decision-row"]').find('[data-testid^="decision-view-evidence-"]')
  }

  function firstDecisionId(wrapper: ReturnType<typeof mountPanel>): string {
    return firstCard(wrapper).attributes('data-testid')!.replace('decision-view-evidence-', '')
  }

  it('carries no role or aria-label on the card, keeping tabindex and the focus ring', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const card = firstCard(wrapper)

    expect(card.attributes('role')).toBeUndefined()
    expect(card.attributes('aria-label')).toBeUndefined()
    expect(card.attributes('tabindex')).toBe('0')
    expect(card.classes()).toContain('focus-visible:ring-2')
    expect(card.classes()).toContain('focus-visible:ring-accent')
  })

  it('names the view-evidence action on a real button inside the card', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const card = firstCard(wrapper)

    const label = card.find('button')
    expect(label.exists()).toBe(true)
    expect(label.text().length).toBeGreaterThan(0)
  })

  it('opens the evidence modal from the label button, without the card also firing', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const card = firstCard(wrapper)
    const label = card.find('button')

    await label.trigger('click')

    expect(inBody().find('[data-testid="evidence-modal-close"]').exists()).toBe(true)
  })

  it('keeps the Yes/No group, the status pill and the kebab reachable as their own elements', async () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const decisionId = firstDecisionId(wrapper)

    expect(wrapper.get(`[data-testid="decision-status-pill-${decisionId}"]`).element.tagName).toBe('BUTTON')
    expect(wrapper.get(`[data-testid="decision-menu-toggle-${decisionId}"]`).attributes('aria-label')).toBeTruthy()

    await wrapper.get(`[data-testid="decision-menu-toggle-${decisionId}"]`).trigger('click')
    expect(wrapper.get(`[data-testid="decision-menu-${decisionId}"]`).attributes('role')).toBe('menu')
  })

  it('renders each check as readable text, not suppressed by an ancestor label', () => {
    const wrapper = mountPanel(NL_EVALUATION)
    const checks = wrapper.findAll('[data-testid="decision-check"]')

    expect(checks.length).toBeGreaterThan(0)
    checks.forEach((check) => expect(check.text().length).toBeGreaterThan(0))
  })
})

describe('DecisionPanel — the evidence modal', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
  })

  const CHECK_A: CheckResult = wire.checkResult({
    checkId: 'terms.signed',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Terms and conditions are signed',
    evidence: [attestationRead('evidence-a', 'terms.signature')],
  })
  const CHECK_B: CheckResult = wire.checkResult({
    checkId: 'terms.signatory-authorized',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Signatory is authorised to represent the company',
    restatableByAdmin: true,
    evidence: [attestationRead('evidence-b', 'kvk.extract')],
  })
  const TWO_CHECK_EVALUATION: Evaluation = evaluation('ATTENTION', [CHECK_A, CHECK_B], [
    {
      id: 'terms-and-conditions-accepted',
      defaultLabel: 'Terms & conditions signed',
      suggestedRollup: 'ATTENTION',
      checkIds: ['terms.signed', 'terms.signatory-authorized'],
    },
  ])
  const EVIDENCE_POOL: Evidence[] = [
    wire.evidence({ id: 'evidence-a', type: 'terms.signature', validationStatus: 'Approved', source: 'ByParticipant', createdAt: '2026-01-01T00:00:00Z', details: { signedAt: '2026-01-01' } }),
    wire.evidence({ id: 'evidence-b', type: 'kvk.extract', validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-01-01T00:00:00Z', details: { extractNumber: 'KVK-1' } }),
  ]

  async function openEvidenceModal(wrapper: ReturnType<typeof mountPanel>, decisionId: string) {
    await wrapper.get(`[data-testid="decision-view-evidence-${decisionId}"]`).trigger('click')
  }

  it('opens a modal naming the criterion and its current review status', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[role="dialog"]').text()).toContain('Terms & conditions signed')
    expect(inBody().find('[role="dialog"]').text()).toContain('To review')
  })

  // TDR-CORE-0070: a check carries the attestations it read, and the modal resolves
  // each to its evidence row by `evidenceId` — the attestation's own id names
  // no row in the pool.
  it('resolves each attestation a check read to its own evidence row', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const evidenceText = inBody().findAll('[data-testid="modal-check-evidence"]').map((row) => row.text())
    expect(evidenceText.some((text) => text.includes('2026-01-01'))).toBe(true)
    expect(evidenceText.some((text) => text.includes('KVK-1'))).toBe(true)
  })

  describe('named representative on the mandate row', () => {
    const MANDATE_CHECK: CheckResult = { ...CHECK_B, evidence: [attestationRead('evidence-m', 'Mandate')] }
    const MANDATE_EVALUATION: Evaluation = evaluation('ATTENTION', [MANDATE_CHECK], [
      { id: 'terms-and-conditions-accepted', defaultLabel: 'Terms & conditions signed', suggestedRollup: 'ATTENTION', checkIds: [MANDATE_CHECK.checkId!] },
    ])
    const MANDATE_POOL: Evidence[] = [wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'evidence-m', type: 'Mandate', validationStatus: 'Pending' })]

    function mountWith(representative: { name?: string; role?: string } | undefined, pool: Evidence[]) {
      const wrapper = mount(DecisionPanel, {
        props: {
          requestId: REQUEST_ID,
          legalName: LEGAL_NAME,
          evaluation: MANDATE_EVALUATION,
          decidable: true,
          evidencePool: pool,
          representative,
        },
        global: { plugins: [pinia, i18n, PrimeVue], stubs: { transition: false } },
        attachTo: document.body,
      })
      mountedPanels.push(wrapper)
      return wrapper
    }

    it('shows the request contact person and role on the mandate evidence row', async () => {
      const wrapper = mountWith({ name: 'Jan de Vries', role: 'Director' }, MANDATE_POOL)
      await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

      const row = inBody().get('[data-testid="modal-check-named-representative"]')
      expect(row.text()).toContain('Named representative')
      expect(row.text()).toContain('Jan de Vries (Director)')
    })

    it('shows the name alone when no role is recorded, and nothing when no name is', async () => {
      const named = mountWith({ name: 'Jan de Vries' }, MANDATE_POOL)
      await openEvidenceModal(named, 'terms-and-conditions-accepted')
      expect(inBody().get('[data-testid="modal-check-named-representative"]').text()).toContain('Jan de Vries')
      expect(inBody().get('[data-testid="modal-check-named-representative"]').text()).not.toContain('(')

      // The evidence modal lives in the document body: drop the first mount's modal so the lookup below
      // cannot find it ahead of this mount's own.
      named.unmount()
      const unnamed = mountWith({ role: 'Director' }, MANDATE_POOL)
      await openEvidenceModal(unnamed, 'terms-and-conditions-accepted')
      expect(inBody().find('[data-testid="modal-check-named-representative"]').exists()).toBe(false)
    })

    it('does not show it on evidence that is not a mandate', async () => {
      const wrapper = mountWith({ name: 'Jan de Vries' }, [wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'evidence-m', type: 'RegisterExtract', validationStatus: 'Pending' })])
      await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')
      expect(inBody().find('[data-testid="modal-check-named-representative"]').exists()).toBe(false)
    })
  })

  it('closes the evidence modal on Escape', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')
    await settle()
    expect(inBody().find('[data-testid="evidence-modal"]').exists()).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    await settle()

    expect(inBody().find('[data-testid="evidence-modal"]').exists()).toBe(false)
  })

  it('renders the evidence list at the dialog width, capped at 88vh', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const modal = wrapper.get('[data-testid="evidence-modal"]')
    expect(modal.classes()).toContain('max-w-modal')
    expect(modal.classes()).toContain('max-h-(--check-evidence-modal-max-h)')
  })

  // dismissable-mask (index.mjs onMaskMouseDown/onMaskMouseUp): PrimeVue judges
  // by where the mousedown originated, not by a plain `click`.
  it('closes the evidence modal on a click on the mask itself', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')
    await settle()
    expect(inBody().find('[data-testid="evidence-modal"]').exists()).toBe(true)

    const mask = inBody().find('[data-testid="evidence-modal-mask"]').element
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await settle()

    expect(inBody().find('[data-testid="evidence-modal"]').exists()).toBe(false)
  })

  it('renders 34px-tall verdict buttons carrying check/x icons', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const approveButton = inBody().get('[data-testid="modal-verdict-approve-terms.signatory-authorized"]')
    expect(approveButton.classes()).toContain('h-[34px]')
    expect(approveButton.find('svg').exists()).toBe(true)

    await approveButton.trigger('click')
  })

  it('labels the per-check verdict buttons as evidence-specific, not generic', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().get('[data-testid="modal-verdict-approve-terms.signatory-authorized"]').text()).toBe(
      'Accept evidence',
    )
    expect(inBody().get('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').text()).toBe(
      'Reject evidence',
    )

    await inBody().get('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').trigger('click')
    expect(inBody().get('[data-testid="modal-verdict-reject-confirm-terms.signatory-authorized"]').text()).toBe(
      'Reject evidence',
    )
  })

  it('renders one row per check in the decision, each with its own evidence, in stable order', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const rows = inBody().findAll('[data-testid="modal-check-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Terms and conditions are signed')
    expect(rows[0]!.text()).toContain('2026-01-01')
    expect(rows[0]!.text()).not.toContain('KVK-1')
    expect(rows[1]!.text()).toContain('Signatory is authorised')
    expect(rows[1]!.text()).toContain('KVK-1')
    expect(rows[1]!.text()).not.toContain('2026-01-01')
  })

  it.each([
    ['Known', 'Alex Applicant', 'Alex Applicant'],
    ['FormerUser', null, 'former user (usr-12345)'],
    ['Unavailable', null, 'name currently unavailable (usr-12345)'],
  ] as const)('names the signer of the terms as %s', async (resolution, name, expected) => {
    const termsEvidence: Evidence = wire.evidence({
      source: 'ByParticipant',
      createdAt: '2026-07-01T09:00:00Z',
      id: 'terms-evidence',
      type: 'TermsAndConditionsSignature',
      validationStatus: 'Approved',
      details: { version: '1.0.0', signerUserId: 'usr-12345', signedBy: { id: 'usr-12345', name, resolution } },
    })
    const checkWithTerms: CheckResult = {
      ...CHECK_A,
      evidence: [attestationRead('terms-evidence', 'TermsAndConditionsSignature')],
    }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [checkWithTerms], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [termsEvidence])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const pairs = inBody().findAll('[data-testid="modal-check-evidence-field"]')
    const accepted = pairs.find((pair) => pair.find('dt').text() === 'Accepted by')
    expect(accepted?.find('dd').text()).toBe(expected)
    // The signer's id is carried by "Accepted by" itself, so no "Signer ID" row repeats it.
    expect(pairs.map((pair) => pair.find('dt').text())).toEqual(['Version', 'Accepted by'])
  })

  it('lists no judge row at all when the judge cannot be named', async () => {
    const termsEvidence: Evidence = wire.evidence({
      source: 'ByParticipant',
      createdAt: '2026-07-01T09:00:00Z',
      id: 'terms-evidence',
      type: 'TermsAndConditionsSignature',
      validationStatus: 'Approved',
      // An older or mocked payload: an actor with no name and no reason why.
      details: { version: '1.0.0', signedBy: { id: 'usr-12345', name: null, resolution: 'Known' } },
    })
    const checkWithTerms: CheckResult = {
      ...CHECK_A,
      evidence: [attestationRead('terms-evidence', 'TermsAndConditionsSignature')],
    }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [checkWithTerms], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [termsEvidence])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const labels = inBody().findAll('[data-testid="modal-check-evidence-field"] dt').map((dt) => dt.text())
    expect(labels).toEqual(['Version'])
  })

  it('renders translated field labels for evidence details', async () => {
    const termsEvidence: Evidence = wire.evidence({
      source: 'ByParticipant',
      createdAt: '2026-07-01T09:00:00Z',
      id: 'terms-evidence',
      type: 'TermsAndConditionsSignature',
      validationStatus: 'Approved',
      details: {
        version: '1.0.0',
        signerUserId: 'usr-12345',
        signedBy: { id: 'usr-12345', name: 'Alex Applicant', resolution: 'Known' },
        documentId: 'doc-67890',
        fileName: 'terms.pdf',
      },
    })
    const checkWithTerms: CheckResult = {
      ...CHECK_A,
      evidence: [attestationRead('terms-evidence', 'TermsAndConditionsSignature')],
    }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [checkWithTerms], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [termsEvidence])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const fieldPairs = inBody().findAll('[data-testid="modal-check-evidence-field"]')
    // signerUserId is the id signedBy already carries, so it gets no row of its own.
    expect(fieldPairs).toHaveLength(4)
    expect(fieldPairs[0]!.find('dt').text()).toBe('Version')
    expect(fieldPairs[0]!.find('dd').text()).toBe('1.0.0')
    expect(fieldPairs[1]!.find('dt').text()).toBe('Accepted by')
    expect(fieldPairs[1]!.find('dd').text()).toBe('Alex Applicant')
    expect(fieldPairs[2]!.find('dt').text()).toBe('Document ID')
    expect(fieldPairs[2]!.find('dd').text()).toBe('doc-67890')
    expect(fieldPairs[3]!.find('dt').text()).toBe('File name')
    expect(fieldPairs[3]!.find('dd').text()).toBe('terms.pdf')
  })

  it('renders Dutch labels for the register extract fields of the check evidence modal', async () => {
    i18n.global.locale.value = 'nl-NL'
    const extract: Evidence = wire.evidence({
      source: 'Automatic',
      createdAt: '2026-07-01T09:00:00Z',
      id: 'extract-evidence',
      type: 'RegisterExtract',
      validationStatus: 'Approved',
      details: {
        registrationNumber: '68750110',
        legalForm: 'Besloten Vennootschap',
        statutoryName: 'Test BV',
        establishmentNumber: '000012345678',
        registrationStartDate: '2020-01-01',
        registrationEndDate: '2030-01-01',
      },
    })
    const check: CheckResult = { ...CHECK_A, evidence: [attestationRead('extract-evidence', 'RegisterExtract')] }
    const wrapper = mountPanel(
      evaluation('ATTENTION', [check], [
        { id: 'terms-and-conditions-accepted', defaultLabel: 'Terms & conditions signed', suggestedRollup: 'ATTENTION', checkIds: ['terms.signed'] },
      ]),
      true,
      undefined,
      [extract],
    )
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const labels = inBody().findAll('[data-testid="modal-check-evidence-field"] dt').map((dt) => dt.text())
    expect(labels).toEqual(
      expect.arrayContaining(['Registratienummer', 'Rechtsvorm', 'Statutaire naam', 'Vestigingsnummer', 'Datum aanvang', 'Einddatum registratie']),
    )
    i18n.global.locale.value = 'en-GB'
  })

  it('shows the translated reason code above the fields, and field values verbatim', async () => {
    const termsEvidence: Evidence = wire.evidence({
      source: 'ByParticipant',
      createdAt: '2026-07-01T09:00:00Z',
      id: 'terms-evidence',
      type: 'TermsAndConditionsSignature',
      validationStatus: 'Rejected',
      reason: 'Not found in the register',
      reasonCode: 'NotFoundInRegister',
      details: { signedBy: 'evidence.type.KvkCheck' },
    })
    const checkWithTerms: CheckResult = {
      ...CHECK_A,
      evidence: [attestationRead('terms-evidence', 'TermsAndConditionsSignature')],
    }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [checkWithTerms], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [termsEvidence])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const reason = inBody().find('[data-testid="modal-check-evidence-reason"]')
    expect(reason.find('dt').text()).toBe('Reason')
    expect(reason.find('dd').text()).toBe('Not found in the register')
    expect(inBody().find('[data-testid="modal-check-evidence-field"] dd').text()).toBe('evidence.type.KvkCheck')
  })

  it('shows which register checked automatic evidence, and when', async () => {
    const leiEvidence: Evidence = wire.evidence({
      id: 'lei-evidence',
      type: 'LeiCheck',
      source: 'Automatic',
      validationStatus: 'Approved',
      createdAt: '2026-10-12T08:04:00Z',
    })
    const checkWithLei: CheckResult = { ...CHECK_A, evidence: [attestationRead('lei-evidence', 'LeiCheck')] }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [checkWithLei], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [leiEvidence])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const meta = inBody().find('[data-testid="modal-check-evidence-meta"]')
    expect(meta.text()).toBe(
      `LEI check · Automatic · ${formatDateTime('2026-10-12T08:04:00Z', i18n.global.locale.value)}`,
    )
  })

  it('says a check that reads no evidence is computed live by ASR from its own records', async () => {
    const computedCheck: CheckResult = { ...CHECK_A, evidence: null }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [computedCheck], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-check-computed-source"]').text()).toBe(
      "Computed by ASR from its own records · checked live",
    )
  })

  it('does not call a check computed live when it looked for evidence and found none yet', async () => {
    const pendingCheck: CheckResult = { ...CHECK_A, evidence: [] }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [pendingCheck], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-check-computed-source"]').exists()).toBe(false)
  })

  it('shows no meta line on an admin judgement, whose recorded line already names who and when', async () => {
    const judgement: Evidence = wire.evidence({
      id: 'judgement-evidence',
      type: 'AdminJudgement',
      source: 'ByAdmin',
      validationStatus: 'Approved',
      createdAt: '2026-10-12T08:04:00Z',
      details: { rationale: 'Confirmed by phone.' },
    })
    const judgedCheck: CheckResult = { ...CHECK_A, evidence: [attestationRead('judgement-evidence', 'AdminJudgement')] }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [judgedCheck], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [judgement])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-check-evidence-meta"]').exists()).toBe(false)
  })

  it('omits the reason row when the evidence details already show that text', async () => {
    const rationale = 'Confirmed by phone with the chamber.'
    const judgement: Evidence = wire.evidence({
      source: 'ByAdmin',
      createdAt: '2026-07-01T09:00:00Z',
      id: 'judgement-evidence',
      type: 'AdminJudgement',
      validationStatus: 'Approved',
      reason: rationale,
      details: { rationale },
    })
    const judgedCheck: CheckResult = {
      ...CHECK_A,
      evidence: [attestationRead('judgement-evidence', 'AdminJudgement')],
    }
    const testEvaluation: Evaluation = evaluation('ATTENTION', [judgedCheck], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed'],
      },
    ])
    const wrapper = mountPanel(testEvaluation, true, undefined, [judgement])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-check-evidence-reason"]').exists()).toBe(false)
  })

  it('distinguishes an admin-restatable row from a register-computed one', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const rows = inBody().findAll('[data-testid="modal-check-row"]')
    expect(rows[0]!.find('[data-testid="modal-check-restatable"]').exists()).toBe(false)
    expect(rows[1]!.find('[data-testid="modal-check-restatable"]').exists()).toBe(true)
  })

  it('renders a check with no evidence without an empty evidence block', async () => {
    const noEvidenceCheck: CheckResult = {
      ...CHECK_A,
      checkId: 'register.active',
      evidence: [],
      defaultMessage: 'Company is active',
    }
    const singleCheckEvaluation: Evaluation = evaluation('GREEN', [noEvidenceCheck], [
      { id: 'company-active', defaultLabel: 'Company is active', suggestedRollup: 'GREEN', checkIds: ['register.active'] },
    ])
    const wrapper = mountPanel(singleCheckEvaluation, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'company-active')

    const row = inBody().get('[data-testid="modal-check-row"]')
    expect(row.find('[data-testid="modal-check-evidence"]').exists()).toBe(false)
  })

  it('opens with an explicit empty-state message for a decision with no backing evidence', async () => {
    const noEvidenceEvaluation: Evaluation = evaluation('WAITING', [], [
      { id: 'contact-person-identity', defaultLabel: 'Identity of the contact person', checkIds: [] },
    ])
    const wrapper = mountPanel(noEvidenceEvaluation, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'contact-person-identity')

    expect(inBody().find('[data-testid="modal-no-evidence"]').exists()).toBe(true)
    expect(inBody().find('[data-testid="modal-check-row"]').exists()).toBe(false)
  })

  it('opens with an explicit empty-state message for a decision whose checks each carry no evidence', async () => {
    const twoChecksNoEvidence: CheckResult[] = [
      { ...CHECK_A, evidence: [] },
      { ...CHECK_B, evidence: [] },
    ]
    const noEvidenceEvaluation: Evaluation = evaluation('ATTENTION', twoChecksNoEvidence, [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signed', 'terms.signatory-authorized'],
      },
    ])
    const wrapper = mountPanel(noEvidenceEvaluation, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-no-evidence"]').exists()).toBe(true)
    expect(inBody().findAll('[data-testid="modal-check-row"]')).toHaveLength(2)
  })

  it('states that decisions are logged, and closes without changing any stored answer or open note input', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openDecisionMenus(wrapper)
    await answer(wrapper, 'terms-and-conditions-accepted', 'yes')
    await flushPromises()
    expect(wrapper.get('[data-testid="decision-yes-terms-and-conditions-accepted"]').attributes('aria-pressed')).toBe('true')

    // The note input belongs to the approve dialog, so it has to be open and
    // half-typed before the evidence modal is: an input nobody touched cannot
    // show that opening the modal left it alone.
    await wrapper.get('[data-testid="action-approve"]').trigger('click')
    await inBody().get('[data-testid="modal-note"]').setValue('Half-written reason.')

    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')
    // Both dialogs are open now, so the evidence modal is not simply the first
    // one matched — the notice is asserted across them.
    expect(inBody().findAll('[role="dialog"]').some((dialog) => dialog.text().includes('logged'))).toBe(true)

    await inBody().get('[data-testid="evidence-modal-close"]').trigger('click')

    expect(inBody().find('[data-testid="modal-check-row"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="decision-yes-terms-and-conditions-accepted"]').attributes('aria-pressed')).toBe('true')
    expect((inBody().get('[data-testid="modal-note"]').element as HTMLTextAreaElement).value).toBe(
      'Half-written reason.',
    )
  })
})

/**
 * The read-only evidence modal grows an approve/reject affordance per
 * restatable check row, driving the same EvidenceLifecycle-backed
 * approveEvidence/rejectEvidence path the Documents-tab kebab already uses
 * (RequestDetailsView.vue's `runEvidenceVerdict`) — never a new per-check
 * verdict mechanism.
 *
 * The restatable row is pinned to REQUEST_ID's *real* seeded evidence
 * (`SEEDED_EVIDENCE_ID`, Pending in fixtures.ts) so a spy with no
 * `mockImplementation` calls through to the real mock and succeeds. An id the
 * mock DB does not carry makes it reject instead: the modal renders an inline
 * error and a `toHaveBeenCalledWith` assertion still passes, so the test goes
 * green off the failure branch and proves nothing about the verdict landing.
 */
describe('DecisionPanel — recording an evidence verdict from the modal', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
    vi.restoreAllMocks()
  })

  const CHECK_A: CheckResult = wire.checkResult({
    checkId: 'terms.signed',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Terms and conditions are signed',
    evidence: [attestationRead('evidence-a', 'terms.signature')],
  })
  /// REQUEST_ID's own seeded evidence (fixtures.ts), Pending — so the real mock
  /// transitions it rather than rejecting on an id it does not carry.
  const SEEDED_EVIDENCE_ID = 'eeee1111-0000-0000-0000-000000000001'

  const CHECK_B: CheckResult = wire.checkResult({
    checkId: 'terms.signatory-authorized',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Signatory is authorised to represent the company',
    restatableByAdmin: true,
    evidence: [attestationRead(SEEDED_EVIDENCE_ID, 'RegisterExtract')],
  })
  const TWO_CHECK_EVALUATION: Evaluation = evaluation('ATTENTION', [CHECK_A, CHECK_B], [
    {
      id: 'terms-and-conditions-accepted',
      defaultLabel: 'Terms & conditions signed',
      suggestedRollup: 'ATTENTION',
      checkIds: ['terms.signed', 'terms.signatory-authorized'],
    },
  ])
  const PENDING_EVIDENCE_POOL: Evidence[] = [
    wire.evidence({ id: 'evidence-a', type: 'terms.signature', validationStatus: 'Approved', source: 'ByParticipant', createdAt: '2026-01-01T00:00:00Z', details: { signedAt: '2026-01-01' } }),
    wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: SEEDED_EVIDENCE_ID, type: 'RegisterExtract', validationStatus: 'Pending', details: { extractNumber: 'KVK-1' } }),
  ]
  const APPROVED_EVIDENCE_POOL: Evidence[] = [
    PENDING_EVIDENCE_POOL[0]!,
    wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: SEEDED_EVIDENCE_ID, type: 'RegisterExtract', validationStatus: 'Approved', details: { extractNumber: 'KVK-1' } }),
  ]

  async function openEvidenceModal(wrapper: ReturnType<typeof mountPanel>, decisionId: string) {
    await wrapper.get(`[data-testid="decision-view-evidence-${decisionId}"]`).trigger('click')
  }

  it('offers approve+reject only on a restatable row whose evidence is Pending, nothing on a register-computed row, and nothing once Approved', async () => {
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const rows = inBody().findAll('[data-testid="modal-check-row"]')
    // CHECK_A: register-computed (no restatableByAdmin) — no verdict affordance at all.
    expect(rows[0]!.find('[data-testid="modal-verdict-approve-terms.signed"]').exists()).toBe(false)
    expect(rows[0]!.find('[data-testid="modal-verdict-reject-terms.signed"]').exists()).toBe(false)
    // CHECK_B: restatable, evidence Pending — exactly the verdicts LEGAL_EVIDENCE_VERDICTS.Pending admits.
    expect(rows[1]!.find('[data-testid="modal-verdict-approve-terms.signatory-authorized"]').exists()).toBe(true)
    expect(rows[1]!.find('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').exists()).toBe(true)

    // The first mount's evidence modal lives in the document body; unmount it so the lookups below
    // find only the Approved mount's modal.
    wrapper.unmount()
    const approvedWrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, APPROVED_EVIDENCE_POOL)
    await openEvidenceModal(approvedWrapper, 'terms-and-conditions-accepted')
    const approvedRows = inBody().findAll('[data-testid="modal-check-row"]')
    expect(approvedRows[1]!.find('[data-testid="modal-verdict-approve-terms.signatory-authorized"]').exists()).toBe(false)
    expect(approvedRows[1]!.find('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').exists()).toBe(false)
  })

  it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)(
    'offers no verdict in the evidence modal of a %s request',
    async (status) => {
      const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
      await wrapper.setProps({ status })
      await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

      expect(inBody().findAll('[data-testid="modal-check-row"]').length).toBeGreaterThan(0)
      expect(inBody().find('[data-testid^="modal-verdict-approve-"]').exists()).toBe(false)
      expect(inBody().find('[data-testid^="modal-verdict-reject-"]').exists()).toBe(false)
    },
  )

  it('an Approve click reaches the exact same approveEvidence(requestId, evidenceId) call the Documents-tab kebab makes', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approveEvidence')
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-approve-terms.signatory-authorized"]').trigger('click')
    await giveVerdictReason(wrapper, 'approve', 'terms.signatory-authorized')
    await flushPromises()

    expect(approveSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, SEEDED_EVIDENCE_ID, VERDICT_REASON)
    // The call has to have *succeeded*: a rejected one leaves the row Pending behind an
    // inline error, and the assertion above would pass just the same.
    expect(inBody().get('[data-testid="modal-check-status-terms.signatory-authorized"]').text()).toBe('Approved')
    expect(inBody().find('[data-testid="modal-verdict-error-terms.signatory-authorized"]').exists()).toBe(false)
  })

  it('a Reject click, after a reason is entered, reaches the exact same rejectEvidence(requestId, evidenceId) call the Documents-tab kebab makes', async () => {
    const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectEvidence')
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').trigger('click')
    await inBody()
      .get('[data-testid="modal-verdict-reject-reason-terms.signatory-authorized"]')
      .setValue('Extract does not match the applicant.')
    await inBody().get('[data-testid="modal-verdict-reject-confirm-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(
      REQUEST_ID,
      SEEDED_EVIDENCE_ID,
      'Extract does not match the applicant.',
    )
    expect(inBody().get('[data-testid="modal-check-status-terms.signatory-authorized"]').text()).toBe('Rejected')
    expect(inBody().find('[data-testid="modal-verdict-error-terms.signatory-authorized"]').exists()).toBe(false)
  })

  describe('the T&C signature verdict', () => {
    const TERMS_SIGNATURE = 'eeee1111-0000-0000-0000-000000000002'
    const SIGNATURE_ACCEPTED: CheckResult = wire.checkResult({
      checkId: 'terms.signature-accepted',
      outcome: 'AWAITING_JUDGEMENT',
      submitObs: 'ADVISORY',
      acceptObs: 'BLOCKS',
      defaultMessage: 'Terms and conditions signature is accepted',
      restatableByAdmin: true,
      evidence: [attestationRead(TERMS_SIGNATURE, 'TermsAndConditionsSignature')],
    })
    const SIGNATURE_EVALUATION: Evaluation = evaluation('ATTENTION', [SIGNATURE_ACCEPTED], [
      {
        id: 'terms-accepted',
        defaultLabel: 'Terms accepted',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signature-accepted'],
      },
    ])
    const PENDING_SIGNATURE_POOL: Evidence[] = [
      wire.evidence({ createdAt: '2026-07-01T09:00:00Z', id: TERMS_SIGNATURE, type: 'TermsAndConditionsSignature', validationStatus: 'Pending', source: 'ByParticipant' }),
    ]

    it('an Approve click sends the signature to approveEvidence(requestId, evidenceId)', async () => {
      const approveSpy = vi.spyOn(onboardingDataSource, 'approveEvidence').mockResolvedValue()
      const wrapper = mountPanel(SIGNATURE_EVALUATION, true, undefined, PENDING_SIGNATURE_POOL)
      await openEvidenceModal(wrapper, 'terms-accepted')

      await inBody().get('[data-testid="modal-verdict-approve-terms.signature-accepted"]').trigger('click')
      await giveVerdictReason(wrapper, 'approve', 'terms.signature-accepted')
      await flushPromises()

      expect(approveSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, TERMS_SIGNATURE, VERDICT_REASON)
      expect(inBody().get('[data-testid="modal-check-status-terms.signature-accepted"]').text()).toBe('Approved')
      expect(inBody().find('[data-testid="modal-verdict-error-terms.signature-accepted"]').exists()).toBe(false)
    })

    it('a Reject click sends the signature to rejectEvidence(requestId, evidenceId)', async () => {
      const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectEvidence').mockResolvedValue()
      const wrapper = mountPanel(SIGNATURE_EVALUATION, true, undefined, PENDING_SIGNATURE_POOL)
      await openEvidenceModal(wrapper, 'terms-accepted')

      await inBody().get('[data-testid="modal-verdict-reject-terms.signature-accepted"]').trigger('click')
      await inBody()
        .get('[data-testid="modal-verdict-reject-reason-terms.signature-accepted"]')
        .setValue('Signed by someone without authority.')
      await inBody().get('[data-testid="modal-verdict-reject-confirm-terms.signature-accepted"]').trigger('click')
      await flushPromises()

      expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(
        REQUEST_ID,
        TERMS_SIGNATURE,
        'Signed by someone without authority.',
      )
      expect(inBody().get('[data-testid="modal-check-status-terms.signature-accepted"]').text()).toBe('Rejected')
      expect(inBody().find('[data-testid="modal-verdict-error-terms.signature-accepted"]').exists()).toBe(false)
    })
  })

  it('a Reject sends the typed reason with the rejectEvidence call and writes no separate request note', async () => {
    const check: CheckResult = { ...CHECK_B }
    const evaluationSeeded = evaluation('ATTENTION', [check], [
      { id: 'terms-and-conditions-accepted', defaultLabel: 'Terms & conditions signed', suggestedRollup: 'ATTENTION', checkIds: [check.checkId!] },
    ])
    const pool: Evidence[] = [wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: SEEDED_EVIDENCE_ID, type: 'RegisterExtract', validationStatus: 'Pending' })]
    const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectEvidence')
    const addNoteSpy = vi.spyOn(onboardingDataSource, 'addNote')
    const wrapper = mountPanel(evaluationSeeded, true, undefined, pool)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get(`[data-testid="modal-verdict-reject-${check.checkId}"]`).trigger('click')
    await inBody()
      .get(`[data-testid="modal-verdict-reject-reason-${check.checkId}"]`)
      .setValue('Extract does not match the applicant.')
    await inBody().get(`[data-testid="modal-verdict-reject-confirm-${check.checkId}"]`).trigger('click')
    await flushPromises()

    expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(
      REQUEST_ID,
      SEEDED_EVIDENCE_ID,
      'Extract does not match the applicant.',
    )
    expect(addNoteSpy).not.toHaveBeenCalled()
  })

  it('a reject click does nothing at all while the reason is empty', async () => {
    const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectEvidence')
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').trigger('click')
    await inBody().get('[data-testid="modal-verdict-reject-confirm-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(rejectSpy).not.toHaveBeenCalled()
  })

  it('records the verdict in place: the row status chip updates, and the modal stays mounted with no close/remount', async () => {
    const check: CheckResult = { ...CHECK_B }
    const evaluationSeeded = evaluation('ATTENTION', [check], [
      { id: 'terms-and-conditions-accepted', defaultLabel: 'Terms & conditions signed', suggestedRollup: 'ATTENTION', checkIds: [check.checkId!] },
    ])
    const pool: Evidence[] = [
      wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: SEEDED_EVIDENCE_ID, type: 'RegisterExtract', validationStatus: 'Pending' }),
    ]
    const wrapper = mountPanel(evaluationSeeded, true, undefined, pool)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().get(`[data-testid="modal-check-status-${check.checkId}"]`).text()).toBe('Pending')

    await inBody().get(`[data-testid="modal-verdict-approve-${check.checkId}"]`).trigger('click')
    await giveVerdictReason(wrapper, 'approve', `${check.checkId}`)
    await flushPromises()

    expect(inBody().get(`[data-testid="modal-check-status-${check.checkId}"]`).text()).toBe('Approved')
    // No close, no remount: the row is still the same modal, still open.
    expect(inBody().find('[data-testid="modal-check-row"]').exists()).toBe(true)
    expect(inBody().find('[role="dialog"]').exists()).toBe(true)
  })

  it('a failed reject shows an inline error and preserves the typed reason', async () => {
    vi.spyOn(onboardingDataSource, 'rejectEvidence').mockRejectedValueOnce(
      new ConflictError(`Evidence ${SEEDED_EVIDENCE_ID} is Rejected, not Pending; reject only moves a Pending evidence.`),
    )
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').trigger('click')
    await inBody()
      .get('[data-testid="modal-verdict-reject-reason-terms.signatory-authorized"]')
      .setValue('Extract does not match the applicant.')
    await inBody().get('[data-testid="modal-verdict-reject-confirm-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(inBody().get('[data-testid="modal-verdict-error-terms.signatory-authorized"]').text()).toContain(
      i18n.global.t('details.actionFailed'),
    )
    expect(
      (inBody().get('[data-testid="modal-verdict-reject-reason-terms.signatory-authorized"]').element as HTMLTextAreaElement)
        .value,
    ).toBe('Extract does not match the applicant.')
  })

  it('reads the positive verdict status as "Approved", never "Accepted"', async () => {
    const check: CheckResult = { ...CHECK_B }
    const evaluationSeeded = evaluation('ATTENTION', [check], [
      { id: 'terms-and-conditions-accepted', defaultLabel: 'Terms & conditions signed', suggestedRollup: 'ATTENTION', checkIds: [check.checkId!] },
    ])
    const pool: Evidence[] = [wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: SEEDED_EVIDENCE_ID, type: 'RegisterExtract', validationStatus: 'Pending' })]
    const wrapper = mountPanel(evaluationSeeded, true, undefined, pool)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get(`[data-testid="modal-verdict-approve-${check.checkId}"]`).trigger('click')
    await giveVerdictReason(wrapper, 'approve', `${check.checkId}`)
    await flushPromises()

    expect(inBody().get(`[data-testid="modal-check-status-${check.checkId}"]`).text()).toBe('Approved')
    expect(wrapper.text()).not.toContain('Accepted')
    expect(inBody().text()).not.toContain('Accepted')
  })

  it('records no data-seam call beyond the evidence verdict itself — no per-check outcome write exists to make', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approveEvidence')
    const verifyDecisionSpy = vi.spyOn(onboardingDataSource, 'verifyDecision')
    const rejectDecisionSpy = vi.spyOn(onboardingDataSource, 'rejectDecision')
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-approve-terms.signatory-authorized"]').trigger('click')
    await giveVerdictReason(wrapper, 'approve', 'terms.signatory-authorized')
    await flushPromises()

    expect(approveSpy).toHaveBeenCalledTimes(1)
    expect(inBody().get('[data-testid="modal-check-status-terms.signatory-authorized"]').text()).toBe('Approved')
    expect(verifyDecisionSpy).not.toHaveBeenCalled()
    expect(rejectDecisionSpy).not.toHaveBeenCalled()
  })

  it('a rejection never touches the note store, so a failing note store cannot leave a notice behind it', async () => {
    const addNoteSpy = vi.spyOn(onboardingDataSource, 'addNote').mockRejectedValue(new Error('note store unavailable'))
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').trigger('click')
    await giveVerdictReason(wrapper, 'reject', 'terms.signatory-authorized', 'Extract does not match the applicant.')
    await flushPromises()

    expect(addNoteSpy).not.toHaveBeenCalled()
    expect(inBody().get('[data-testid="modal-check-status-terms.signatory-authorized"]').text()).toBe('Rejected')
    expect(inBody().find('[data-testid="modal-verdict-error-terms.signatory-authorized"]').exists()).toBe(false)
  })

  it('an approve click does nothing at all while the reason is empty or blank', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approveEvidence')
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-approve-terms.signatory-authorized"]').trigger('click')
    const confirm = inBody().get('[data-testid="modal-verdict-approve-confirm-terms.signatory-authorized"]')
    expect(confirm.attributes('disabled')).toBeDefined()
    await inBody().get('[data-testid="modal-verdict-approve-reason-terms.signatory-authorized"]').setValue('   ')
    expect(confirm.attributes('disabled')).toBeDefined()
    await confirm.trigger('click')
    await flushPromises()

    expect(approveSpy).not.toHaveBeenCalled()
  })

  it('offers no verdict on a restatable check that resolved more than one evidence item', async () => {
    // Index 0 of several is an order-dependent choice the admin never made, and the
    // untouched siblings would carry no indication they were left behind.
    const twoEvidenceCheck: CheckResult = {
      ...CHECK_B,
      evidence: [
        attestationRead(SEEDED_EVIDENCE_ID, 'RegisterExtract'),
        attestationRead('eeee1111-0000-0000-0000-000000000002', 'Mandate'),
      ],
    }
    const evaluationTwo = evaluation('ATTENTION', [twoEvidenceCheck], [
      { id: 'terms-and-conditions-accepted', defaultLabel: 'Terms & conditions signed', suggestedRollup: 'ATTENTION', checkIds: [twoEvidenceCheck.checkId!] },
    ])
    const pool: Evidence[] = [
      wire.evidence({ source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: SEEDED_EVIDENCE_ID, type: 'RegisterExtract', validationStatus: 'Pending' }),
      wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'eeee1111-0000-0000-0000-000000000002', type: 'Mandate', validationStatus: 'Pending' }),
    ]
    const wrapper = mountPanel(evaluationTwo, true, undefined, pool)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    // Both evidence items still render — this hides nothing, it only withholds the verdict.
    expect(inBody().findAll('[data-testid="modal-check-evidence"]').length).toBeGreaterThan(0)
    expect(inBody().find('[data-testid="modal-verdict-approve-terms.signatory-authorized"]').exists()).toBe(false)
    expect(inBody().find('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').exists()).toBe(false)
  })

  it('cancelling a failed reject clears its inline error, rather than leaving it under an untouched row', async () => {
    vi.spyOn(onboardingDataSource, 'rejectEvidence').mockRejectedValueOnce(
      new ConflictError('Evidence is Rejected, not Pending; reject only moves a Pending evidence.'),
    )
    const wrapper = mountPanel(TWO_CHECK_EVALUATION, true, undefined, PENDING_EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-verdict-reject-terms.signatory-authorized"]').trigger('click')
    await inBody()
      .get('[data-testid="modal-verdict-reject-reason-terms.signatory-authorized"]')
      .setValue('Extract does not match the applicant.')
    await inBody().get('[data-testid="modal-verdict-reject-confirm-terms.signatory-authorized"]').trigger('click')
    await flushPromises()
    expect(inBody().find('[data-testid="modal-verdict-error-terms.signatory-authorized"]').exists()).toBe(true)

    await inBody().get('[data-testid="modal-verdict-reject-cancel-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(inBody().find('[data-testid="modal-verdict-error-terms.signatory-authorized"]').exists()).toBe(false)
  })
})

describe('DecisionPanel — the evidence modal offers exactly the verdicts the Documents tab does', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
  })

  const EVIDENCE_ID = 'eeee1111-0000-0000-0000-000000000001'
  const STATUSES: EvidenceValidationStatus[] = ['Pending', 'Approved', 'Rejected', 'Expired']
  const TYPES = ['TermsAndConditionsSignature', 'RegisterExtract']
  const SUPERSEDED_AT = [undefined, '2026-01-01T00:00:00Z']
  const CASES = STATUSES.flatMap((validationStatus) =>
    TYPES.flatMap((type) => SUPERSEDED_AT.map((supersededAt) => ({ validationStatus, type, supersededAt }))),
  )

  // The modal leaves `expire` to the Documents tab, so it offers the helper's verdicts minus that one.
  it.each(CASES)('$type, $validationStatus, superseded at $supersededAt', async ({ validationStatus, type, supersededAt }) => {
    const evidence: Evidence = wire.evidence({
      id: EVIDENCE_ID,
      type,
      validationStatus,
      source: type === 'RegisterExtract' ? 'Automatic' : 'ByParticipant',
      createdAt: '2026-01-01T00:00:00Z',
      supersededAt: supersededAt ?? null,
    })
    const check: CheckResult = wire.checkResult({
      checkId: 'terms.signatory-authorized',
      outcome: 'AWAITING_JUDGEMENT',
      submitObs: 'ADVISORY',
      acceptObs: 'ADVISORY',
      defaultMessage: 'Signatory is authorised to represent the company',
      restatableByAdmin: true,
      evidence: [attestationRead(EVIDENCE_ID, type)],
    })
    const wrapper = mountPanel(
      evaluation('ATTENTION', [check], [
        { id: 'terms-accepted', defaultLabel: 'Terms accepted', suggestedRollup: 'ATTENTION', checkIds: [check.checkId!] },
      ]),
      true,
      undefined,
      [evidence],
    )
    await wrapper.get('[data-testid="decision-view-evidence-terms-accepted"]').trigger('click')

    const offered = (['approve', 'reject'] as const).filter((verdict) =>
      inBody().find(`[data-testid="modal-verdict-${verdict}-terms.signatory-authorized"]`).exists(),
    )
    expect(offered).toEqual(legalEvidenceVerdicts(evidence).filter((verdict) => verdict !== 'expire'))
  })
})

describe('DecisionPanel — the evidence modal\'s judgement action', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    // The refusal case below spies with a persistent mockRejectedValue, so without this a
    // later test inherits a recordJudgement that always rejects and fails for a reason that
    // has nothing to do with what it asserts.
    vi.restoreAllMocks()
  })

  const ADMIN_DECIDED_CHECK: CheckResult = wire.checkResult({
    checkId: 'terms.signatory-authorized',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Signatory is authorised to represent the company',
    evidence: [attestationRead('kvk-extract', 'kvk.extract')],
  })
  const REGISTER_COMPUTED_CHECK: CheckResult = wire.checkResult({
    checkId: 'register.active',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Company is active in the business register',
  })
  const JUDGEMENT_EVALUATION: Evaluation = evaluation('ATTENTION', [ADMIN_DECIDED_CHECK, REGISTER_COMPUTED_CHECK], [
    {
      id: 'terms-and-conditions-accepted',
      defaultLabel: 'Terms & conditions signed',
      suggestedRollup: 'ATTENTION',
      checkIds: ['terms.signatory-authorized', 'register.active'],
    },
  ])
  const EVIDENCE_POOL: Evidence[] = [
    wire.evidence({ id: 'kvk-extract', type: 'kvk.extract', validationStatus: 'Pending', source: 'Automatic', createdAt: '2026-01-01T00:00:00Z', details: { extractNumber: 'KVK-9' } }),
  ]
  const JUDGE_SUB = '3f1b7c22-0000-4000-8000-00000000abcd'

  async function openEvidenceModal(wrapper: ReturnType<typeof mountPanel>, decisionId: string) {
    await wrapper.get(`[data-testid="decision-view-evidence-${decisionId}"]`).trigger('click')
  }

  it('offers approve/reject only on the admin-decided row, never on the register-computed one', async () => {
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').exists()).toBe(true)
    expect(inBody().find('[data-testid="modal-judgement-reject-terms.signatory-authorized"]').exists()).toBe(true)
    expect(inBody().find('[data-testid="modal-judgement-register.active"]').exists()).toBe(false)
  })

  it('renders the artefact and the judgement action in the same row', async () => {
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const row = inBody()
      .findAll('[data-testid="modal-check-row"]')
      .find((candidate) => candidate.find('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').exists())!
    expect(row.text()).toContain('KVK-9')
  })

  it('disables submit while the rationale is empty, and positive copy reads "Approved"', async () => {
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    const approveButton = inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]')
    expect(approveButton.attributes('disabled')).toBeDefined()
    expect(approveButton.text()).toBe('Approved')

    await inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').setValue('Checked by phone.')
    expect(inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').attributes('disabled')).toBeUndefined()
  })

  it('changing a recorded judgement asks for a reason and sends it with the expire call', async () => {
    const expireSpy = vi.spyOn(onboardingDataSource, 'expireJudgement').mockResolvedValue(undefined)
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')
    await inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').setValue('Checked by phone.')
    await inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    await inBody().get('[data-testid="modal-judgement-change-terms.signatory-authorized"]').trigger('click')
    const confirm = inBody().get('[data-testid="modal-judgement-change-confirm-terms.signatory-authorized"]')
    expect(confirm.attributes('disabled')).toBeDefined()
    await inBody().get('[data-testid="modal-judgement-change-reason-terms.signatory-authorized"]').setValue('  ')
    expect(confirm.attributes('disabled')).toBeDefined()
    expect(expireSpy).not.toHaveBeenCalled()

    await inBody().get('[data-testid="modal-judgement-change-reason-terms.signatory-authorized"]').setValue('Phone call was wrong.')
    await confirm.trigger('click')
    await flushPromises()

    expect(expireSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, 'terms.signatory-authorized', 'Phone call was wrong.')
  })

  it('records a judgement reaching the COMP-1150 endpoint with the rationale, updating the row in place with the modal still open', async () => {
    const recordSpy = vi.spyOn(onboardingDataSource, 'recordJudgement')
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').setValue('Checked by phone.')
    await inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(recordSpy).toHaveBeenCalledWith(
      REQUEST_ID,
      'terms.signatory-authorized',
      'Approved',
      'Checked by phone.',
      'kvk-extract',
    )
    // The modal is still open, and the row's own outcome now reads satisfied rather
    // than awaiting judgement — no reload, no whole-evaluation refetch.
    expect(inBody().find('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').exists()).toBe(false)
    expect(inBody().find('[data-testid="modal-judgement-recorded-terms.signatory-authorized"]').exists()).toBe(true)
    expect(inBody().get('[data-testid="modal-judgement-recorded-terms.signatory-authorized"]').text()).toContain('Approved')
  })

  it.each([
    ['a named session', { name: 'Jane Admin' }, /^Approved by Jane Admin on /],
    ['a session with an empty name', { name: '' }, new RegExp(`^Approved by name currently unavailable \\(${JUDGE_SUB}\\) on `)],
    ['no session user', null, new RegExp(`^Approved by name currently unavailable \\(${JUDGE_SUB}\\) on `)],
  ] as const)('names the judge right after judging from %s, never as an empty name', async (_case, user, expected) => {
    // The response carries the judge's sub only; the name comes from the session. With no
    // session name the line names the judge the way every other admin surface names an
    // unresolved actor, never "by  on".
    useAuthStore().user = user
    vi.spyOn(onboardingDataSource, 'recordJudgement').mockResolvedValue({
      checkId: 'terms.signatory-authorized',
      evidenceId: 'judgement-session',
      verdict: 'Approved',
      rationale: 'Checked by phone.',
      judgedBy: JUDGE_SUB,
      judgedAt: '2026-09-01T10:00:00Z',
      examinedEvidenceId: null,
    })
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').setValue('Checked by phone.')
    await inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    const recorded = inBody().get('[data-testid="modal-judgement-recorded-terms.signatory-authorized"]').text()
    expect(recorded).toMatch(expected)
    expect(recorded).not.toContain('by  on')
  })

  it('shows an inline error and preserves the typed rationale when the write is refused', async () => {
    vi.spyOn(onboardingDataSource, 'recordJudgement').mockRejectedValue(new ConflictError('A live judgement already exists'))
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').setValue('Checked by phone.')
    await inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(inBody().find('[data-testid="modal-judgement-error-terms.signatory-authorized"]').exists()).toBe(true)
    expect(
      (inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').element as HTMLTextAreaElement)
        .value,
    ).toBe('Checked by phone.')
    // Still offered — the write never landed, so the row must not read as judged.
    expect(inBody().find('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').exists()).toBe(true)
  })

  it('tells the surrounding screen that a judgement landed, so the panel is not left reading a stale outcome', async () => {
    // The in-place update is modal-local by design. Without this signal the screen around
    // the modal never re-reads, so reopening it shows AWAITING_JUDGEMENT again and offers a
    // verdict that now meets a 409.
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').setValue('Checked by phone.')
    await inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('verdict')).toBeTruthy()
  })

  it('stays silent when the judgement write is refused — nothing changed, so nothing to re-read', async () => {
    vi.spyOn(onboardingDataSource, 'recordJudgement').mockRejectedValue(new ConflictError('A live judgement already exists'))
    const wrapper = mountPanel(JUDGEMENT_EVALUATION, true, undefined, EVIDENCE_POOL)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    await inBody().get('[data-testid="modal-judgement-rationale-terms.signatory-authorized"]').setValue('Checked by phone.')
    await inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('verdict')).toBeFalsy()
  })

  it('shows a judgement recorded before this session with its author, timestamp and rationale', async () => {
    // AC5. The judgement reaches the modal as an AdminJudgement evidence row, which the check
    // declares (COMP-1149) and AdminJudgementEvidenceDetailsProvider fills with judgedBy /
    // judgedAt / rationale. Nothing has to be fetched, and no session state is involved —
    // this is a different admin's judgement, on a screen freshly loaded.
    const judgedCheck: CheckResult = {
      ...ADMIN_DECIDED_CHECK,
      outcome: 'SATISFIED',
      evidence: [attestationRead('judgement-1', 'AdminJudgement')],
    }
    const judgedEvaluation: Evaluation = evaluation('ATTENTION', [judgedCheck], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signatory-authorized'],
      },
    ])
    const pool: Evidence[] = [
      wire.evidence({
        source: 'ByAdmin',
        createdAt: '2026-07-01T09:00:00Z',
        id: 'judgement-1',
        type: 'AdminJudgement',
        validationStatus: 'Approved',
        details: {
          judgedBy: { id: '3f1b7c22-0000-4000-8000-00000000abcd', name: 'Jane Admin', resolution: 'Known' },
          judgedAt: '2026-09-01T10:00:00Z',
          rationale: 'Confirmed the mandate by phone.',
        },
      }),
    ]
    const wrapper = mountPanel(judgedEvaluation, true, undefined, pool)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-judgement-already-decided"]').exists()).toBe(false)
    const recorded = inBody().get('[data-testid="modal-judgement-recorded-terms.signatory-authorized"]').text()
    expect(recorded).toContain('Approved')
    expect(recorded).toContain('Jane Admin')
    expect(recorded).toContain('Confirmed the mandate by phone.')
  })

  it.each([
    ['Known', 'Jane Admin', 'Approved by Jane Admin'],
    ['FormerUser', null, 'Approved by former user (3f1b7c22-0000-4000-8000-00000000abcd)'],
    ['Unavailable', null, 'Approved by name currently unavailable (3f1b7c22-0000-4000-8000-00000000abcd)'],
  ] as const)('names the judge of an earlier judgement as %s and never lists the resolution as a field', async (resolution, name, expected) => {
    const judgedCheck: CheckResult = {
      ...ADMIN_DECIDED_CHECK,
      outcome: 'SATISFIED',
      evidence: [attestationRead('judgement-1', 'AdminJudgement')],
    }
    const judgedEvaluation: Evaluation = evaluation('ATTENTION', [judgedCheck], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signatory-authorized'],
      },
    ])
    const pool: Evidence[] = [
      wire.evidence({
        source: 'ByAdmin',
        createdAt: '2026-07-01T09:00:00Z',
        id: 'judgement-1',
        type: 'AdminJudgement',
        validationStatus: 'Approved',
        details: {
          judgedBy: { id: '3f1b7c22-0000-4000-8000-00000000abcd', name, resolution },
          judgedAt: '2026-09-01T10:00:00Z',
          rationale: 'Confirmed the mandate by phone.',
        },
      }),
    ]
    const wrapper = mountPanel(judgedEvaluation, true, undefined, pool)
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().get('[data-testid="modal-judgement-recorded-terms.signatory-authorized"]').text()).toContain(expected)
    const labels = inBody().findAll('[data-testid="modal-check-evidence-field"] dt').map((dt) => dt.text())
    expect(labels.join('|')).not.toMatch(/name status|Judge ID/)
  })

  it('falls back to the plain already-decided line when the judgement row carries no details', async () => {
    // A judged check whose AdminJudgement row the pool does not carry: still not an empty
    // "to do" state, but nothing may be invented about who judged it or why.
    const judgedCheck: CheckResult = { ...ADMIN_DECIDED_CHECK, outcome: 'SATISFIED' }
    const judgedEvaluation: Evaluation = evaluation('ATTENTION', [judgedCheck], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signatory-authorized'],
      },
    ])
    const wrapper = mountPanel(judgedEvaluation, true, undefined, [])
    await openEvidenceModal(wrapper, 'terms-and-conditions-accepted')

    expect(inBody().find('[data-testid="modal-judgement-already-decided"]').exists()).toBe(true)
  })
})

describe('DecisionPanel — the evidence modal settles the signatory mandate path', () => {
  // The document path to signing authority is its own check, decided by the administrator.
  // Accepting the uploaded mandate as evidence writes no judgement, so this row's judgement
  // form is the only way to settle the path without waiving the parent check at Approve.
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    vi.restoreAllMocks()
  })

  const MANDATE_CHECK: CheckResult = wire.checkResult({
    checkId: 'terms.signatory-authorized.mandate',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'Signatory is authorised to represent the company through a mandate',
    evidence: [attestationRead('mandate-1', 'Mandate')],
  })
  const MANDATE_EVALUATION: Evaluation = evaluation('ATTENTION', [MANDATE_CHECK], [
    {
      id: 'terms-and-conditions-accepted',
      defaultLabel: 'Terms & conditions signed',
      suggestedRollup: 'ATTENTION',
      checkIds: ['terms.signatory-authorized.mandate'],
    },
  ])
  const MANDATE_POOL: Evidence[] = [
    wire.evidence({ source: 'ByParticipant', createdAt: '2026-07-01T09:00:00Z', id: 'mandate-1', type: 'Mandate', validationStatus: 'Pending', details: { fileName: 'mandate.pdf' } }),
  ]

  it('offers the judgement form on the mandate row, approve disabled until a rationale is entered', async () => {
    const wrapper = mountPanel(MANDATE_EVALUATION, true, undefined, MANDATE_POOL)
    await wrapper.get('[data-testid="decision-view-evidence-terms-and-conditions-accepted"]').trigger('click')

    expect(inBody().find('[data-testid="modal-judgement-reject-terms.signatory-authorized.mandate"]').exists()).toBe(true)
    const approveButton = inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized.mandate"]')
    expect(approveButton.attributes('disabled')).toBeDefined()

    await inBody()
      .get('[data-testid="modal-judgement-rationale-terms.signatory-authorized.mandate"]')
      .setValue('Mandate signed by the statutory director.')
    expect(
      inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized.mandate"]').attributes('disabled'),
    ).toBeUndefined()
  })

  it('records the judgement against the mandate check id, not the parent check', async () => {
    const recordSpy = vi.spyOn(onboardingDataSource, 'recordJudgement')
    const wrapper = mountPanel(MANDATE_EVALUATION, true, undefined, MANDATE_POOL)
    await wrapper.get('[data-testid="decision-view-evidence-terms-and-conditions-accepted"]').trigger('click')

    await inBody()
      .get('[data-testid="modal-judgement-rationale-terms.signatory-authorized.mandate"]')
      .setValue('Mandate signed by the statutory director.')
    await inBody().get('[data-testid="modal-judgement-approve-terms.signatory-authorized.mandate"]').trigger('click')
    await flushPromises()

    expect(recordSpy).toHaveBeenCalledWith(
      REQUEST_ID,
      'terms.signatory-authorized.mandate',
      'Approved',
      'Mandate signed by the statutory director.',
      'mandate-1',
    )
    expect(inBody().find('[data-testid="modal-judgement-recorded-terms.signatory-authorized.mandate"]').exists()).toBe(true)
  })

  /**
   * The parent check as the NL evaluator composes it: ADVISORY at submit, an overridable BLOCKS at
   * accept, its outcome derived from the two paths beneath it. The waiver list is driven by outcomes
   * alone, so these two evaluations — before and after the mandate judgement — are what the approve
   * dialog sees.
   */
  function signingEvaluation(mandateOutcome: CheckResult['outcome'], parentOutcome: CheckResult['outcome']) {
    const checks: CheckResult[] = [
      { ...MANDATE_CHECK, outcome: mandateOutcome },
      wire.checkResult({
        checkId: 'terms.signatory-authorized',
        outcome: parentOutcome,
        submitObs: 'ADVISORY',
        acceptObs: 'BLOCKS',
        overridableAtApproval: true,
        defaultMessage: 'Signatory is authorised to represent the company',
      }),
    ]
    return evaluation('ATTENTION', checks, [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'ATTENTION',
        checkIds: ['terms.signatory-authorized.mandate', 'terms.signatory-authorized'],
      },
    ])
  }

  async function openApproveDialog(evaluationProp: Evaluation) {
    const wrapper = mountPanel(evaluationProp, true, undefined, MANDATE_POOL)
    await wrapper.get('[data-testid="action-approve"]').trigger('click')
    expect(inBody().find('[role="dialog"]').exists()).toBe(true)
    return wrapper
  }

  const PARENT_WAIVER = '[data-testid="modal-waive"][data-check-id="terms.signatory-authorized"]'

  it('offers the parent check as a waiver while the mandate still awaits judgement', async () => {
    await openApproveDialog(signingEvaluation('AWAITING_JUDGEMENT', 'AWAITING_JUDGEMENT'))

    expect(inBody().find(PARENT_WAIVER).exists()).toBe(true)
  })

  it('offers no waiver when the parent check is SATISFIED', async () => {
    await openApproveDialog(signingEvaluation('SATISFIED', 'SATISFIED'))

    expect(inBody().find(PARENT_WAIVER).exists()).toBe(false)
    expect(inBody().find('[data-testid="modal-waivers"]').exists()).toBe(false)
  })
})

describe('DecisionPanel — the evidence modal shows the identifier value a check judges', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
  })

  const KBO_CHECK: CheckResult = wire.checkResult({
    checkId: 'identifier.kbo.verified',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'KBO/BCE number is verified',
  })
  const EUID_CHECK: CheckResult = wire.checkResult({
    checkId: 'identifier.euid.verified',
    outcome: 'AWAITING_JUDGEMENT',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'EUID is verified',
  })
  const IDENTIFIER_EVALUATION: Evaluation = evaluation('ATTENTION', [KBO_CHECK, EUID_CHECK], [
    {
      id: 'valid-registered-company',
      defaultLabel: 'Company registration is valid',
      suggestedRollup: 'ATTENTION',
      checkIds: ['identifier.kbo.verified', 'identifier.euid.verified'],
    },
  ])
  const KBO_IDENTIFIER: Identifier = wire.identifier({
    validationStatus: 'Pending',
    label: 'KBO 0314595873',
    id: 'identifier-kbo',
    identifierUri: { scheme: { value: 'urn:iso6523:0208' }, value: '0314595873' },
  })
  const EUID_IDENTIFIER: Identifier = wire.identifier({
    validationStatus: 'Pending',
    label: 'FRPARIS123456789',
    id: 'identifier-euid',
    identifierUri: { scheme: { value: 'urn:bdi:legal-id:euid' }, value: 'FRPARIS123456789' },
  })
  const UNMATCHED_IDENTIFIER: Identifier = wire.identifier({
    validationStatus: 'Pending',
    label: 'UNMATCHED-VALUE',
    id: 'identifier-unmatched',
    identifierUri: { scheme: { value: 'urn:bdi:legal-id:unknown-scheme' }, value: 'UNMATCHED-VALUE' },
  })
  /**
   * RSIN's scheme IS in the modal's own `CHECK_SUFFIX_BY_SCHEME` map, but no
   * `identifier.rsin.verified` check exists anywhere in asr-service (it is KvK-derived, not its
   * own check) — and even where such a check exists elsewhere, THIS decision's own checks never
   * include it. A "matched" set built from map membership rather than from the checks this
   * decision actually renders would drop this identifier's value on the floor instead of
   * routing it to the unmatched block.
   */
  const RSIN_IDENTIFIER: Identifier = wire.identifier({
    validationStatus: 'Pending',
    label: '001234567',
    id: 'identifier-rsin',
    identifierUri: { scheme: { value: 'urn:bdi:legal-id:rsin' }, value: '001234567' },
  })

  async function openEvidenceModal(wrapper: ReturnType<typeof mountPanel>, decisionId: string) {
    await wrapper.get(`[data-testid="decision-view-evidence-${decisionId}"]`).trigger('click')
  }

  it('shows each identifier value on its own matching check row, not as one undifferentiated list', async () => {
    const wrapper = mountPanel(IDENTIFIER_EVALUATION, true, [KBO_IDENTIFIER, EUID_IDENTIFIER])
    await openEvidenceModal(wrapper, 'valid-registered-company')

    const kboValue = inBody().get('[data-testid="modal-check-identifier-identifier.kbo.verified"]')
    expect(kboValue.text()).toContain('0314595873')
    expect(kboValue.text()).not.toContain('FRPARIS123456789')

    const euidValue = inBody().get('[data-testid="modal-check-identifier-identifier.euid.verified"]')
    expect(euidValue.text()).toContain('FRPARIS123456789')
    expect(euidValue.text()).not.toContain('0314595873')
  })

  it('shows a LEI under urn:iso6523:0199 on the identifier.lei.verified check row', async () => {
    const leiCheck = wire.checkResult({
      checkId: 'identifier.lei.verified',
      outcome: 'SATISFIED',
      submitObs: 'ADVISORY',
      acceptObs: 'ADVISORY',
      defaultMessage: 'LEI is verified',
    })
    const leiIdentifier = wire.identifier({
      label: '529900T8BM49AURSDO55',
      validationStatus: 'Verified',
      id: 'identifier-lei',
      identifierUri: { scheme: { value: 'urn:iso6523:0199' }, value: '529900T8BM49AURSDO55' },
    })
    const wrapper = mountPanel(
      evaluation('ATTENTION', [leiCheck], [
        {
          id: 'valid-registered-company',
          defaultLabel: 'Company registration is valid',
          suggestedRollup: 'ATTENTION',
          checkIds: ['identifier.lei.verified'],
        },
      ]),
      true,
      [leiIdentifier],
    )
    await openEvidenceModal(wrapper, 'valid-registered-company')

    const leiValue = inBody().get('[data-testid="modal-check-identifier-identifier.lei.verified"]')
    expect(leiValue.text()).toContain('529900T8BM49AURSDO55')
    expect(inBody().find('[data-testid="modal-unmatched-identifiers"]').exists()).toBe(false)
  })

  it('keeps an identifier matching no check row reachable in the modal rather than dropping it', async () => {
    const wrapper = mountPanel(IDENTIFIER_EVALUATION, true, [KBO_IDENTIFIER, UNMATCHED_IDENTIFIER])
    await openEvidenceModal(wrapper, 'valid-registered-company')

    expect(inBody().find('[data-testid="modal-unmatched-identifiers"]').exists()).toBe(true)
    expect(inBody().find('[data-testid="modal-unmatched-identifier"]').text()).toContain('UNMATCHED-VALUE')
  })

  it('keeps a known-scheme identifier reachable when its check row is absent from this decision, not silently dropped', async () => {
    const wrapper = mountPanel(IDENTIFIER_EVALUATION, true, [KBO_IDENTIFIER, RSIN_IDENTIFIER])
    await openEvidenceModal(wrapper, 'valid-registered-company')

    expect(inBody().find('[data-testid="modal-check-identifier-identifier.rsin.verified"]').exists()).toBe(false)
    expect(inBody().find('[data-testid="modal-unmatched-identifiers"]').exists()).toBe(true)
    expect(inBody().find('[data-testid="modal-unmatched-identifier"]').text()).toContain('001234567')
  })

  it('renders the modal unchanged for a request with no identifiers — no empty block, no layout shift', async () => {
    const wrapper = mountPanel(IDENTIFIER_EVALUATION, true, undefined)
    await openEvidenceModal(wrapper, 'valid-registered-company')

    expect(inBody().find('[data-testid="modal-check-identifier-identifier.kbo.verified"]').exists()).toBe(false)
    expect(inBody().find('[data-testid="modal-unmatched-identifiers"]').exists()).toBe(false)
  })

  // COMP-1208: two identifiers sharing one scheme resolve to the SAME check id
  // (identifier.kvk.verified) — the collision `Record<checkId, Identifier>` used to overwrite.
  const KVK_CHECK: CheckResult = wire.checkResult({
    checkId: 'identifier.kvk.verified',
    outcome: 'SATISFIED',
    submitObs: 'ADVISORY',
    acceptObs: 'ADVISORY',
    defaultMessage: 'KvK number is verified',
  })
  const KVK_EVALUATION: Evaluation = evaluation('GREEN', [KVK_CHECK], [
    {
      id: 'valid-registered-company',
      defaultLabel: 'Company registration is valid',
      suggestedRollup: 'GREEN',
      checkIds: ['identifier.kvk.verified'],
    },
  ])
  const KVK_IDENTIFIER_ONE: Identifier = wire.identifier({
    validationStatus: 'Pending',
    label: 'KvK 12345678',
    id: 'identifier-kvk-one',
    identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '12345678' },
  })
  const KVK_IDENTIFIER_TWO: Identifier = wire.identifier({
    validationStatus: 'Pending',
    label: 'KvK 87654321',
    id: 'identifier-kvk-two',
    identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '87654321' },
  })

  it('shows every identifier a scheme matches, not just the last one, when two share one check row', async () => {
    const wrapper = mountPanel(KVK_EVALUATION, true, [KVK_IDENTIFIER_ONE, KVK_IDENTIFIER_TWO])
    await openEvidenceModal(wrapper, 'valid-registered-company')

    const values = inBody()
      .findAll('[data-testid^="modal-check-identifier-identifier.kvk.verified"]')
      .map((el) => el.text())
    expect(values).toHaveLength(2)
    expect(values.some((text) => text.includes('12345678'))).toBe(true)
    expect(values.some((text) => text.includes('87654321'))).toBe(true)

    // Each value stays individually addressable — the two testids must not collide.
    const testIds = inBody()
      .findAll('[data-testid^="modal-check-identifier-identifier.kvk.verified"]')
      .map((el) => el.attributes('data-testid'))
    expect(new Set(testIds).size).toBe(2)

    // Neither leaks into the unmatched-identifiers fallback.
    expect(inBody().find('[data-testid="modal-unmatched-identifiers"]').exists()).toBe(false)
  })

  it('renders the single-identifier-per-scheme case exactly as before — same unsuffixed testid', async () => {
    const wrapper = mountPanel(IDENTIFIER_EVALUATION, true, [KBO_IDENTIFIER, EUID_IDENTIFIER])
    await openEvidenceModal(wrapper, 'valid-registered-company')

    expect(inBody().find('[data-testid="modal-check-identifier-identifier.kbo.verified"]').exists()).toBe(true)
    expect(
      inBody().findAll('[data-testid^="modal-check-identifier-identifier.kbo.verified"]'),
    ).toHaveLength(1)
  })
})

describe('DecisionPanel — the approve-blocked banner never names a check the panel hides', () => {
  it('renders a submit-enforced BLOCKS-tier approval blocker inside its decision card, labelled as the applicant\'s own act', () => {
    const dualRegistered: CheckResult = wire.checkResult({
      checkId: 'terms.signed',
      outcome: 'MISSING',
      submitObs: 'BLOCKS',
      acceptObs: 'BLOCKS',
      defaultMessage: 'Terms and conditions are signed',
    })
    const withDualRegisteredBlocker = evaluation('RED', [dualRegistered], [
      {
        id: 'terms-and-conditions-accepted',
        defaultLabel: 'Terms & conditions signed',
        suggestedRollup: 'RED',
        checkIds: ['terms.signed'],
      },
    ])

    const wrapper = mountPanel(withDualRegisteredBlocker)

    const banner = wrapper.find('[data-testid="approve-blocked"]')
    expect(banner.exists()).toBe(true)
    expect(banner.text()).toContain('Terms and conditions are signed')

    const rows = wrapper.findAll('[data-testid="decision-check"]')
    expect(rows.some((row) => row.text().includes('Terms and conditions are signed'))).toBe(true)
    expect(wrapper.find('[data-testid="decision-check-entry-gate"]').exists()).toBe(true)
  })
})

describe('DecisionPanel — a pending check names the enrichment step it waits for', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
  })

  function pendingRegisterCheck(awaitingStep: string | undefined): Evaluation {
    const check: CheckResult = wire.checkResult({
      checkId: 'register.active',
      outcome: 'PENDING',
      submitObs: 'ADVISORY',
      acceptObs: 'ADVISORY',
      defaultMessage: 'Company is active in the business register',
      awaitingStep,
    })
    return evaluation('ATTENTION', [check], [
      {
        id: 'valid-registered-company',
        defaultLabel: 'Valid registered company',
        suggestedRollup: 'ATTENTION',
        checkIds: ['register.active'],
      },
    ])
  }

  function awaitingNote(wrapper: ReturnType<typeof mountPanel>) {
    return wrapper.find('[data-testid="decision-check"] [data-testid="decision-check-awaiting-step"]')
  }

  it('renders "waiting for" the localized step name', () => {
    const wrapper = mountPanel(pendingRegisterCheck('NlKvkEnricher'))

    expect(awaitingNote(wrapper).text()).toContain('waiting for KvK register lookup')
    expect(awaitingNote(wrapper).text()).not.toContain('NlKvkEnricher')
  })

  it('renders a distinct not-configured text for a step no deployment composed', () => {
    const wrapper = mountPanel(pendingRegisterCheck('not-configured'))

    expect(awaitingNote(wrapper).text()).toContain('no enrichment step is configured for this')
    expect(awaitingNote(wrapper).text()).not.toContain('waiting for')
  })

  it('renders no note when the check awaits no step', () => {
    const wrapper = mountPanel(pendingRegisterCheck(undefined))

    expect(wrapper.find('[data-testid="decision-check"]').exists()).toBe(true)
    expect(awaitingNote(wrapper).exists()).toBe(false)
  })
})

describe('DecisionPanel — a failed check says why its evidence failed', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'nl-NL'
  })

  afterEach(() => {
    i18n.global.locale.value = 'en-GB'
  })

  // What a register 404 leaves behind: a rejected register extract carrying the
  // NotFoundInRegister code beside its English readable reason, read by a FAILED
  // register.entry-present.
  const notFoundExtract: Evidence = wire.evidence({
    source: 'Automatic',
    createdAt: '2026-07-01T09:00:00Z',
    id: 'ev-register-extract',
    type: 'RegisterExtract',
    validationStatus: 'Rejected',
    reason: 'Not found in the register',
    reasonCode: 'NotFoundInRegister',
  })

  function entryPresentCheck(outcome: CheckResult['outcome']): Evaluation {
    const check: CheckResult = wire.checkResult({
      checkId: 'register.entry-present',
      outcome,
      submitObs: 'ADVISORY',
      acceptObs: 'BLOCKS',
      defaultMessage: 'Company entry is present in the business register',
      evidence: [
        {
          attestationId: 'att-register-extract',
          evidenceId: 'ev-register-extract',
          evidenceType: 'RegisterExtract',
          attestationType: 'present',
          support: 'Unsupported',
        },
      ],
    })
    return evaluation('ATTENTION', [check], [
      {
        id: 'valid-registered-company',
        defaultLabel: 'Valid registered company',
        suggestedRollup: 'ATTENTION',
        checkIds: ['register.entry-present'],
      },
    ])
  }

  function failureNote(wrapper: ReturnType<typeof mountPanel>) {
    return wrapper.find('[data-testid="decision-check"] [data-testid="decision-check-failure-reason"]')
  }

  it("names a register 404 on the failed check's own row, in the admin's language", () => {
    const wrapper = mountPanel(entryPresentCheck('FAILED'), true, undefined, [notFoundExtract])

    expect(failureNote(wrapper).text()).toContain('Niet gevonden in het register')
    expect(failureNote(wrapper).text()).not.toContain('Not found in the register')
  })

  it('adds no note to a check that has not failed', () => {
    const wrapper = mountPanel(entryPresentCheck('PENDING'), true, undefined, [notFoundExtract])

    expect(wrapper.find('[data-testid="decision-check"]').exists()).toBe(true)
    expect(failureNote(wrapper).exists()).toBe(false)
  })
})

describe('DecisionPanel on a request that is not awaiting review', () => {
  const OCCURRED_AT = '2026-09-14T10:00:00Z'

  function mountForStatus(
    status: OnboardingStatus,
    extra: {
      lastDecisionNote?: string
      activities?: OnboardingActivity[]
      cancellationReason?: 'HolderDeclined'
    } = {},
  ) {
    const wrapper = mount(DecisionPanel, {
      props: {
        requestId: REQUEST_ID,
        legalName: LEGAL_NAME,
        evaluation: NL_EVALUATION,
        decidable: false,
        status,
        ...extra,
      },
      global: { plugins: [pinia, i18n, PrimeVue], stubs: { transition: false } },
      attachTo: document.body,
    })
    mountedPanels.push(wrapper)
    return wrapper
  }

  it('renders the outcome of an Approved request with its actor, date and note, and no To review pill', () => {
    const wrapper = mountForStatus('Approved', {
      lastDecisionNote: 'All documents check out.',
      activities: [wire.onboardingActivity({ kind: 'approved', actorName: 'Annelies Admin', occurredAt: OCCURRED_AT })],
    })

    const outcome = wrapper.get('[data-testid="decision-outcome"]')
    expect(outcome.text()).toMatch(/Approved by Annelies Admin on /)
    expect(outcome.text()).toContain('2026')
    expect(outcome.get('[data-testid="decision-outcome-note"]').text()).toContain('All documents check out.')
    expect(wrapper.text()).not.toContain('To review')
    expect(wrapper.find('[data-testid="decision-row"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-approve"]').exists()).toBe(false)
  })

  it('reads the latest matching event when the feed holds several', () => {
    const wrapper = mountForStatus('Declined', {
      activities: [
        wire.onboardingActivity({ kind: 'declined', actorName: 'First Admin', occurredAt: '2026-09-01T10:00:00Z' }),
        wire.onboardingActivity({ kind: 'declined', actorName: 'Second Admin', occurredAt: '2026-09-10T10:00:00Z' }),
      ],
    })

    expect(wrapper.get('[data-testid="decision-outcome"]').text()).toContain('Declined by Second Admin')
  })

  it.each([
    ['Declined', 'declined', /Declined by Dana Admin on /],
    ['Cancelled', 'cancelled', /Cancelled by the applicant on /],
    ['Archived', 'archived', /Archived by Dana Admin on /],
  ] as const)('renders the %s outcome line', (status, kind, expected) => {
    const wrapper = mountForStatus(status, {
      activities: [wire.onboardingActivity({ kind, actorName: 'Dana Admin', occurredAt: OCCURRED_AT })],
    })

    expect(wrapper.get('[data-testid="decision-outcome"]').text()).toMatch(expected)
    expect(wrapper.text()).not.toContain('To review')
  })

  it('states the outcome without actor or date when the feed has no matching event', () => {
    const wrapper = mountForStatus('Declined', { activities: [] })

    expect(wrapper.get('[data-testid="decision-outcome"]').text()).toContain('Declined')
    expect(wrapper.find('[data-testid="decision-outcome-note"]').exists()).toBe(false)
  })

  it('keeps the Review title and the review-guide link in the card of the outcome panel', () => {
    const wrapper = mountForStatus('Approved')

    const panel = wrapper.get('[data-testid="decision-outcome"]')
    const card = panel.element.closest('section')
    expect(card).not.toBeNull()
    expect(card!.querySelector('h3')?.textContent).toBe('Review')
    expect(card!.querySelector('[data-testid="how-review-works"]')?.textContent?.trim()).toBe('How the review works')
  })

  it.each([
    ['Approved', 'approved', 'bg-status-approved-soft'],
    ['Declined', 'declined', 'bg-status-rejected-soft'],
    ['Cancelled', 'cancelled', 'bg-surface-muted'],
    ['Archived', 'archived', 'bg-surface-muted'],
  ] as const)('fills the %s outcome panel with %s', (status, kind, token) => {
    const wrapper = mountForStatus(status, {
      activities: [wire.onboardingActivity({ kind, actorName: 'Dana Admin', occurredAt: OCCURRED_AT })],
    })

    const panel = wrapper.get('[data-testid="decision-outcome-status"]')
    expect(panel.classes()).toContain(token)
    expect(panel.get('[data-testid="decision-outcome-title"]').classes()).toContain('font-bold')
    expect(panel.get('[data-testid="decision-outcome-title"]').text()).toBe(status)
  })

  // A Cancelled request is the applicant's withdrawal or one the account holder refused; the outcome line says which,
  // for each of its three shapes (actor + date, date only, neither), and never both.
  describe('the Cancelled outcome by cancellation reason', () => {
    const WITHDRAWAL = /Cancelled by the applicant/
    const HOLDER = /Not recognised by the account holder/

    it.each([
      ['byOn', [{ kind: 'cancelled', actorName: 'Dana Admin', occurredAt: OCCURRED_AT }], /on .*2026/],
      ['on', [{ kind: 'cancelled', occurredAt: OCCURRED_AT }], /on .*2026/],
      ['plain', [], /$/],
    ] as const)('names the holder decline in the %s shape and not a withdrawal', (_shape, activities, tail) => {
      const wrapper = mountForStatus('Cancelled', {
        cancellationReason: 'HolderDeclined',
        activities: activities.map((activity) => wire.onboardingActivity(activity)),
      })

      const line = wrapper.get('[data-testid="decision-outcome-line"]').text()
      expect(line).toMatch(HOLDER)
      expect(line).toMatch(tail)
      expect(line).not.toMatch(WITHDRAWAL)
      expect(wrapper.get('[data-testid="decision-outcome-title"]').text()).toBe('Cancelled')
    })

    it.each([
      ['byOn', [{ kind: 'cancelled', actorName: 'Dana Admin', occurredAt: OCCURRED_AT }], /on .*2026/],
      ['on', [{ kind: 'cancelled', occurredAt: OCCURRED_AT }], /on .*2026/],
      ['plain', [], /applicant$/],
    ] as const)('names the withdrawal in the %s shape and not a holder decline', (_shape, activities, tail) => {
      const wrapper = mountForStatus('Cancelled', { activities: activities.map((activity) => wire.onboardingActivity(activity)) })

      const line = wrapper.get('[data-testid="decision-outcome-line"]').text()
      expect(line).toMatch(WITHDRAWAL)
      expect(line).toMatch(tail)
      expect(line).not.toMatch(HOLDER)
    })
  })

  it.each([
    ['FormerUser', /^Approved by former user \(user-7f3a\) on /],
    ['Unavailable', /^Approved by name currently unavailable \(user-7f3a\) on /],
  ] as const)('names an actor who did not resolve in the outcome line as %s', (resolution, expected) => {
    const wrapper = mountForStatus('Approved', {
      activities: [wire.onboardingActivity({ kind: 'approved', actor: 'user-7f3a', actorResolution: resolution, occurredAt: OCCURRED_AT })],
    })

    expect(wrapper.get('[data-testid="decision-outcome-line"]').text()).toMatch(expected)
  })

  it('puts the time next to the date in the outcome line', () => {
    const wrapper = mountForStatus('Approved', {
      activities: [wire.onboardingActivity({ kind: 'approved', actorName: 'Dana Admin', occurredAt: OCCURRED_AT })],
    })

    expect(wrapper.get('[data-testid="decision-outcome-line"]').text()).toMatch(
      /^Approved by Dana Admin on .*2026 · \d{2}:\d{2}$/,
    )
  })

  it('falls back to "on {date}", never to the raw actor id, when the event has no actor name', () => {
    const wrapper = mountForStatus('Declined', {
      activities: [wire.onboardingActivity({ kind: 'declined', actor: 'user-7f3a-raw-id', occurredAt: OCCURRED_AT })],
    })

    const line = wrapper.get('[data-testid="decision-outcome-line"]').text()
    expect(line).toMatch(/^Declined on .*2026/)
    expect(wrapper.text()).not.toContain('user-7f3a-raw-id')
  })

  it('sets the note under an Evaluation note eyebrow in a grey panel', () => {
    const wrapper = mountForStatus('Declined', {
      lastDecisionNote: 'Register extract too old.',
      activities: [wire.onboardingActivity({ kind: 'declined', actorName: 'Dana Admin', occurredAt: OCCURRED_AT })],
    })

    const eyebrow = wrapper.get('[data-testid="decision-outcome-note-label"]')
    expect(eyebrow.text()).toBe('Evaluation note')
    expect(eyebrow.classes()).toEqual(expect.arrayContaining(['font-mono', 'uppercase']))
    expect(wrapper.get('[data-testid="decision-outcome-note-body"]').text()).toBe('Register extract too old.')
    expect(wrapper.get('[data-testid="decision-outcome-note-body"]').classes()).toContain('bg-canvas')
  })

  it.each([
    [
      'Created',
      'The applicant needs to activate their account or confirm the new onboarding request.',
      ['Account activation'],
    ],
    [
      'InProgress',
      'The applicant needs to complete all steps before submitting this request — review cannot start yet.',
      ['Company details', 'Verification', 'Terms & Conditions accepted'],
    ],
  ] as const)('leads the %s waiting panel with the drop copy and its items', (status, lead, items) => {
    const wrapper = mountForStatus(status)

    expect(wrapper.get('[data-testid="decision-waiting-lead"]').text()).toBe(lead)
    const eyebrow = wrapper.get('[data-testid="decision-waiting-eyebrow"]')
    expect(eyebrow.text()).toBe('Waiting for')
    expect(eyebrow.classes()).toEqual(expect.arrayContaining(['font-mono', 'uppercase']))
    expect(wrapper.findAll('[data-testid="decision-waiting-item"]').map((item) => item.text())).toEqual(items)
  })

  it('names the date and actor of the latest sent-back event in the Sent back lead', () => {
    const wrapper = mountForStatus('SentBack', {
      activities: [
        wire.onboardingActivity({ kind: 'sent-back', actorName: 'First Admin', occurredAt: '2026-09-01T10:00:00Z' }),
        wire.onboardingActivity({ kind: 'sent-back', actorName: 'Dana Admin', occurredAt: OCCURRED_AT }),
      ],
    })

    expect(wrapper.get('[data-testid="decision-waiting-lead"]').text()).toMatch(
      /^Request sent back on .*2026 by Dana Admin — more information is needed before the application can be reviewed\.$/,
    )
    expect(wrapper.findAll('[data-testid="decision-waiting-item"]').map((item) => item.text())).toEqual([
      'Additional documentation',
    ])
  })

  it('drops the actor from the Sent back lead when the event has no actor name', () => {
    const wrapper = mountForStatus('SentBack', {
      activities: [wire.onboardingActivity({ kind: 'sent-back', actor: 'user-7f3a-raw-id', occurredAt: OCCURRED_AT })],
    })

    const lead = wrapper.get('[data-testid="decision-waiting-lead"]').text()
    expect(lead).toMatch(/^Request sent back on .*2026 — more information/)
    expect(lead).not.toContain('user-7f3a-raw-id')
  })

  it('reports a refused reminder with the marker-specific message', async () => {
    vi.spyOn(onboardingDataSource, 'sendReminder').mockRejectedValue(
      new ConflictError('closed', [], 'marker-not-applicable'),
    )
    const wrapper = mountForStatus('InProgress')

    await wrapper.get('[data-testid="decision-send-reminder"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('error')).toEqual([
      ['This request is closed, so the applicant has nothing left to act on.'],
    ])
  })

  it('offers the reminder again when the panel moves to another request', async () => {
    vi.spyOn(onboardingDataSource, 'sendReminder').mockResolvedValue(undefined)
    const wrapper = mountForStatus('InProgress')
    await wrapper.get('[data-testid="decision-send-reminder"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="decision-send-reminder"]').exists()).toBe(false)

    await wrapper.setProps({ requestId: '99999999-9999-9999-9999-999999999999' })

    expect(wrapper.find('[data-testid="decision-send-reminder"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="decision-reminder-sent"]').exists()).toBe(false)
  })

  it('keeps the criteria rows with their kebabs for a NeedsReview request', () => {
    const wrapper = mountForStatus('NeedsReview')

    expect(wrapper.findAll('[data-testid="decision-row"]').length).toBe(3)
    expect(wrapper.findAll('[data-testid^="decision-menu-toggle-"]').length).toBe(3)
    expect(wrapper.find('[data-testid="decision-outcome"]').exists()).toBe(false)
  })

  it('never renders a bare "(pending)" for a criterion with no checks', () => {
    const wrapper = mountPanel(NL_EVALUATION)

    const row = wrapper
      .findAll('[data-testid="decision-row"]')
      .find((candidate) => candidate.text().includes('Identity of the contact person'))!
    expect(row.text()).not.toMatch(/\(pending\)/)
    expect(row.text()).toContain('No checks have run for this decision yet.')
  })
})

describe('DecisionPanel decision buttons', () => {
  it('words Send back as a request for more information', () => {
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

    expect(wrapper.get('[data-testid="action-send-back"]').text()).toBe('Send back for more information')
  })

  it('renders Decline with the solid danger fill and an icon', () => {
    const wrapper = mountPanel(NL_EVALUATION_APPROVABLE)

    const decline = wrapper.get('[data-testid="action-reject"]')
    expect(decline.classes()).toContain('bg-status-rejected')
    expect(decline.classes()).not.toContain('bg-white')
    expect(decline.find('svg').exists()).toBe(true)
    expect(wrapper.get('[data-testid="action-send-back"]').find('svg').exists()).toBe(true)
  })
})

describe('DecisionPanel — the decision bar follows the steps', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
  })

  const STEPS_EVALUATION: Evaluation = {
    rollup: 'ATTENTION',
    checks: [],
    attributeRequirements: [
      wire.attributeRequirement({ id: 'valid-registered-company', labelKey: 'onboarding.evaluation.decision.valid-registered-company', defaultLabel: 'Company', checks: [], validationStatus: 'Verified' }),
    ],
  }

  function mountBar(canApprove: boolean, canSendBack: boolean, evaluationProp: Evaluation = STEPS_EVALUATION) {
    const wrapper = mount(DecisionPanel, {
      props: {
        requestId: REQUEST_ID,
        legalName: LEGAL_NAME,
        evaluation: evaluationProp,
        decidable: true,
        evidencePool: WAIVER_POOL,
        variant: 'actions',
        canApprove,
        canSendBack,
      },
      global: { plugins: [pinia, i18n, PrimeVue], stubs: { transition: false } },
      attachTo: document.body,
    })
    mountedPanels.push(wrapper)
    return wrapper
  }

  const shown = (wrapper: ReturnType<typeof mountBar>) =>
    ['action-approve', 'action-reject', 'action-send-back'].filter((id) =>
      wrapper.find(`[data-testid="${id}"]`).exists(),
    )

  it('offers Approve and Reject, and greys Send back out in its place, once every check is accepted', () => {
    const wrapper = mountBar(true, false)
    expect(shown(wrapper)).toEqual(['action-approve', 'action-reject', 'action-send-back'])
    expect(wrapper.find('[data-testid="action-send-back"]').attributes('disabled')).toBeDefined()
  })

  it('offers Reject and Send back, and no Approve, while a check is open or rejected', () => {
    const wrapper = mountBar(false, true)
    expect(shown(wrapper)).toEqual(['action-approve', 'action-reject', 'action-send-back'])
    expect(wrapper.get('[data-testid="action-approve"]').attributes('aria-disabled')).toBe('true')
  })

  it('approves with the note alone: the dialog asks for no documents', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approve')
    const wrapper = mountBar(true, false)
    await wrapper.get('[data-testid="action-approve"]').trigger('click')

    expect(wrapper.find('[data-testid="document-picker"]').exists()).toBe(false)
    await wrapper.get('[data-testid="modal-note"]').setValue('All checks accepted.')
    expect(wrapper.get('[data-testid="modal-confirm"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()
    expect(approveSpy).toHaveBeenCalledWith(REQUEST_ID, 'All checks accepted.', [])
  })

  it('keeps Approve away, and says why, when the service still reports a check unmet', () => {
    const unmet = wire.checkResult({
      checkId: 'register.entry-present',
      outcome: 'FAILED',
      submitObs: 'ADVISORY',
      acceptObs: 'BLOCKS',
      overridableAtApproval: true,
      defaultMessage: 'Company entry is present in the business register',
    })
    const wrapper = mountBar(true, false, { ...STEPS_EVALUATION, checks: [unmet] })

    expect(wrapper.find('[data-testid="action-approve"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="decision-blocked"]').exists()).toBe(true)
  })
})
