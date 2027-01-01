import { describe, expect, it } from "vitest";

import type { CheckResult } from "@/data";
import {
  ADMIN_CHECK_ORDER,
  approvalBlocks,
  isAdminDecidable,
  isApprovalBlocked,
  isEnforcedAtSubmission,
  isNotGood,
  isRed,
  needsOverrideConfirmation,
  orderDecisionChecks,
  overridableApprovalBlocks,
  redChecks,
  unoverridableApprovalBlocks,
  visibleDecisionChecks,
} from "@/lib/checkSeverityRules";
import * as wire from "@/data/mock/wire";

function check(partial: Partial<CheckResult>): CheckResult {
  return wire.checkResult({
    checkId: "some.check",
    outcome: "FAILED",
    submitObs: "ADVISORY",
    acceptObs: "BLOCKS_TECHNICAL",
    defaultMessage: "Some check failed",
    ...partial,
  });
}

/**
 * asr-service reports an `acceptObs = BLOCKS` check as overridable exactly
 * when the resolved country's ceiling admits it (ADR-00024), so a fixture
 * that omits the flag would not be a payload the service can produce for such
 * a country.
 */
function overridable(partial: Partial<CheckResult>): CheckResult {
  return check({
    acceptObs: "BLOCKS",
    overridableAtApproval: true,
    ...partial,
  });
}

// The one rule every call site shares: the approve gate, the red
// rule, the Decision panel's overridden-decision list and the mock data source
// all read a check's outcome through this predicate, so pinning it here pins all
// four at once.
describe("isNotGood", () => {
  it("treats SATISFIED and NOT_APPLICABLE as good — nothing stands against the applicant", () => {
    expect(isNotGood(check({ outcome: "SATISFIED" }))).toBe(false);
    expect(isNotGood(check({ outcome: "NOT_APPLICABLE" }))).toBe(false);
  });

  it("treats every other outcome as not good", () => {
    const outcomes = [
      "PENDING",
      "AWAITING_JUDGEMENT",
      "MISSING",
      "FAILED",
    ] as const;

    for (const outcome of outcomes) {
      expect(isNotGood(check({ outcome }))).toBe(true);
    }
  });

  it("reads the outcome alone — severity never enters into it", () => {
    const severities = ["ADVISORY", "BLOCKS", "BLOCKS_TECHNICAL"] as const;

    for (const acceptObs of severities) {
      expect(isNotGood(check({ acceptObs, outcome: "FAILED" }))).toBe(true);
      expect(isNotGood(check({ acceptObs, outcome: "SATISFIED" }))).toBe(
        false,
      );
    }
  });
});

// Mirrors asr-service's Evaluation.blocksApproval: not good, acceptObs above
// ADVISORY. Pinned separately from the two partitions below because both are
// filters of it.
describe("approvalBlocks", () => {
  it("collects a not-good check at every acceptObs but ADVISORY", () => {
    const severities = ["BLOCKS", "BLOCKS_TECHNICAL"] as const;

    for (const acceptObs of severities) {
      expect(approvalBlocks([check({ acceptObs })])).toHaveLength(1);
    }
    expect(approvalBlocks([check({ acceptObs: "ADVISORY" })])).toEqual([]);
  });

  it("ignores a good check whatever its acceptObs — SATISFIED or NOT_APPLICABLE clears it", () => {
    expect(approvalBlocks([check({ outcome: "SATISFIED" })])).toEqual([]);
    expect(approvalBlocks([check({ outcome: "NOT_APPLICABLE" })])).toEqual([]);
  });

  it("returns every offending check, in payload order, so a banner can name them all", () => {
    const first = check({ checkId: "a.first" });
    const second = check({ checkId: "b.second" });

    expect(
      approvalBlocks([first, check({ acceptObs: "ADVISORY" }), second]),
    ).toEqual([first, second]);
  });

  it("is empty for no checks at all", () => {
    expect(approvalBlocks([])).toEqual([]);
  });
});

