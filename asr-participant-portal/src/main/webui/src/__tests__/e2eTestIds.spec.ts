import { existsSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { REQUIRED_STEP1_FIELDS } from '@/views/applicant/wizard/wizardForm'

import {
  collectE2eTestIds,
  E2E_DIR,
  collectFrontendTestIds,
  frontendTestIdsFromSources,
  enumeratedInterpolationOf,
  interpolationOf,
  isTemplateLive,
  isDefined,
  isPrefixDefined,
  type E2eTestId,
  type EnumeratedInterpolation,
  type FrontendTestIdScan,
} from './e2eTestIds'

/**
 * The matching rules, proven against synthetic scans.
 *
 * @apiNote the repo-level suite below can only assert what this checkout
 * happens to contain today. That is why a rule which never rejects anything
 * passed it for a whole ticket (COMP-806 → COMP-825). These fixtures fix the
 * inputs instead, so each rule is proven by construction.
 */
describe('data-testid matching rules', () => {
  const scan = (literals: string[], prefixes: [string, string, string[]][]): FrontendTestIdScan => ({
    literals: new Set(literals),
    prefixes: prefixes.map(([prefix, file, keys]) => ({
      prefix,
      template: `${prefix}\${key}`,
      file,
      keys: new Set(keys),
    })),
    computedLiterals: new Set(),
  })

  const registerView = scan(
    ['field-applicantEmail'],
    [['field-', 'views/public/RegisterView.vue', ['applicantEmail', 'kvkNumber']]],
  )

  it('accepts an id the SPA renders verbatim', () => {
    expect(
      isDefined('field-applicantEmail', registerView),
      'a literal data-testid must satisfy the guard',
    ).toBe(true)
  })

  it('rejects a renamed literal even when its own file interpolates the same prefix', () => {
    // The COMP-790 incident: field- and applicantEmail both live in
    // RegisterView.vue, so any prefix rule wide enough to admit the id also
    // admits it after the rename. Verbatim definition is the only evidence.
    const renamed = scan(
      ['field-applicantEmailRenamed'],
      [['field-', 'views/public/RegisterView.vue', ['applicantEmail']]],
    )

    expect(
      isDefined('field-applicantEmail', renamed),
      'a one-sided rename must NOT be papered over by the field- interpolation',
    ).toBe(false)
  })

  it('resolves an interpolated lookup whose key the defining file still names', () => {
    const details = scan([], [['details-tab-', 'views/admin/RequestDetailsView.vue', ['activities']]])

    expect(
      interpolationOf('details-tab-activities', details)?.file,
      'details-tab-activities is produced by the details-tab- interpolation',
    ).toBe('views/admin/RequestDetailsView.vue')
  })

  it('rejects an interpolated lookup whose key the defining file does not name', () => {
    const details = scan([], [['details-tab-', 'views/admin/RequestDetailsView.vue', ['activities']]])

    expect(
      interpolationOf('details-tab-activitiesX', details),
      'a key the defining file never names must not resolve',
    ).toBeUndefined()
  })

  it('accepts a prefix selector some literal starts with', () => {
    const rows = scan(['terms-row-2024'], [])

    expect(
      isPrefixDefined('terms-row-', rows),
      '[data-testid^="terms-row-"] is backed by a literal that starts with it',
    ).toBe(true)
  })

  it('accepts a prefix selector an interpolation produces', () => {
    const rows = scan([], [['terms-row-', 'views/admin/TermsView.vue', ['version']]])

    expect(
      isPrefixDefined('terms-row-', rows),
      '[data-testid^="terms-row-"] is backed by the terms-row- interpolation',
    ).toBe(true)
  })

  it('rejects a prefix selector nothing in the SPA starts with', () => {
    const rows = scan(['terms-status'], [['field-', 'views/public/RegisterView.vue', ['kvkNumber']]])

    expect(
      isPrefixDefined('terms-row-', rows),
      'no definition can produce a terms-row-… id, so the selector is drift',
    ).toBe(false)
  })

  const requiredSummary: EnumeratedInterpolation = {
    template: 'required-summary-${key}',
    file: 'views/applicant/wizard/StepYourDetails.vue',
    keys: ['street', 'city'],
  }

  it('resolves an enumerated lookup whose key the constant lists', () => {
    expect(
      enumeratedInterpolationOf('required-summary-street', [requiredSummary]),
      'street is a member of the constant the template iterates',
    ).toBe(requiredSummary)
  })

  it('rejects an enumerated lookup whose key the constant no longer lists', () => {
    // The vocabulary rule would accept this: the field caps and the form model
    // still name `representativeName` after it leaves the required list.
    expect(
      enumeratedInterpolationOf('required-summary-representativeName', [requiredSummary]),
      'a key dropped from the constant must not resolve, however many other files name it',
    ).toBeUndefined()
  })

  it('matches the literal text after an enumerated placeholder too', () => {
    const suffixed: EnumeratedInterpolation = {
      template: 'a-${key}-b',
      file: requiredSummary.file,
      keys: ['street'],
    }

    expect(
      enumeratedInterpolationOf('a-street-b', [suffixed]),
      'the id the template renders resolves',
    ).toBe(suffixed)
    expect(
      enumeratedInterpolationOf('a-street', [suffixed]),
      'an id missing the template suffix is not what the SPA renders',
    ).toBeUndefined()
  })

  it('refuses an enumerated template with more than one placeholder', () => {
    const twoSlots: EnumeratedInterpolation = {
      template: 'a-${group}-${key}',
      file: requiredSummary.file,
      keys: ['street'],
    }

    expect(
      () => enumeratedInterpolationOf('a-x-street', [twoSlots]),
      'one key cannot fill two slots, so the entry fails closed',
    ).toThrow(/exactly one/)
  })

  it('treats an enumerated interpolation as dead once its file drops the template', () => {
    const moved = scan([], [['required-summary-', 'views/applicant/wizard/StepReview.vue', ['street']]])

    expect(
      isTemplateLive(requiredSummary, moved),
      'the same prefix rendered from another file does not back this entry',
    ).toBe(false)
  })

  it('treats an enumerated interpolation as dead when only a sibling template shares its prefix', () => {
    const sibling: FrontendTestIdScan = {
      literals: new Set(),
      prefixes: [
        {
          prefix: 'required-summary-',
          template: 'required-summary-${key.name}',
          file: requiredSummary.file,
          keys: new Set(),
        },
      ],
      computedLiterals: new Set(),
    }

    expect(
      isTemplateLive(requiredSummary, sibling),
      'another template with the same prefix in the same file does not back this entry',
    ).toBe(false)
  })

  it('rejects an interpolated lookup whose suffix spans a hyphen', () => {
    const details = scan([], [['details-tab-', 'views/admin/RequestDetailsView.vue', ['activities']]])

    expect(
      interpolationOf('details-tab-activities-extra', details),
      'every value interpolated into a testid here is one identifier-shaped key',
    ).toBeUndefined()
  })
})

describe('data-testid source parsing', () => {
  const parse = (source: string) => frontendTestIdsFromSources(new Map([['/synthetic/Review.vue', source]]))

  it('resolves only returned values of the rendered computed binding', () => {
    const frontend = parse(`
      <script setup lang="ts">
      const unrelated = 'not-rendered'
      const shellTestId = computed(() => {
        const noise = 'css-class'
        if (route.name === 'route-name') return 'applicant-shell'
        return ready ? 'participant-shell' : 'app-shell'
      })
      </script>
      <template><div :data-testid="shellTestId" /></template>
    `)
    expect([...frontend.literals].sort()).toEqual(['app-shell', 'applicant-shell', 'participant-shell'])
    expect([...frontend.computedLiterals].sort()).toEqual(['app-shell', 'applicant-shell', 'participant-shell'])
  })

  it('does not harvest a prop binding or arbitrary called function as a local computation', () => {
    const frontend = parse(`
      <script setup lang="ts">
      defineProps<{ testId: string }>()
      const arbitrary = lookup('not-an-output')
      const unused = 'not-rendered'
      </script>
      <template><div :data-testid="testId" /><div :data-testid="arbitrary" /></template>
    `)
    expect([...frontend.literals]).toEqual([])
    expect([...frontend.computedLiterals]).toEqual([])
  })

  it('reads explicit forwarded id props and per-control maps without unrelated attributes', () => {
    const frontend = parse(`
      <ConfirmModal test-id="confirm-dialog"
        :test-ids="{ note: 'suspend-reason-input', confirm: 'suspend-participant-confirm', cancel: dynamicId }"
        title="not-an-id" :description="{ note: 'not-a-control' }" />
      <DocumentDropField testid="review-documents" />
      <CredentialRow value-test-id="credential-value" copy-test-id="credential-copy" />
      <ReasonVerdict field-testid="review-reason" :accept-testid="'review-accept'" reject-testid="review-reject" />
    `)
    expect([...frontend.literals].sort()).toEqual([
      'confirm-dialog', 'credential-copy', 'credential-value', 'review-accept', 'review-documents', 'review-reason', 'review-reject',
      'suspend-participant-confirm', 'suspend-reason-input',
    ])
  })

  it('rejects renamed map ids and unresolved forwarding instead of trusting neighbouring strings', () => {
    const frontend = parse(`
      <script setup lang="ts">const unrelated = 'suspend-reason-input'</script>
      <ConfirmModal :test-ids="{ note: 'renamed-reason-input' }" />
      <DocumentDropField :testid="parentId" />
    `)
    expect(isDefined('suspend-reason-input', frontend)).toBe(false)
    expect([...frontend.literals]).toEqual(['renamed-reason-input'])
  })

  it('follows constant aliases and fallbacks but stops cycles', () => {
    const frontend = parse(`
      <script setup lang="ts">
      const original = 'real-field'
      const alias = original
      const first = second
      const second = first
      </script>
      <div :data-testid="alias" />
      <div :data-testid="props.testId ?? 'fallback-field'" />
      <div :data-testid="first" />
    `)
    expect([...frontend.literals].sort()).toEqual(['fallback-field', 'real-field'])
  })
})

/**
 * Guards the `data-testid` contract between the SPA and the Playwright lookups
 * in `test-automation/`.
 *
 * One direction is enforced: every id a page object looks up must be an id the
 * SPA can render.
 *
 * @apiNote the reverse is deliberately not enforced — most `data-testid`s exist
 * for this vitest suite alone and have no e2e counterpart, so an unreferenced
 * definition is legitimate, not drift. The contract is over the SPA's set of
 * ids, not over which view renders which id: `field-applicantEmail` is rendered
 * by both `RegisterView` and `SingleRequestPanel`, so renaming it in one of
 * them leaves the set intact and this guard green. That rename is caught by
 * `RegisterView.spec.ts`, which asserts the control by id — one more reason
 * every screen needs its own component test.
 * @implNote this lives here, in the webui suite, rather than in the e2e module,
 * because the ordinary `mvn package` of asr-participant-portal runs this suite through
 * Quinoa while nothing in the ordinary build drives a browser. A rename on one
 * side therefore fails a normal build instead of surfacing hours later in a
 * full stack run. A checkout without a `test-automation/` suite has no page
 * objects to hold the SPA to, so the contract runs only where the suite exists.
 */
describe('e2e data-testid contract', () => {
  if (!existsSync(E2E_DIR)) {
    it.skip('has no test-automation/ suite to hold the SPA to')
    return
  }
  const e2e = collectE2eTestIds()
  const frontend = collectFrontendTestIds()

  /**
   * Ids whose control has genuinely gone from the SPA, awaiting a page-object
   * change in `test-automation/`.
   *
   * The getters live in that suite, so this file can only drop the entry
   * excusing them. The page-object fix goes on a test branch (TDR-CORE-0073).
   *
   * @apiNote the list is an accepted debt, not a standing exemption: it only
   * shrinks, and both ways it can rot are checked below. An id defined again in
   * the SPA fails one test. An id nothing looks up any more fails the other, so
   * a repointed or deleted getter cannot leave its excuse behind. A freshly
   * written one-sided rename is on neither list and so still fails outright —
   * which is the whole point of the check.
   */
  const pendingHandover: ReadonlyMap<string, string> = new Map()

  /**
   * Ids a page object looks up solely to prove the control is absent, e.g.
   * `await expect(this.verificationTab).toHaveCount(0)`.
   *
   * @apiNote deliberately distinct from {@link pendingHandover}: that list is
   * debt whose getters are waiting to be repointed, and it may only shrink.
   * These getters are correct as written and must survive — the SPA rendering
   * the id is what would make them wrong. So this list may legitimately grow as
   * read-only boundaries get asserted, and it is no exemption either: both
   * halves of the claim are checked below. The id must still be undefined in the
   * SPA, and something must still look it up.
   */
  const assertedAbsent: ReadonlyMap<string, string> = new Map([
    [
      'participant-tab-verification',
      'participantProfile.page.ts asserts toHaveCount(0) — ParticipantProfileView renders exactly four tabs, '
        + 'having dropped the verification tab in favour of participant-verification-link (COMP-25)',
    ],
  ])

  /**
   * Lookups no verbatim definition backs, because only an interpolated
   * `` :data-testid="`…-${key}`" `` can produce them.
   *
   * @apiNote registering them by hand is what lets {@link isDefined} stay
   * verbatim-only: an unregistered id that no literal defines is an orphan, so a
   * one-sided rename cannot hide behind a prefix. Each entry is still checked.
   * The interpolation must exist, and its defining file must still name the key,
   * so this is a narrowed check rather than an exemption.
   */
  const interpolatedLookups: readonly string[] = [
    'details-tab-activities',
    'details-tab-notes',
    'control-evidence-matched',
    'tab-needsAction',
    'tab-recentlyClosed',
    'tab-archived',
    'kpi-tile-needsReview',
    'kpi-tile-flagged',
    'column-header-organisation',
    'column-header-created',
    'summary-kvkNumber',
  ]

  /**
   * Interpolated definitions whose keys come from an exported constant, so the
   * ids they render are derived from that constant rather than registered by hand.
   *
   * @apiNote preferred over {@link interpolatedLookups} wherever the template
   * iterates a constant: a key renamed or dropped in the constant turns the
   * lookup red, which the vocabulary check cannot promise. Both halves are still
   * checked below — the template must live in the named file, and something must
   * still look one of its ids up.
   * @implNote the link from template to constant is not read from source:
   * `StepYourDetails` filters `REQUIRED_STEP1_FIELDS` into the list it renders.
   * Point it at another list and this entry must follow.
   */
  const enumeratedInterpolations: readonly EnumeratedInterpolation[] = [
    {
      template: 'required-summary-${field}',
      file: 'views/applicant/wizard/StepYourDetails.vue',
      keys: REQUIRED_STEP1_FIELDS,
    },
  ]

  /**
   * Attribute selectors that match on a prefix (`[data-testid^="terms-row-"]`),
   * for which the SPA renders nothing at all.
   *
   * Same accepted-debt shape as {@link pendingHandover}, and the same owner: the
   * selector lives in `test-automation/`, which this repo fences to its test
   * engineer (COMP-806).
   */
  const pendingPrefixHandover: ReadonlyMap<string, string> = new Map<string, string>([])

  const describeId = ({ id, file }: E2eTestId) => `${id} (${file})`

  it('finds both sides of the contract', () => {
    // Guard the guard: a wrong relative path or a moved directory would make
    // every assertion below pass vacuously.
    expect(e2e.ids.length, 'no Playwright lookups found — has the e2e directory moved?').toBeGreaterThan(50)
    expect(frontend.literals.size, 'no SPA testids found — has src/ moved?').toBeGreaterThan(100)
    expect(frontend.prefixes.length, 'no interpolated testid definitions found — has src/ moved?').toBeGreaterThan(5)
  })

  it('admits only returned ids from same-file computed bindings', () => {
    expect(
      [...frontend.computedLiterals].sort(),
      'computed bindings must contribute only their returned ids, never unrelated file strings',
    ).toEqual(['app-shell', 'applicant-shell', 'participant-shell'])
  })

  it('looks up only ids the SPA can render', () => {
    const orphans = e2e.ids
      .filter(({ id }) => !isDefined(id, frontend))
      .filter(
        ({ id }) =>
          !pendingHandover.has(id)
          && !interpolatedLookups.includes(id)
          && !assertedAbsent.has(id)
          && !enumeratedInterpolationOf(id, enumeratedInterpolations),
      )
      .map(describeId)

    expect(
      orphans,
      'page objects ask for data-testids the SPA never renders — restore the id, or repoint the locator in test-automation/',
    ).toEqual([])
  })

  it('still needs every pending handover, so the list cannot rot', () => {
    const resolved = [...pendingHandover.keys()].filter((id) => isDefined(id, frontend))

    expect(
      resolved,
      'these ids are defined again — drop them from pendingHandover',
    ).toEqual([])
  })

  it('still looks up every pending handover, so the list cannot rot the other way', () => {
    const lookedUp = new Set(e2e.ids.map(({ id }) => id))
    const unused = [...pendingHandover.keys()].filter((id) => !lookedUp.has(id))

    expect(
      unused,
      'nothing looks these ids up any more — drop them from pendingHandover',
    ).toEqual([])
  })

  it('keeps every asserted-absent id genuinely absent', () => {
    const rendered = [...assertedAbsent.keys()].filter((id) => isDefined(id, frontend))

    expect(
      rendered,
      'the SPA renders these again, so the page object asserting their absence is now wrong — fix the assertion in test-automation/, then drop the entry',
    ).toEqual([])
  })

  it('still looks up every asserted-absent id, so the list cannot rot', () => {
    const lookedUp = new Set(e2e.ids.map(({ id }) => id))
    const unused = [...assertedAbsent.keys()].filter((id) => !lookedUp.has(id))

    expect(
      unused,
      'nothing looks these ids up any more — drop them from assertedAbsent',
    ).toEqual([])
  })

  it('backs every registered interpolated lookup with a live interpolation', () => {
    const unbacked = interpolatedLookups.filter((id) => !interpolationOf(id, frontend))

    expect(
      unbacked,
      'the interpolation that produced these ids is gone, or its defining file no longer names the key — restore it, or repoint the locator in test-automation/',
    ).toEqual([])
  })

  it('still looks up every registered interpolated lookup', () => {
    const lookedUp = new Set(e2e.ids.map(({ id }) => id))
    const unused = interpolatedLookups.filter((id) => !lookedUp.has(id))

    expect(
      unused,
      'nothing looks these ids up any more — drop them from interpolatedLookups',
    ).toEqual([])
  })

  it('backs every enumerated interpolation with its live template', () => {
    const dead = enumeratedInterpolations
      .filter((entry) => !isTemplateLive(entry, frontend))
      .map(({ template, file }) => `${template} (${file})`)

    expect(
      dead,
      'the file no longer renders this interpolation — restore it, or repoint the entry and the locators in test-automation/',
    ).toEqual([])
  })

  it('still looks up an id of every enumerated interpolation', () => {
    const unused = enumeratedInterpolations
      .filter((entry) => !e2e.ids.some(({ id }) => enumeratedInterpolationOf(id, [entry])))
      .map(({ template }) => template)

    expect(
      unused,
      'nothing looks these ids up any more — drop them from enumeratedInterpolations',
    ).toEqual([])
  })

  it('reaches the lookups outside drivers/pages', () => {
    // The scan used to stop at drivers/pages/, so every id a test helper looked
    // up sat outside the contract. Naming the ids, not just counting them,
    // means widening the scan cannot silently narrow again.
    const helper =
      'tests/00_testAutomation/01_testSupport/infrastructure/testHelpers/applicantJourney.testHelper.ts'
    const found = [...new Set(e2e.ids.filter(({ file }) => file === helper).map(({ id }) => id))]

    expect(
      found.sort(),
      'the helper lookups are outside the scan again — check the e2e directory layout',
    ).toEqual([
      'activity-event',
      'activity-row',
      'approve-blocked',
      'decision-check',
      'decision-row',
      'details-ref',
      'system-activity-actor',
      'system-activity-dialog',
      'system-activity-entry',
      'system-row',
      'system-row-activity',
      'systems-status-filter',
    ])
  })

  it('matches every prefix selector against something the SPA renders', () => {
    const orphans = e2e.prefixLookups
      .filter(({ id }) => !isPrefixDefined(id, frontend))
      .filter(({ id }) => !pendingPrefixHandover.has(id))
      .map(describeId)

    expect(
      orphans,
      'these [data-testid^="…"] selectors can match nothing the SPA renders — restore the ids, or repoint the selector in test-automation/',
    ).toEqual([])
  })

  it('still needs every pending prefix handover, so the list cannot rot', () => {
    const resolved = [...pendingPrefixHandover.keys()].filter((prefix) =>
      isPrefixDefined(prefix, frontend),
    )

    expect(
      resolved,
      'these prefixes are rendered again — drop them from pendingPrefixHandover',
    ).toEqual([])
  })

  it('still looks up every pending prefix handover', () => {
    const lookedUp = new Set(e2e.prefixLookups.map(({ id }) => id))
    const unused = [...pendingPrefixHandover.keys()].filter((prefix) => !lookedUp.has(prefix))

    expect(
      unused,
      'no selector matches on these prefixes any more — drop them from pendingPrefixHandover',
    ).toEqual([])
  })

  it('reports the lookups it cannot check, and how many there are', () => {
    // Not a failure: an id built at run time is unknowable from source text.
    // Asserting the sets keeps every blind spot small and visible rather than
    // letting one grow into a silent hole in the check.
    const templates = [...new Set(e2e.skippedTemplates.map(describeId))].sort()

    expect(
      templates,
      'a templated getByTestId() cannot be checked from source — add it here to accept the blind spot, or use a literal locator',
    ).toEqual([
      'decision-menu-toggle-${overrideDecisionId} (tests/00_testAutomation/01_testSupport/infrastructure/testHelpers/applicantJourney.testHelper.ts)',
      'decision-override-confirm-${overrideDecisionId} (tests/00_testAutomation/01_testSupport/infrastructure/testHelpers/applicantJourney.testHelper.ts)',
      'decision-override-reason-${overrideDecisionId} (tests/00_testAutomation/01_testSupport/infrastructure/testHelpers/applicantJourney.testHelper.ts)',
      'decision-status-pill-${overrideDecisionId} (tests/00_testAutomation/01_testSupport/infrastructure/testHelpers/applicantJourney.testHelper.ts)',
      'decision-view-evidence-${decisionId} (drivers/pages/portalAdmin.locators.ts)',
      'decision-yes-${overrideDecisionId} (tests/00_testAutomation/01_testSupport/infrastructure/testHelpers/applicantJourney.testHelper.ts)',
      'detail-${key} (drivers/pages/applicantPortal.locators.ts)',
      'document-view-${evidenceId} (tests/00_testAutomation/stories/COMP-18/identityEvidence.helper.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'document-view-${evidence[0].id} (tests/00_testAutomation/stories/COMP-16/comp16EHerkenningAuthority.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'document-view-${id} (tests/00_testAutomation/stories/COMP-18/comp18EvidenceDocuments.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'document-view-${older.id} (tests/00_testAutomation/stories/COMP-18/comp18EvidenceDocuments.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'document-view-${rejected.id} (tests/00_testAutomation/stories/COMP-18/comp18EvidenceDocuments.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'error-${field} (tests/00_testAutomation/stories/COMP-15/comp15Registration.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'error-${field} (tests/00_testAutomation/stories/COMP-24/comp24AdminIntake.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'evidence-${verdict}-${evidenceId} (tests/00_testAutomation/stories/COMP-18/identityEvidence.helper.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'evidence-approve-${id} (tests/00_testAutomation/stories/COMP-18/comp18EvidenceDocuments.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'evidence-expire-${id} (tests/00_testAutomation/stories/COMP-18/comp18EvidenceDocuments.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'evidence-reject-${id} (tests/00_testAutomation/stories/COMP-18/comp18EvidenceDocuments.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'field-${name} (drivers/pages/publicRegistration.locators.ts)',
      'kpi-tile-${key} (tests/00_testAutomation/stories/COMP-21/02_reviewQueue.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'modal-check-status-${checkId} (drivers/pages/portalAdmin.locators.ts)',
      'modal-judgement-approve-${checkId} (drivers/pages/portalAdmin.locators.ts)',
      'modal-judgement-rationale-${checkId} (drivers/pages/portalAdmin.locators.ts)',
      'modal-judgement-recorded-${checkId} (drivers/pages/portalAdmin.locators.ts)',
      'modal-verdict-${verdict}-confirm-${checkId} (drivers/pages/portalAdmin.locators.ts)',
      'modal-verdict-${verdict}-reason-${checkId} (drivers/pages/portalAdmin.locators.ts)',
      'modal-verdict-approve-${checkId} (drivers/pages/portalAdmin.locators.ts)',
      'participant-detail-panel-${name} (tests/00_testAutomation/stories/COMP-30/participantLifecycle.helper.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'participant-detail-tab-${name} (tests/00_testAutomation/stories/COMP-30/participantLifecycle.helper.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'participant-panel-${name} (drivers/pages/participantProfile.locators.ts)',
      'participant-tab-${name} (drivers/pages/participantProfile.locators.ts)',
      'required-${field} (tests/00_testAutomation/stories/COMP-15/comp15Registration.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'summary-${emptyField} (tests/00_testAutomation/stories/COMP-15/comp15Registration.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'summary-${field} (tests/00_testAutomation/stories/COMP-15/comp15Registration.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'tab-${tab} (tests/00_testAutomation/stories/COMP-21/02_reviewQueue.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
      'tab-count-${tab} (tests/00_testAutomation/stories/COMP-21/02_reviewQueue.test.ts)', // ticket-tag-ok: a verbatim test-automation/ path
    ])
    expect(
      pendingHandover.size,
      'the pending-handover list shrinks as getters are repointed. It grows for exactly two reasons: '
        + 'an id whose control the design ships nowhere, leaving nothing in the SPA to restore; or a '
        + 'rename whose page object this repo does not own, where the entry must name the id that '
        + 'replaced it so its owner knows what to repoint to. A rename whose own side we can fix '
        + 'belongs in the SPA, not here',
    ).toBe(0)
    expect(
      pendingPrefixHandover.size,
      'the pending-prefix list only shrinks — a NEW unrenderable prefix selector belongs in the SPA or the helper, not here',
    ).toBe(0)
    expect(
      interpolatedLookups.length,
      'each registered interpolated lookup is a narrowed check, not a free pass — prefer a literal data-testid',
    ).toBe(11)
  })
})
