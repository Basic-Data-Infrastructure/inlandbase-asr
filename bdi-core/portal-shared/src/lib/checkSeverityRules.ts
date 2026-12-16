/**
 * The severity rules the admin screens read: the approve gate in its three
 * parts, and the wider *red* rule. All are built on one shared not-good
 * predicate, so "is this check standing against us" has a single definition
 * across the panel, the approve gate and the mock data source.
 *
 * Mirrors the two-axis `Severity` model (ADR-00024, COMP-923): every
 * requirement carries an independent `submitObs` and `acceptObs`. The Submit
 * gate reads `submitObs` alone and is never country-configurable; the Accept
 * gate reads `acceptObs`, and the server-computed `overridableAtApproval`
 * flag on each check already reflects the resolved country's override
 * ceiling, so nothing here needs to know that ceiling itself.
 */
import type { CheckResult } from "../data";

/**
 * Whether a check stands against the applicant: anything but `SATISFIED` or
 * `NOT_APPLICABLE`. The one authoritative reading of a check's outcome — the
 * approve gate, the red rule, the Decision panel's overridden-decision list
 * and the mock data source all read it here rather than restating it.
 */
export function isNotGood(check: CheckResult): boolean {
  return check.outcome !== "SATISFIED" && check.outcome !== "NOT_APPLICABLE";
}

/**
 * Every check standing in the way of approval, before any override: not good,
 * at an `acceptObs` above `ADVISORY`. `ADVISORY` is the only `acceptObs` that
 * never gates, so "above ADVISORY" is simply "not advisory" — which keeps
 * this in step with asr-service's own `Evaluation.blocksApproval` without
 * duplicating the enum's ordering here.
 *
 * The rule reads `acceptObs` and outcome only, so a future check at any
 * blocking `acceptObs` gates approval with no change here.
 */
export function approvalBlocks(checks: CheckResult[]): CheckResult[] {
  return checks.filter(
    (check) => isNotGood(check) && check.acceptObs !== "ADVISORY",
  );
}

/**
 * Whether an admin's approve-time override clears this check: the
 * server-computed `overridableAtApproval` flag, which already reflects the
 * resolved country's override ceiling (`Evaluation.overridableAtApproval`,
 * ADR-00024), defended here by the one invariant that never depends on the
 * server getting it right — `acceptObs = BLOCKS_TECHNICAL` is an absolute
 * floor no ceiling ever admits, so it reads as non-overridable even against a
 * malformed payload that set the flag anyway.
 */
function isOverridableAtApproval(check: CheckResult): boolean {
  return (
    check.overridableAtApproval === true &&
    check.acceptObs !== "BLOCKS_TECHNICAL"
  );
}

/**
 * The standing approval blocks the admin may override at Accept — the ones to
 * offer as a waiver, and the ones the service will honour.
 */
export function overridableApprovalBlocks(
  checks: CheckResult[],
): CheckResult[] {
  return approvalBlocks(checks).filter(isOverridableAtApproval);
}

/**
 * The approval blocks no override clears — the ones that actually disable
 * Approve, however good a reason the admin has.
 *
 * Wider than "`acceptObs` is `BLOCKS_TECHNICAL`" by every check whose
 * `submitObs` already blocks. Those gate approval in the service too, so
 * excluding them here — on the reasoning that submit is already behind us —
 * left the button enabled on a request the service always refuses, and the
 * admin discovered it as a 409 after writing a reason.
 */
export function unoverridableApprovalBlocks(
  checks: CheckResult[],
): CheckResult[] {
  return approvalBlocks(checks).filter(
    (check) => !isOverridableAtApproval(check),
  );
}

/** Whether approval is blocked by something no override can clear. */
export function isApprovalBlocked(checks: CheckResult[]): boolean {
  return unoverridableApprovalBlocks(checks).length > 0;
}

/**
 * The checks in the set that are *red*: not good with `submitObs = BLOCKS` or
 * `acceptObs = BLOCKS_TECHNICAL` — the two severities an override never
 * clears on its own. The single source the Decision panel's Yes-answer
 * warning reads (COMP-529), so the red rule is never reimplemented at a call
 * site.
 *
 * Deliberately keyed off `submitObs`/`acceptObs` rather than
 * `overridableAtApproval`: this warning is about the *evidence* being
 * unsound, not about whether the admin happens to be allowed to wave it
 * through.
 */
export function redChecks(checks: CheckResult[]): CheckResult[] {
  return checks.filter(
    (check) =>
      (check.submitObs === "BLOCKS" ||
        check.acceptObs === "BLOCKS_TECHNICAL") &&
      isNotGood(check),
  );
}

/** Whether some check in the set is red: not good with `submitObs = BLOCKS` or `acceptObs = BLOCKS_TECHNICAL`. */
export function isRed(checks: CheckResult[]): boolean {
  return redChecks(checks).length > 0;
}

/** Whether overriding this check should prompt the admin to confirm first
 * (the "are you sure?" escalation). Every override the admin can make is of
 * an `acceptObs = BLOCKS` check by construction (ADR-00024):
 * `BLOCKS_TECHNICAL` can never be overridden, so it never reaches a
 * confirmation, and `ADVISORY` never blocks, so it never needs one either.
 * This is therefore a constant rule keyed on `acceptObs`, not a per-check flag
 * composed server-side.
 */
export function needsOverrideConfirmation(check: CheckResult): boolean {
  return check.acceptObs === "BLOCKS";
}