describe("unoverridableApprovalBlocks", () => {
  it("collects a not-good technical check — no override has ever cleared that severity", () => {
    const failing = check({
      checkId: "identifier.available",
      outcome: "FAILED",
    });

    expect(unoverridableApprovalBlocks([failing])).toEqual([failing]);
    expect(isApprovalBlocked([failing])).toBe(true);
  });

  it("collects a technical check whatever its not-good outcome is", () => {
    const outcomes = [
      "FAILED",
      "MISSING",
      "PENDING",
      "AWAITING_JUDGEMENT",
    ] as const;

    for (const outcome of outcomes) {
      expect(unoverridableApprovalBlocks([check({ outcome })])).toHaveLength(
        1,
      );
    }
  });

  it("ignores a technical check that is good, and ADVISORY, which never gates", () => {
    expect(
      unoverridableApprovalBlocks([check({ outcome: "SATISFIED" })]),
    ).toEqual([]);
    expect(
      unoverridableApprovalBlocks([check({ acceptObs: "ADVISORY" })]),
    ).toEqual([]);
    expect(isApprovalBlocked([check({ outcome: "SATISFIED" })])).toBe(false);
  });

  it("ignores an overridable block — that one is the admin's to waive", () => {
    expect(unoverridableApprovalBlocks([overridable({})])).toEqual([]);
    expect(isApprovalBlocked([overridable({})])).toBe(false);
  });

  it("collects a plain submitObs=BLOCKS check: the service gates approval on it too", () => {
    const submitBlock = check({
      checkId: "terms.signed",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS",
      outcome: "MISSING",
    });

    expect(unoverridableApprovalBlocks([submitBlock])).toEqual([submitBlock]);
  });

  it("ignores a submitObs=BLOCKS check whose acceptObs the service still reports overridable (ADR-00024)", () => {
    const stillOverridable = check({
      checkId: "terms.signed",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS",
      outcome: "MISSING",
      overridableAtApproval: true,
    });

    expect(unoverridableApprovalBlocks([stillOverridable])).toEqual([]);
    expect(overridableApprovalBlocks([stillOverridable])).toEqual([
      stillOverridable,
    ]);
  });

  it("keys off the reported flag, so any future non-technical hard check blocks the same way", () => {
    const nonTechnical = check({
      checkId: "sanctions.clear",
      outcome: "FAILED",
      acceptObs: "BLOCKS_TECHNICAL",
      defaultMessage: "The organisation appears on a sanctions list",
    });

    expect(unoverridableApprovalBlocks([nonTechnical])).toEqual([
      nonTechnical,
    ]);
  });
});

describe("overridableApprovalBlocks", () => {
  it("collects a not-good block the service reports as overridable", () => {
    const waivable = overridable({ checkId: "identifier.verified" });

    expect(overridableApprovalBlocks([waivable])).toEqual([waivable]);
  });

  it("ignores a good check, however overridable — there is nothing to waive", () => {
    expect(
      overridableApprovalBlocks([overridable({ outcome: "SATISFIED" })]),
    ).toEqual([]);
  });

  it("ignores an ADVISORY check even when flagged: it never gated approval to begin with", () => {
    expect(
      overridableApprovalBlocks([
        check({ acceptObs: "ADVISORY", overridableAtApproval: true }),
      ]),
    ).toEqual([]);
  });

  it("needs the flag at acceptObs=BLOCKS — the ceiling decides, not the severity alone", () => {
    const noFlag = check({ acceptObs: "BLOCKS" });

    expect(overridableApprovalBlocks([noFlag])).toEqual([]);
    expect(unoverridableApprovalBlocks([noFlag])).toEqual([noFlag]);
  });

  it("is never overridable at BLOCKS_TECHNICAL, whatever the flag says", () => {
    expect(
      overridableApprovalBlocks([
        check({ acceptObs: "BLOCKS_TECHNICAL", overridableAtApproval: true }),
      ]),
    ).toEqual([]);
  });

  it("partitions approvalBlocks exactly — every block is on one side or the other", () => {
    const checks = [
      check({ checkId: "technical", acceptObs: "BLOCKS_TECHNICAL" }),
      overridable({ checkId: "waivable" }),
      check({
        checkId: "submit",
        submitObs: "BLOCKS",
        acceptObs: "BLOCKS_TECHNICAL",
      }),
      check({ checkId: "advisory", acceptObs: "ADVISORY" }),
      check({ checkId: "good", outcome: "SATISFIED" }),
    ];

    expect([
      ...overridableApprovalBlocks(checks),
      ...unoverridableApprovalBlocks(checks),
    ]).toHaveLength(approvalBlocks(checks).length);
  });
});

