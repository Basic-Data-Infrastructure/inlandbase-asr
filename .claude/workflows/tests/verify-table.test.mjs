// COMP-861: the per-module rung contract table.
//
// These tests SLICE THE REAL BYTES out of ../AfkBuild.js and evaluate them, so the
// code under test is the code the harness actually runs. An extraction failure is
// loud on purpose: "the region moved" and "the code is wrong" are different
// answers, and relaxing the extractor would hide the first as the second.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE_PATH = fileURLToPath(new URL("../AfkBuild.js", import.meta.url));
const SOURCE = readFileSync(SOURCE_PATH, "utf8");

/** Slices a top-level `const <name> = {` ... `};` literal, brace-matched by column. */
const objectLiteralRegion = name => {
  const lines = SOURCE.split("\n");
  const start = lines.findIndex(l => l.startsWith(`const ${name} = {`));
  if (start < 0) throw new Error(`extraction: no top-level 'const ${name} = {' in ${SOURCE_PATH}`);
  const end = lines.findIndex((l, i) => i > start && l === "};");
  if (end < 0) throw new Error(`extraction: 'const ${name}' is never closed by a column-0 '};'`);
  return lines.slice(start, end + 1).join("\n");
};

/** Slices a single-line top-level `const <name> = ...;` declaration. */
const oneLiner = name => {
  const line = SOURCE.split("\n").find(l => l.startsWith(`const ${name} = `));
  if (!line) throw new Error(`extraction: no single-line 'const ${name} = ' in ${SOURCE_PATH}`);
  return line;
};

const evaluate = (region, expression) => new Function(`${region}\nreturn (${expression});`)();

const PROFILE_DEFAULTS = evaluate(objectLiteralRegion("PROFILE_DEFAULTS"), "PROFILE_DEFAULTS");
const verifyTableFor = evaluate(oneLiner("verifyTableFor"), "verifyTableFor");
const waitBudgetMinutes = evaluate(oneLiner("waitBudgetMinutes"), "waitBudgetMinutes");
const PD = PROFILE_DEFAULTS["cncl-bdi"];
const RUNGS = [ "focused", "fast", "standard", "full" ];

// The one date-carrying shape AC3 asks for: a stale figure must read as a snapshot.
const DATED = /\b20\d\d-\d\d-\d\d\b/;

test("asr-service keeps today's contract verbatim (AC5 regression lock)", () => {
  const t = verifyTableFor(PD, "asr-service");
  assert.equal(t.focused.cmd("CountryTagTest"), "./testing-support/verify focused CountryTagTest");
  assert.equal(t.focused.minutes, .5);
  assert.equal(t.focused.proves, "the named classes only — NOTHING else in this module is verified by this rung");
  assert.equal(t.fast.cmd(), "./testing-support/verify fast");
  assert.equal(t.fast.minutes, 2.1);
  assert.equal(t.fast.proves, "every non-database unit test; NO database, NO browser");
  assert.equal(t.standard.cmd(), "./testing-support/verify standard");
  assert.equal(t.standard.minutes, 8.4);
  assert.equal(t.standard.proves, "unit + database integration; NO browser e2e");
  assert.equal(t.full.cmd(), "./testing-support/verify full");
  assert.equal(t.full.minutes, 12);
  assert.equal(t.full.proves, "everything, including browser e2e and the packaging checks");
  assert.equal(t.standard.duration, "~6.5 min quiet, up to ~8.5 min contended (quiet-measured 06:24 as `./mvnw -B -Pci-skip-browser-e2e verify`, AFK-139)");
});

test("an unnamed or unknown module falls back to the profile's default table", () => {
  assert.equal(verifyTableFor(PD, "asr-service"), PD.verify);
  assert.equal(verifyTableFor(PD, "no-such-module"), PD.verify);
  assert.equal(verifyTableFor(PD, undefined), PD.verify);
  const noModuleTables = { verify: PD.verify };
  assert.equal(verifyTableFor(noModuleTables, "asr-participant-portal"), noModuleTables.verify);
});