/**
 * Whether a check is enforced at submission time (ADR-00024): its `submitObs`
 * is above `ADVISORY` (i.e. `BLOCKS` or `BLOCKS_TECHNICAL`). The Submit gate
 * reads `submitObs` alone and is never country-configurable; an applicant
 * cannot submit a request unless every such check is satisfied.
 */
export function isEnforcedAtSubmission(check: CheckResult): boolean {
  return check.submitObs === "BLOCKS" || check.submitObs === "BLOCKS_TECHNICAL";
}

/**
 * Canonical presentation order for checks in the admin review panel.
 * Checks matching these identifiers/messages appear first in the specified order;
 * any remaining checks follow in their original relative order.
 */
export const ADMIN_CHECK_ORDER: readonly string[] = [
  'identifier.available',
  'register.entry-present',
  'register.active',
  'register.name-match',
  'identifier.euid.verified',
  'identifier.lei.verified',
  'register.no-blocked-writes',
  'identifier.vat-valid',
];

const DEFAULT_MESSAGES_ORDER: readonly string[] = [
  'This company is not yet a participant',
  'Company entry is present in the business register',
  'Company is active in the business register',
  'Company name matches the register',
  'EUID is verified',
  'LEI is verified',
  'No conflicts found during enrichment',
  // The same check's earlier wording, still carried by results stored before it changed.
  'No conflicts with already verified data',
  'VAT number is valid',
];

/**
 * A check's position in `ADMIN_CHECK_ORDER`, or `MAX_SAFE_INTEGER` for one the
 * order does not name. Matched on `checkId` first — the stable contract — then
 * on `messageKey` and the English `defaultMessage` as fallbacks for a payload
 * that predates the current check ids.
 */
export function adminCheckRank(check: CheckResult): number {
  for (let i = 0; i < ADMIN_CHECK_ORDER.length; i++) {
    const id = ADMIN_CHECK_ORDER[i];
    if (check.checkId === id) return i;
    if (check.messageKey === `onboarding.evaluation.${id}`) return i;
    if (check.defaultMessage === DEFAULT_MESSAGES_ORDER[i]) return i;
  }
  if (check.defaultMessage === 'Registration number is available') return 0;
  return Number.MAX_SAFE_INTEGER;
}

/**
 * Sorts checks for presentation in the admin review panel: the checks named in
 * `ADMIN_CHECK_ORDER` first, in that order, then the rest in their original
 * relative order. The sort is stable, so equal ranks keep their input order.
 */
export function orderDecisionChecks(checks: CheckResult[]): CheckResult[] {
  return checks
    .map((check, index) => ({ check, rank: adminCheckRank(check), index }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.index - b.index;
    })
    .map((item) => item.check);
}

/**
 * Returns the checks visible in the admin portal review evidence: checks that
 * are not enforced at submission time, plus any submit-enforced check that is
 * also an unoverridable approval blocker, ordered for presentation in the
 * admin review panel.
 *
 * A submit-enforced check is normally an entry-gate prerequisite — already
 * refused at submit, so restating it in the review panel repeats what the
 * applicant already knows and was hidden here for exactly that reason. But a
 * dual-registered check (ADR-00024) such as `terms.signed` can carry a
 * `BLOCKS`-tier `acceptObs` alongside its `submitObs = BLOCKS`, and some
 * requests reach review anyway with it unresolved (a dev seed, a
 * back-office import). Hiding that check unconditionally left the
 * approve-blocked banner naming a check the admin could never find in the
 * panel — reconciled here by keeping visible exactly the submit-enforced
 * checks that {@link unoverridableApprovalBlocks} would otherwise name
 * nameless, so any future `(BLOCKS, BLOCKS)` check is covered without a
 * further edit here.
 */
export function visibleDecisionChecks(checks: CheckResult[]): CheckResult[] {
  // Every check the approve-blocked banner names must stay reachable here, whatever its `acceptObs` tier
  // (`BLOCKS` or `BLOCKS_TECHNICAL`): the banner is built from `unoverridableApprovalBlocks`, so this set is
  // derived from that same predicate with no further filtering, and any future `(BLOCKS, BLOCKS)` or
  // `(BLOCKS, BLOCKS_TECHNICAL)` dual-registered check is covered without a further edit here.
  const namedByBanner = new Set(
    unoverridableApprovalBlocks(checks).map((check) => check.checkId),
  );
  return orderDecisionChecks(
    checks.filter(
      (check) => !isEnforcedAtSubmission(check) || namedByBanner.has(check.checkId),
    ),
  );
}

/**
 * The check ids the register itself cannot decide — every
 * `OnboardingCheck` wired to the administrator judgement endpoint rather than
 * computed from the request and its evidence. No wire field marks a check
 * this way today: `CheckResultResp` carries no such flag, so the evidence
 * modal's judgement affordance reads this fixed mirror of the backend's own
 * judgement-eligible registry. A check id added to that registry without a
 * matching entry here silently loses its judgement affordance in the admin
 * portal — this list is the one place that drift can happen, and the one
 * place a future wire flag would replace.
 */
export const ADMIN_DECIDABLE_CHECK_IDS: readonly string[] = [
  "register.manual-judgement",
  "terms.signatory-authorized",
  "terms.signatory-authorized.mandate",
];

/** Whether the register cannot decide this check itself — see {@link ADMIN_DECIDABLE_CHECK_IDS}. */
export function isAdminDecidable(check: CheckResult): boolean {
  return !!check.checkId && ADMIN_DECIDABLE_CHECK_IDS.includes(check.checkId);
}