// Lives with the red rule itself: the per-decision light is the backend's own
// suggestedRollup, but the Yes-answer red warning needs this predicate.
describe("redChecks", () => {
  it("names exactly the checks isRed is true because of", () => {
    const technicalBlock = check({
      checkId: "identifier.available",
      acceptObs: "BLOCKS_TECHNICAL",
      outcome: "FAILED",
    });
    const submitBlock = check({
      checkId: "terms.signed",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS",
      outcome: "MISSING",
    });
    const waivable = overridable({ checkId: "identifier.verified" });

    expect(redChecks([technicalBlock, waivable, submitBlock])).toEqual([
      technicalBlock,
      submitBlock,
    ]);
    expect(isRed([technicalBlock, waivable, submitBlock])).toBe(true);
  });

  it("is empty when nothing is red: a good technical check, an overridable block, an advisory failure", () => {
    const checks = [
      check({ acceptObs: "BLOCKS_TECHNICAL", outcome: "SATISFIED" }),
      overridable({}),
      check({ acceptObs: "ADVISORY", outcome: "FAILED" }),
    ];

    expect(redChecks(checks)).toEqual([]);
    expect(isRed(checks)).toBe(false);
  });

  it("leaves the signing-authority shape — two ADVISORY AWAITING_JUDGEMENT checks — alone: never red", () => {
    const signing = [
      check({
        checkId: "terms.signed",
        acceptObs: "ADVISORY",
        outcome: "AWAITING_JUDGEMENT",
      }),
      check({
        checkId: "terms.signatory-authorized",
        acceptObs: "ADVISORY",
        outcome: "AWAITING_JUDGEMENT",
      }),
    ];

    expect(isRed(signing)).toBe(false);
  });

  it("stays red for a submitObs=BLOCKS check the admin may nonetheless waive at Accept", () => {
    const stillOverridable = check({
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS",
      outcome: "MISSING",
      overridableAtApproval: true,
    });

    expect(redChecks([stillOverridable])).toEqual([stillOverridable]);
    expect(unoverridableApprovalBlocks([stillOverridable])).toEqual([]);
  });
});

// The "are you sure?" escalation needs no new field (ADR-00024): every check
// the admin can override is, by construction, one whose acceptObs is BLOCKS.
describe("needsOverrideConfirmation", () => {
  it("fires exactly for acceptObs=BLOCKS", () => {
    expect(needsOverrideConfirmation(overridable({}))).toBe(true);
  });

  it("never fires for BLOCKS_TECHNICAL — that check can never be overridden at all", () => {
    expect(
      needsOverrideConfirmation(check({ acceptObs: "BLOCKS_TECHNICAL" })),
    ).toBe(false);
  });

  it("never fires for ADVISORY — that check never blocks in the first place", () => {
    expect(needsOverrideConfirmation(check({ acceptObs: "ADVISORY" }))).toBe(
      false,
    );
  });
});

describe("isEnforcedAtSubmission", () => {
  it("is true for submitObs BLOCKS and BLOCKS_TECHNICAL", () => {
    expect(isEnforcedAtSubmission(check({ submitObs: "BLOCKS" }))).toBe(true);
    expect(isEnforcedAtSubmission(check({ submitObs: "BLOCKS_TECHNICAL" }))).toBe(true);
  });

  it("is false for submitObs ADVISORY", () => {
    expect(isEnforcedAtSubmission(check({ submitObs: "ADVISORY" }))).toBe(false);
  });
});

describe("orderDecisionChecks", () => {
  it("defines the eight canonical check IDs in order", () => {
    expect(ADMIN_CHECK_ORDER).toEqual([
      "identifier.available",
      "register.entry-present",
      "register.active",
      "register.name-match",
      "identifier.euid.verified",
      "identifier.lei.verified",
      "register.no-blocked-writes",
      "identifier.vat-valid",
    ]);
  });

  it("sorts the prioritized checks in exact specified order, followed by remaining checks stably", () => {
    const check1 = check({
      checkId: "identifier.available",
      defaultMessage: "This company is not yet a participant",
    });
    const check2 = check({
      checkId: "register.entry-present",
      defaultMessage: "Company entry is present in the business register",
    });
    const check3 = check({
      checkId: "register.active",
      defaultMessage: "Company is active in the business register",
    });
    const check4 = check({
      checkId: "register.name-match",
      defaultMessage: "Company name matches the register",
    });
    const check5 = check({
      checkId: "identifier.euid.verified",
      defaultMessage: "EUID is verified",
    });
    const check6 = check({
      checkId: "identifier.lei.verified",
      defaultMessage: "LEI is verified",
    });
    const check7 = check({
      checkId: "register.no-blocked-writes",
      defaultMessage: "No conflicts found during enrichment",
    });
    const check8 = check({
      checkId: "identifier.vat-valid",
      defaultMessage: "VAT number is valid",
    });
    const remainingA = check({
      checkId: "identifier.alias-scheme",
      defaultMessage: "Valid registration number for the intake country",
    });
    const remainingB = check({
      checkId: "identifier.verified",
      defaultMessage: "Registration number is verified",
    });

    // Provide them in scrambled order
    const input = [remainingA, check8, check5, check3, remainingB, check1, check7, check4, check6, check2];
    const expected = [check1, check2, check3, check4, check5, check6, check7, check8, remainingA, remainingB];

    expect(orderDecisionChecks(input)).toEqual(expected);
  });

  it("recognizes prioritized checks by checkId, messageKey, or defaultMessage", () => {
    const byMessageKey = check({
      checkId: "custom.id",
      messageKey: "onboarding.evaluation.identifier.available",
    });
    const byDefaultMessage = check({
      checkId: "other.id",
      defaultMessage: "Company entry is present in the business register",
    });
    const unprioritized = check({ checkId: "unprioritized" });

    expect(orderDecisionChecks([unprioritized, byDefaultMessage, byMessageKey])).toEqual([
      byMessageKey,
      byDefaultMessage,
      unprioritized,
    ]);
  });
});

