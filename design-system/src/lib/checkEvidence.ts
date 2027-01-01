/**
 * Joins a check's own {@link CheckResult.evidence} (the `AttestationRead[]`
 * it read, each naming its evidence by `evidenceId`) to the populated
 * {@link Evidence} rows the read-one
 * projection carries: `identifiers[].evidences` and
 * `termsAndConditionsSigned.evidences`. The evidence modal reads this rather
 * than the raw checks so a check's evidence renders under that check's own
 * row, never pooled at the decision level.
 */
import type { CheckResult, Evidence } from "@/data";
import { actorNaming, type ActorRef } from "@/lib/actorLabel";
import { evidenceDetailActor, evidenceReasonLabel, isActorIdEcho, type Translate } from "@/lib/evidenceVocabulary";

/** One rendered field/value pair from an evidence row's own `details`. */
export interface EvidenceFieldValue {
  readonly field: string;
  readonly value: string;
  /** Set when the field names an actor: the field then reads as the actor's name or resolution, never `value`. */
  readonly actor?: ActorRef;
}

/** One evidence row resolved for a check, with its details flattened to renderable pairs. */
export interface ResolvedEvidenceRow {
  readonly evidence: Evidence;
  readonly fields: readonly EvidenceFieldValue[];
}

/** One check with its own resolved evidence rows — empty when the check carries none. */
export interface ResolvedCheckEvidence {
  readonly check: CheckResult;
  readonly evidenceRows: readonly ResolvedEvidenceRow[];
}

/**
 * Every field/value pair on an evidence row's `details`, in insertion order,
 * dropping null/undefined/empty-string values so a sparse payload does not
 * render a wall of blank rows. `details` itself is an open map on the wire
 * (`additionalProperties: {}`), so nothing here can name its keys ahead of
 * time: an actor is recognised by its `{id, name, resolution}` shape, kept only
 * when it can be named (never an empty "Judged by:" row), and an id an actor
 * already carries is not listed again as a field of its own.
 */
function fieldValuePairs(evidence: Evidence): EvidenceFieldValue[] {
  const details = evidence.details as Record<string, unknown> | undefined;
  if (!details) return [];
  return Object.entries(details)
    .filter(([field]) => !isActorIdEcho(details, field))
    .flatMap(([field, value]): EvidenceFieldValue[] => {
      const actor = evidenceDetailActor(value);
      if (actor) return actorNaming(actor) ? [{ field, value: "", actor }] : [];
      return value === null || value === undefined || value === "" ? [] : [{ field, value: String(value) }];
    });
}

/**
 * Resolves one check's own evidence rows out of the request-wide `evidencePool`
 * (the populated `identifiers[].evidences` + `termsAndConditionsSigned.evidences`
 * union RequestDetailsView already builds as `documents`). A check naming an id
 * the pool does not carry resolves to no row for that id — never a crash — since
 * the two payloads (evaluation, read-one) are read independently and one may
 * lag the other by a beat.
 */
export function resolveCheckEvidence(check: CheckResult, evidencePool: readonly Evidence[]): ResolvedCheckEvidence {
  const wantedIds = new Set(
    (check.evidence ?? []).map((read) => read.evidenceId).filter((id): id is string => !!id),
  );
  const evidenceRows = evidencePool
    .filter((evidence) => evidence.id && wantedIds.has(evidence.id))
    .map((evidence) => ({ evidence, fields: fieldValuePairs(evidence) }));
  return { check, evidenceRows };
}

/** {@link resolveCheckEvidence} over a decision's own checks, in the same order. */
export function resolveDecisionEvidence(
  checks: readonly CheckResult[],
  evidencePool: readonly Evidence[],
): ResolvedCheckEvidence[] {
  return checks.map((check) => resolveCheckEvidence(check, evidencePool));
}

/**
 * Why a FAILED check failed, in the reader's language: the reason each of its own
 * evidence rows records — a register extract the register did not find reads
 * "Not found in the register" — stated once each. Undefined when the check did
 * not fail or its evidence records no reason, so the check's own message stands
 * alone.
 */
export function failedCheckReason(
  t: Translate,
  te: (key: string) => boolean,
  check: CheckResult,
  evidencePool: readonly Evidence[],
): string | undefined {
  if (check.outcome !== "FAILED") return undefined;
  const reasons = resolveCheckEvidence(check, evidencePool)
    .evidenceRows.map(({ evidence }) => evidenceReasonLabel(t, te, evidence))
    .filter((reason): reason is string => !!reason);
  return reasons.length > 0 ? [...new Set(reasons)].join("; ") : undefined;
}
