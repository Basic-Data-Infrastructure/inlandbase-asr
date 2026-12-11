This is part of story [COMP-19](https://topsectorlogistiek.atlassian.net/browse/COMP-19) 'Automatically verify and enrich organisation identifiers'.

## TL;DR

ASR calls VIES (the EU VAT-number check) too often, and VIES can block our address for everyone when we do. This ticket stops the admin request page from starting a needless check on every open, and makes the backend limit how many VIES calls it sends. Applicants and admins see no new screen; they see fewer "VIES is busy" failures.

## Why

VIES is the EU service that ASR calls to check a VAT number. VIES has a fair-use policy. It refuses calls when too many run at the same time, and it can block a caller by IP address or by VAT number.

Each ASR environment calls VIES from one IP address, and today nothing limits how many calls run at once or per minute. When several Enrichment Runs start together (a bulk import, several admins opening requests, a test suite), one environment can go over the VIES limits. On acc and production, the checks of real applicants then fail with "VIES is busy", or VIES blocks the address of the environment for everyone.

There is a second source of needless calls. Every time an admin opens a request page, ASR starts a full Enrichment Run, which calls VIES again. It does this for closed requests too. On acc, one test request got three extra runs this way.

## What changes

1. **Opening a request page starts a run only when a run is useful.** The request must still be open, and one of these must hold: it has no run yet, it changed after its latest run started, or its latest run failed. In all other cases the page only shows the latest run and the evaluation.
2. **The backend limits its calls to VIES.** It limits how many calls run at the same time (default: one) and how many calls start in a time window. Both limits apply per ASR instance and can be set per environment.
3. **A call that cannot get a turn in time does not go out.** It fails as "VIES is busy" without calling VIES, and it can be retried like any other busy answer.

## What to know before you judge this

- The limit protects us from being blocked. It does not make "busy" answers go away: those come from the capacity of the member state. We saw them from a fresh IP address with nothing else running.
- VIES publishes no quota. The default limits are reasoned, not taken from a published number.
- The limit counts per replica. With several API replicas, the effective limit is the limit times the number of replicas.
- Opening the page stays the only way for an admin to start a new run. There is no "Enrich now" button.
- This ticket builds on [COMP-2395](https://topsectorlogistiek.atlassian.net/browse/COMP-2395) (done), which made ASR obey the busy answer and the wait time of VIES. That behaviour must stay as it is.

---

# Build contract

*People and agents both read this part. It has one list of acceptance criteria and one list of seams. Triage edits them in place.*

## Acceptance criteria

- [ ] **Page open.** Vitest tests, each recorded red before the fix, show that opening the request page:
  - (a) starts no run for a closed request;
  - (b) starts no run when the latest run succeeded and started after the request's last change;
  - (c) starts a run when there is no run;
  - (d) starts a run when the request changed since the latest run;
  - (e) starts a run when the latest run FAILED.
- [ ] **Concurrency limit.** A test starts more parallel calls than the limit against a stub VIES and records the peak in flight. It is recorded failing with the limit disabled, then passing.
- [ ] **Rate limit.** A test with an injected clock (no real sleeps) proves no more than `calls-per-window` calls start per window. A comment justifies the defaults (VIES publishes no quota) and states that the limit is per replica (effective limit N × replicas).
- [ ] **Budget.** A unit test shows a wait that would outlast the `Budget` fails as `vies-service-busy` without calling VIES.
- [ ] **One choke point.** The PR shows with a code search that no other path calls VIES.
- [ ] **Observable.** INFO log when a call waits longer than a threshold or is refused by the limiter, with the masked VAT number (`ViesEnricher.masked`) and the wait. A VAT number is never logged unmasked.
- [ ] **Nothing else changes.** Existing `ViesEnricher` tests and [COMP-2395](https://topsectorlogistiek.atlassian.net/browse/COMP-2395)'s busy-answer and wait-time behaviour pass unchanged. `POST …/enrich` still runs on every call.
- [ ] Comments describe the code as it is now: no history, no argument against rejected options.

## Seams

- Admin request view: the on-open enrichment condition.
- `ViesClient` or a limiter around it: the choke point.
- `ViesEnricher`: the `Budget` handed to the limiter.
- `application.properties` (`vies.limit.*`), and `ctn-deploy/envs/*/asr.values.yaml` only for non-default values.

## Test-automation impact

best-effort. E2E enrichment goes through `POST …/enrich`, which is unchanged. A test that relies on page open to start a run on an already-enriched, unchanged request would need to call the endpoint instead.

## Out of scope

- A limit shared across API replicas.
- Caching VIES answers.
- A manual "Enrich now" control in the admin UI.
- Other registers (KvK, KBO, Handelsregister).
- The test-suite side ([COMP-2395](https://topsectorlogistiek.atlassian.net/browse/COMP-2395)).

---

# Notes for the implementing agent

*Code-level detail. A person can stop reading here.*

### Current behaviour in the code (main @ fc483ef)

- **Page open:** every first mount of the admin request page calls `POST /onboarding-requests/{id}/enrich` (`enrichNow`), a full synchronous Enrichment Run. It does this for a request in any status. In-flight deduplication covers only the same request opened twice at once.
- **Backend:** `ViesClient` (`asr-service/.../vies/ViesClient.java`) is called only by `ViesEnricher`. It has no limit on calls in flight or calls per time window. Its class comment relies on the trigger policy to keep the volume down: one call per unvalidated VAT number per Enrichment Run pass, plus at most `vies.retry.max-attempts - 1` retries.
- `ViesEnricher` retries a busy answer up to `vies.retry.max-attempts=3` times, within a time `Budget` per `enrich` call.
- The busy answers are `MS_MAX_CONCURRENT_REQ`, `GLOBAL_MAX_CONCURRENT_REQ` and `SERVER_BUSY`. Research: `docs/ai/research/vies-api-research.md`.

### Target behaviour, in code terms

1. The page-open rule sits in the admin UI's on-open path. "Open" is `OnboardingLifecycle.isOpen` on the server, and the same set in the UI. The `POST …/enrich` endpoint keeps running unconditionally, because the e2e helpers call it directly and expect a run.
2. At most `vies.limit.max-concurrent` (default 1) VIES calls in flight per instance.
3. At most `vies.limit.calls-per-window` calls start per `vies.limit.window`.
4. A call waiting for a slot gives up as soon as its slot would come after the `Budget` deadline. It then fails as `vies-service-busy` (retriable) without calling VIES.

### Key interfaces

- The admin request view's on-open enrichment (`ensureEnrichedOnce` and the watcher that calls it): the condition is read from the latest run (`getLatestEnrichmentRun`) and the request's status and `updatedAt`.
- `ViesClient`, or a limiter wrapped around it: the one choke point.
- `ViesEnricher`: passes its remaining `Budget` to the limiter.
- `application.properties`: `vies.limit.*` keys, with a `%test` profile that keeps unit tests instant. Per-environment overrides go in `ctn-deploy/envs/*/asr.values.yaml`, only where a non-default value is needed.

---

# Refinement log

- **2026-11-23, triage (AI):** added the page-open change (criterion "Page open", first seam). Rate-limit criterion now asks to justify the defaults, because research found that VIES publishes no quota. The per-replica statement moved from "Out of scope" into the rate-limit criterion. "Configured per environment" moved from the criteria to the Seams. Added "Test-automation impact". Added three out-of-scope items: a shared limit, caching, a manual "Enrich now" control.