describe("visibleDecisionChecks", () => {
  it("hides a satisfied identifier.alias-scheme at submitObs BLOCKS", () => {
    const alias = check({
      checkId: "identifier.alias-scheme",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS_TECHNICAL",
      outcome: "SATISFIED",
    });
    expect(visibleDecisionChecks([alias])).toEqual([]);
  });

  it("shows identifier.alias-scheme when the approve-blocked banner names it", () => {
    const alias = check({
      checkId: "identifier.alias-scheme",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS_TECHNICAL",
      outcome: "MISSING",
    });
    expect(visibleDecisionChecks([alias])).toEqual([alias]);
  });

  it("filters out checks enforced at submission time and orders visible checks", () => {
    // Resolved (SATISFIED), so neither is also an unoverridable approval blocker — this fixture isolates the
    // submission-enforcement filter from the banner-reconciliation behaviour covered by the tests below.
    const submitBlocks = check({
      checkId: "address.line1-present",
      submitObs: "BLOCKS",
      outcome: "SATISFIED",
    });
    const submitBlocksTech = check({
      checkId: "identifier.present",
      submitObs: "BLOCKS_TECHNICAL",
      outcome: "SATISFIED",
    });
    const check1 = check({
      checkId: "identifier.available",
      submitObs: "ADVISORY",
      defaultMessage: "This company is not yet a participant",
    });
    const check2 = check({
      checkId: "register.entry-present",
      submitObs: "ADVISORY",
      defaultMessage: "Company entry is present in the business register",
    });
    const remaining = check({
      checkId: "identifier.alias-scheme",
      submitObs: "ADVISORY",
    });

    expect(
      visibleDecisionChecks([submitBlocks, remaining, check2, submitBlocksTech, check1]),
    ).toEqual([check1, check2, remaining]);
  });

  it("keeps a submit-enforced BLOCKS-tier check visible when it is also an unoverridable approval blocker", () => {
    // terms.signed's own shape (ADR-00024): dual-registered at BLOCKS on both axes, so it can still
    // be the reason approval is blocked even though it is enforced at submission too.
    const dualRegistered = check({
      checkId: "terms.signed",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS",
      outcome: "MISSING",
    });

    expect(visibleDecisionChecks([dualRegistered])).toEqual([dualRegistered]);
  });

  it("still hides a submit-enforced BLOCKS-tier check once it stops blocking approval (overridden or resolved)", () => {
    const overriddenElsewhere = check({
      checkId: "terms.signed",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS",
      outcome: "MISSING",
      overridableAtApproval: true,
    });

    expect(visibleDecisionChecks([overriddenElsewhere])).toEqual([]);
  });

  it("keeps a submit-enforced BLOCKS_TECHNICAL check visible when it stands against approval — the banner names it, so it must be reachable", () => {
    // BLOCKS_TECHNICAL is an absolute floor no ceiling ever admits (see isOverridableAtApproval), so it always
    // lands in unoverridableApprovalBlocks and the approve-blocked banner always names it — visibleDecisionChecks
    // must keep it reachable on that same predicate, with no special case for the acceptObs tier.
    const technicalBlock = check({
      checkId: "identifier.present",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS_TECHNICAL",
      outcome: "MISSING",
    });

    expect(visibleDecisionChecks([technicalBlock])).toEqual([technicalBlock]);
  });

  it("still hides a submit-enforced BLOCKS_TECHNICAL check once it stops being not-good", () => {
    const resolved = check({
      checkId: "identifier.present",
      submitObs: "BLOCKS",
      acceptObs: "BLOCKS_TECHNICAL",
      outcome: "SATISFIED",
    });

    expect(visibleDecisionChecks([resolved])).toEqual([]);
  });
});

// The evidence modal offers a judgement form only for the checks the register
// cannot decide itself. Of the two paths to signing authority, the mandate path
// is one of them; the eHerkenning path is computed from the login and never
// takes a judgement.
describe("isAdminDecidable", () => {
  it("is true for the mandate path of signing authority — the administrator decides whether the mandate authorises the signer", () => {
    expect(
      isAdminDecidable(check({ checkId: "terms.signatory-authorized.mandate" })),
    ).toBe(true);
  });

  it("is false for the eHerkenning path of signing authority — the login decides it, not the administrator", () => {
    expect(
      isAdminDecidable(
        check({ checkId: "terms.signatory-authorized.eherkenning" }),
      ),
    ).toBe(false);
  });

  it("is false for a register-computed check", () => {
    expect(isAdminDecidable(check({ checkId: "register.active" }))).toBe(false);
  });
});
