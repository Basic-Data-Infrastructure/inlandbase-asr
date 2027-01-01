import { describe, expect, it } from "vitest";

import type { AttestationRead, CheckResult, Evidence } from "@/data";
import { failedCheckReason, resolveCheckEvidence, resolveDecisionEvidence } from "@/lib/checkEvidence";
import * as wire from "@/data/mock/wire";

function check(partial: Partial<CheckResult>): CheckResult {
  return wire.checkResult({
    checkId: "some.check",
    outcome: "SATISFIED",
    submitObs: "ADVISORY",
    acceptObs: "ADVISORY",
    defaultMessage: "Some check",
    ...partial,
  });
}

/** One attestation a check read, naming its evidence row by `evidenceId`. */
function read(evidenceId: string, evidenceType: string): AttestationRead {
  return {
    attestationId: `att-${evidenceId}`,
    evidenceId,
    evidenceType,
    attestationType: "identity",
    support: "AwaitingJudgement",
  };
}

function evidence(partial: Partial<Evidence>): Evidence {
  return wire.evidence({
    id: "ev-1",
    type: "eherkenning.stepup",
    validationStatus: "Approved",
    source: "Automatic",
    createdAt: "2026-07-01T09:00:00Z",
    ...partial,
  });
}

describe("resolveCheckEvidence", () => {
  it("resolves only the evidence rows the check's own attestations name", () => {
    const target = check({ evidence: [read("ev-1", "eherkenning.stepup")] });
    const pool = [evidence({ id: "ev-1" }), evidence({ id: "ev-2" })];

    const resolved = resolveCheckEvidence(target, pool);

    expect(resolved.evidenceRows).toHaveLength(1);
    expect(resolved.evidenceRows[0]?.evidence.id).toBe("ev-1");
  });

  it("joins on the attestation's evidenceId, never on its own attestationId", () => {
    const target = check({ evidence: [read("ev-1", "TermsAndConditionsSignature")] });
    const pool = [evidence({ id: "att-ev-1" }), evidence({ id: "ev-1", type: "TermsAndConditionsSignature" })];

    const resolved = resolveCheckEvidence(target, pool);

    expect(resolved.evidenceRows.map((row) => row.evidence.id)).toEqual(["ev-1"]);
  });

  it("flattens an evidence row's details to field/value pairs, dropping empty values", () => {
    const target = check({ evidence: [read("ev-1", "eherkenning.stepup")] });
    const pool = [
      evidence({
        id: "ev-1",
        details: { assuranceLevel: "substantial", note: "", skipped: null, kvkNumber: "12345678" },
      }),
    ];

    const resolved = resolveCheckEvidence(target, pool);

    expect(resolved.evidenceRows[0]?.fields).toEqual([
      { field: "assuranceLevel", value: "substantial" },
      { field: "kvkNumber", value: "12345678" },
    ]);
  });

  it("resolves to no evidence row for a check that read no attestations", () => {
    const target = check({ evidence: [] });
    const pool = [evidence({ id: "ev-1" })];

    const resolved = resolveCheckEvidence(target, pool);

    expect(resolved.evidenceRows).toEqual([]);
  });

  it("resolves to no evidence row when the pool does not (yet) carry the named id", () => {
    const target = check({ evidence: [read("ev-missing", "document")] });

    const resolved = resolveCheckEvidence(target, []);

    expect(resolved.evidenceRows).toEqual([]);
  });

  it("never pools two checks' evidence together: each keeps only its own rows", () => {
    const checkA = check({ checkId: "a", evidence: [read("ev-1", "document")] });
    const checkB = check({ checkId: "b", evidence: [read("ev-2", "document")] });
    const pool = [evidence({ id: "ev-1" }), evidence({ id: "ev-2" })];

    const resolved = resolveDecisionEvidence([checkA, checkB], pool);

    expect(resolved[0]?.evidenceRows.map((row) => row.evidence.id)).toEqual(["ev-1"]);
    expect(resolved[1]?.evidenceRows.map((row) => row.evidence.id)).toEqual(["ev-2"]);
  });
});

describe("failedCheckReason", () => {
  const messages: Record<string, string> = { "evidence.reasonCode.NotFoundInRegister": "Niet gevonden in het register" };
  const t = (key: string) => messages[key] ?? key;
  const te = (key: string) => key in messages;
  const registerExtract = (partial: Partial<Evidence>) =>
    evidence({ id: "ev-1", type: "RegisterExtract", validationStatus: "Rejected", ...partial });

  it("names a failed check's evidence reason in the reader's language, not the register's English text", () => {
    const failed = check({ outcome: "FAILED", evidence: [read("ev-1", "RegisterExtract")] });
    const pool = [registerExtract({ reason: "Not found in the register", reasonCode: "NotFoundInRegister" })];

    expect(failedCheckReason(t, te, failed, pool)).toBe("Niet gevonden in het register");
  });

  it("falls back to the evidence's readable reason for a code this portal does not know", () => {
    const failed = check({ outcome: "FAILED", evidence: [read("ev-1", "RegisterExtract")] });
    const pool = [registerExtract({ reason: "Register says no", reasonCode: "SomeNewCode" })];

    expect(failedCheckReason(t, te, failed, pool)).toBe("Register says no");
  });

  it("states each distinct reason once", () => {
    const failed = check({
      outcome: "FAILED",
      evidence: [read("ev-1", "RegisterExtract"), read("ev-2", "RegisterExtract")],
    });
    const pool = [
      registerExtract({ id: "ev-1", reasonCode: "NotFoundInRegister" }),
      registerExtract({ id: "ev-2", reasonCode: "NotFoundInRegister" }),
    ];

    expect(failedCheckReason(t, te, failed, pool)).toBe("Niet gevonden in het register");
  });

  it("says nothing for a check that did not fail, even when its evidence carries a reason", () => {
    const pending = check({ outcome: "PENDING", evidence: [read("ev-1", "RegisterExtract")] });
    const pool = [registerExtract({ reasonCode: "NotFoundInRegister" })];

    expect(failedCheckReason(t, te, pending, pool)).toBeUndefined();
  });

  it("says nothing for a failed check whose evidence records no reason", () => {
    const failed = check({ outcome: "FAILED", evidence: [read("ev-1", "RegisterExtract")] });

    expect(failedCheckReason(t, te, failed, [registerExtract({})])).toBeUndefined();
  });
});