test("asr-participant-portal resolves to its own table, not asr-service's (AC1)", () => {
  const t = verifyTableFor(PD, "asr-participant-portal");
  assert.notEqual(t, PD.verify);
  for (const rung of RUNGS) assert.ok(t[rung], `frontend table has no '${rung}' rung`);
  assert.equal(t.focused.cmd("CountryTag"), "./testing-support/verify focused CountryTag");
  assert.equal(t.fast.cmd(), "./testing-support/verify fast");
  assert.equal(t.standard.cmd(), "./testing-support/verify standard");
  assert.equal(t.full.cmd(), "./testing-support/verify full");
});

test("frontend 'proves' names only tiers this module has (AC2)", () => {
  const t = verifyTableFor(PD, "asr-participant-portal");
  for (const rung of RUNGS) {
    assert.doesNotMatch(t[rung].proves, /database/i, `'${rung}' promises a database tier asr-participant-portal does not have`);
  }
  for (const rung of [ "focused", "fast", "standard" ]) {
    assert.match(t[rung].proves, /NO browser e2e/, `'${rung}' must say plainly that it proves no browser e2e`);
  }
  assert.match(t.fast.proves, /eslint/);
  assert.match(t.fast.proves, /vue-tsc/);
  assert.match(t.fast.proves, /vitest/);
  assert.match(t.standard.proves, /vite build/);
  assert.match(t.standard.proves, /spotless/);
  assert.match(t.standard.proves, /surefire/);
  assert.match(t.full.proves, /Quinoa/);
  assert.match(t.full.proves, /failsafe/);
});

test("every frontend duration reads as a dated snapshot, with a positive minutes (AC3)", () => {
  const t = verifyTableFor(PD, "asr-participant-portal");
  for (const rung of RUNGS) {
    assert.match(t[rung].duration, DATED, `'${rung}' duration carries no measurement date`);
    assert.equal(typeof t[rung].minutes, "number");
    assert.ok(t[rung].minutes > 0, `'${rung}' minutes must be positive`);
  }
  // The ladder must stay monotone: a cheaper rung that claims a longer wait is a
  // transcription error, and it is the kind a reader never spots by eye.
  assert.ok(t.focused.minutes <= t.fast.minutes);
  assert.ok(t.fast.minutes <= t.standard.minutes);
  assert.ok(t.standard.minutes <= t.full.minutes);
});

test("verifyCmd reaches the module's own command, and build= still short-circuits it (AC4)", () => {
  const line = oneLiner("verifyCmd");
  const build = (table, override) => new Function("VERIFY", "VERIFY_OVERRIDE", `${line}\nreturn verifyCmd;`)(table, override);
  const fe = verifyTableFor(PD, "asr-participant-portal");
  const be = verifyTableFor(PD, "asr-service");
  assert.equal(build(fe, null)("standard"), fe.standard.cmd());
  assert.equal(build(be, null)("standard"), be.standard.cmd());
  // The escape hatch, not a prerequisite: an override wins at every rung.
  for (const rung of RUNGS) assert.equal(build(fe, "mvn -B verify")(rung), "mvn -B verify");
});

test("the wait budget follows the module's own minutes", () => {
  const fe = verifyTableFor(PD, "asr-participant-portal");
  const be = verifyTableFor(PD, "asr-service");
  for (const rung of RUNGS) assert.equal(waitBudgetMinutes(fe[rung].minutes), Math.max(5, 2 * fe[rung].minutes));
  assert.notEqual(waitBudgetMinutes(fe.full.minutes), waitBudgetMinutes(be.full.minutes));
});

test("the harness binds VERIFY through the module-resolved table", () => {
  assert.match(SOURCE, /^const VERIFY = verifyTableFor\(PD, MODULE\);$/m,
    "VERIFY must be resolved per module — a module-less `PD.verify` binding is the bug COMP-861 fixes");
});
