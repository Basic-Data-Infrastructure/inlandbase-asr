---
title: German company enrichment & validation options during onboarding — full inventory
date: 2026-07-14
branch: feat/t206
author: research agent (team-lead task)
status: research note — primary-source survey, not a decision record
---

# Validating / enriching German company registrations during onboarding

The problem in one line: **Germany has no free, public, queryable business-register API**
comparable to NL KvK, BE CBE/KBO, VIES, or GLEIF, so a fully-automatic DE registration check
is not available — every source in this repo says so, and the settled fallback is a
**manual admin step** (a business-register extract review). This note collects every option,
constraint, and decision the sources record.

Every claim is tagged:

- **[STATED]** — written verbatim in a source (PDF page, ticket, doc, code).
- **[IMPL]** — real code on branch `feat/t206`.
- **[INFER]** — my reading across sources, not stated verbatim.

Source shorthand: PDF page `P.n` (`ASR-conclusion-kickoff.pdf`); Jira `COMP-N`;
files `path:line`; ADRs `ADR-000NN` (`docs/arc42/09-decisions/`); docs by name.

---

## 1. TL;DR

- **The German validation gap is a first-class, explicitly-recorded design constraint**, not an
  oversight. The kickoff deck devotes an entire dedicated step (**Stap 3b — Verificatie
  Duitsland**, `P.7`) to it, and it is the reason two Jira tickets exist (COMP-121 Done,
  COMP-120 In Review) plus the "country-specific assessment route" story (COMP-20). [STATED]
- **Root cause, as stated:** "Handelsregister DE kent geen centrale open API. HRB ≠ HRA. Eén
  Europese verrijker bestaat niet — per-land-strategie is realiteit vanaf MVP1" (`P.7`);
  COMP-121: "bedrijven gevestigd in Duitsland, aangezien je daar geen openbaar/bevraagbaar
  handelsregister voorhanden hebt". [STATED]
- **The settled fallback is manual:** upload a **Handelsregister-Auszug** (register extract),
  it lands in the admin review queue flagged `de-handelsregister-fallback`, an admin validates
  it by hand and sets `assurance_level = MANUAL_HIGH` (`P.7`; extract MD §1 step 3b). This is
  the deck's decided design; COMP-20 generalises it into a per-country "assessment route" with
  a **ByAdmin business-register-extract review** for DE. [STATED]
- **What CAN be automated for DE, partially:** (a) the **EUID** offline, *if* the Amtsgericht
  (court) name resolves through a bundled court-code table — the repo ships a 116-court table
  (`BrisCourtCodes`), so DE EUID minting is [IMPL] at intake; (b) **LEI** via the keyless GLEIF
  lookup (works for DE, but HRB numbers are only unique per court, so DE needs a name-guard);
  (c) **VAT** cannot be derived at all (Handelsregister holds no VAT) and can only be
  *validated* if manually entered, via VIES. [STATED]
- **What is NOT built:** no DE register-polling enricher exists — the DE EUID enricher and the
  DE external register enricher are both **⚪ shape-only** in the as-built seam doc; the DE EUID
  slice was explicitly *excluded* from the demo on coverage grounds (ADR-00026 Consequences).
  The document-upload manual fallback (`Upload Handelsregister-Auszug` form + `MANUAL_HIGH`
  flag) is **designed but not wired** on this branch. [IMPL/PLAN]
- **Live DE register access is considered but rejected as a primary path:** `handelsregister.de`
  has no API and is scraped at 60 req/hr and "fragiel" (fragile); the preferred automated source
  is the **OffeneRegister.de** open-data bulk (5M+ companies, no rate limit, CC-BY, court-code
  already in the data → DE EUID directly derivable). Both live only in the SOLL
  `ctn-identifier-enrichment-architecture` doc and Ramon's earlier prototype, **not** in
  asr-service. [STATED]
- **Commercial providers:** the deck hints at "DE Registry Service (commercieel of
  gemeenschappelijk portal)" as the first thing the worker tries (`P.7`), and the SOLL doc names
  D&B / Bureau van Dijk-Orbis / OpenCorporates for *hierarchy* coverage — but **no commercial
  German-register provider (e.g. North Data) is named or decided** anywhere in the sources.
  North Data appears only as a *cross-check URL* for the EUID format in `euid-transformation.md`,
  not as a data source under consideration. [STATED / absence noted]
- **Cost/subscription decision is deferred:** COMP-169 (Prod credentials) requests API keys for
  **KVK and KBO only** — no German register subscription — and Ramon's comment defers all
  register data-subscriptions to "loop van oktober/november 2026", to be arranged by the
  InlandBase association once it exists. [STATED]
- **PDF integration status:** the kickoff PDF **is integrated** into the repo, as a curated
  extract `asr-service/docs/ASR-conclusion-kickoff-extract.md` (API/module focus, 2026-05-28),
  and its DE content is reflected in the SOLL `ctn-identifier-enrichment-architecture` doc and in
  COMP-20/COMP-19. The extract deliberately drops process/anecdote narrative; the full DE step-3b
  narrative survives only in the extract's step table row 3b and the deck itself. See §6.

---

## 2. The German validation problem, as the sources state it

**The kickoff deck (primary framing).** The onboarding flow is "11 stappen — plus één aparte
stap voor Duitsland (3b)" (`P.2`). Step 3 (`P.6`) is automatic verification/enrichment against
7 registers with a stated architectural choice: **"Hybride model. Automatisch waar betrouwbaar,
menselijke review uitsluitend op het KvK-uittreksel — daar wordt juridische assurance verlegd
naar de admin."** Step 3b (`P.7`) is the German exception:

- *Doel:* "Laten zien waarom DE-leden een ander verificatiepad nodig hebben dan NL-leden."
- *Wat gebeurt er:* worker tries a **DE Registry Service (commercieel of gemeenschappelijk
  portal)** → **fails** → Member Portal shows a fallback form **"Upload Handelsregister-Auszug"**
  → document lands in admin review queue with flag **`de-handelsregister-fallback`** → **admin
  validates manually and sets `assurance_level = MANUAL_HIGH`**.
- *Architectuurkeuze:* "Per-land verificatie-strategie achter één interface. Voor DE: handmatige
  fallback met menselijke review, want geen open API zoals KvK."
- *Geleerd:* "**Handelsregister DE kent geen centrale open API. HRB ≠ HRA. Eén Europese verrijker
  bestaat niet — per-land-strategie is realiteit vanaf MVP1.**" [STATED, all `P.7`]

The appendix maps step 3b to ASRF14·18·20–23 / "Verificatie tegen Handelsregister DE (HRB/HRA)"
/ NFR "Backwards-compat fallback (DNS-validatie)" (`P.18`, extract §6). [STATED]

**Jira restates the same problem.** COMP-121 (Done) title: German companies have no
"openbaar/bevraagbaar handelsregister". COMP-20 (Ready for dev, "Landspecifieke
beoordelingsroute") is the explicit design: *"De registervoorzieningen verschillen sterk per
land … De Duitse route is het concrete voorbeeld van noodzakelijke handmatige controle."*
[STATED]

**The glossary/CONTEXT confirm the register-access asymmetry.** `bdi-core/docs/arc42/12-glossary/GLOSSARY.md:273`
notes "the DE case, where some proofs cannot be verified" automatically; the glossary defines
Handelsregister as Germany's CoC and OffeneRegister.de as the open-data workaround
(`ctn-glossary.md:180,208,264`). [STATED]

---

## 3. Option inventory

Per option: what it validates, automation level, cost/constraints, where mentioned, status.

### 3.1 DE EUID — offline mint from court + register number
- **Validates/produces:** the company's EUID `DE<courtCode>.<type><number>`
  (e.g. `DEK1101R.HRB116737`). Not a *validation* of existence — a deterministic *derivation*.
- **Automation:** offline, deterministic **only with a court-name→court-code table**. A bare HRB
  number is ambiguous across ~100+ Amtsgerichte, so the court segment is mandatory and *not*
  derivable from the number (`euid-transformation.md §2 DE, §3`). [STATED]
- **Constraints:** the court code is the register-court `XJustiz_Id` codelist, **not** the
  XJustiz `GDS.Gerichte` general-directory IDs (München `D2601V` vs directory `D2601`; Mannheim
  `B8535` vs `B1601`), and the suffix letter is non-uniform — cannot be inferred by heuristic
  (`euid-transformation.md §3`). **This confirms the prior-knowledge note about the court-code
  divergence — it is a stated source finding here.** [STATED]
- **Authoritative source:** KoSIT XRepository `urn:xoev-de:xunternehmen:codeliste:registergerichte`
  (repo pinned v18); alt central form uses a single `UREG` token (`DEUREG.…`) side-stepping
  per-court codes, but the repo targets the per-court form (`euid-transformation.md §2–4`). [STATED]
- **Where:** `euid-transformation.md` (COMP-184, Done); `BrisCourtCodes.java` +
  `bris-court-codes.csv` (116 courts); `CreateDeOnboardingReq.java:63-67`. [IMPL]
- **Status:** **[IMPL at intake]** — DE self-service intake mints the EUID through
  `BrisCourtCodes`; an unresolvable court is **rejected at intake** (`@ResolvableRegisterCourt`,
  `CreateDeOnboardingReq.java:32,58-62`), never silently defaulted. But as an *enricher*
  (post-intake automatic run) the DE EUID enricher is **⚪ excluded from the demo slice**
  (ADR-00026 Consequences; enrichment-seam doc §5 "DE EUID enricher — ⚪ excluded"). [STATED]

### 3.2 Live Handelsregister.de access
- **Validates:** company existence + HRB/HRA + name against the official register.
- **Automation:** scraping only — **no official public API** (`P.7`; SOLL doc "Data Sources").
- **Cost/constraints:** `handelsregister.de` via "BundesAPI" web-scraping, **60 requests/hour**
  (1/min), flagged HIGH-risk "Web Scraping Fragility" (SOLL doc §"German Handelsregister",
  §"Risks"). COMP-20 route table: "handelsregister.de scraping (60/u, fragiel)". [STATED]
- **Status:** **rejected as primary / considered-only.** Exists in Ramon's earlier prototype
  (`BundesApiService.java` per SOLL doc) and the SOLL vision, **not in asr-service**. COMP-20
  prefers OffeneRegister bulk over it. [STATED / INFER not-in-asr]

### 3.3 OffeneRegister.de open-data bulk
- **Validates/produces:** HRB/HRA + Amtsgericht + **EUID directly** (record `company_number`
  already in court-code form `K1101R_HRB150148`), name/address for 5M+ German companies.
- **Automation:** offline bulk (JSONL/SQLite), **no rate limit**, CC-BY. Solves the "missing
  court code" gap of the live scraper (SOLL doc §DE, §"Batch Enrichment"; glossary:264). [STATED]
- **Cost/constraints:** large files (248 MB `.bz2`, 3.5 GB SQLite); best for **batch/discovery**
  (list imports), not necessarily live single-record onboarding. [STATED]
- **Where/status:** SOLL `ctn-identifier-enrichment-architecture` + COMP-19/COMP-20 as the
  *preferred* DE automated source. **Not implemented in asr-service** (no OffeneRegister code in
  `asr-service/src/main`); it is the SOLL recommendation, not a built enricher. [STATED / INFER]

### 3.4 GLEIF LEI lookup (works for DE, keyless)
- **Validates/produces:** an LEI for a German entity via register-number+country.
- **Automation:** keyless REST, **live and [IMPL]** as `GleifEnricher` — but scoped to **NL+BE
  only** in asr-service today (`enrichment-seam.md §1`; COMP-193). For DE, GLEIF works in
  principle but **HRB numbers collide across courts**, so `filter[entity.registeredAs]` for DE
  requires a **name-guard** or it attaches the wrong company's LEI (SOLL doc §"Iteration results",
  COMP-20 route table "GLEIF registeredAs-lookup vereist naam-guard (HRB-collisions)"). [STATED]
- **Status:** GleifEnricher **[IMPL]** but DE not in its `supports()` set; DE LEI is a plausible
  extension, not wired. [IMPL for NL/BE; INFER for DE]

### 3.5 VAT (USt-IdNr) validation via VIES
- **Validates:** an *already-known* VAT number's validity + best-effort trader name.
- **Automation:** keyless VIES oracle, **[IMPL]** as `ViesEnricher` (NL+BE). For DE, VAT
  **cannot be derived** — "VAT numbers MUST be provided manually. The Handelsregister does not
  contain VAT data, and VIES can only validate existing VAT numbers, not derive them"
  (SOLL doc §DE; identifier matrix "DE VAT — Manual entry only ❌"). COMP-20: "VAT niet
  automatisch afleidbaar → Handmatige invoer + VIES-validatie". [STATED]
- **Status:** VIES validation path exists (NL/BE `supports()`); DE VAT requires **manual entry
  first**, then VIES could validate it — the manual-entry half is not built. [IMPL oracle / PLAN DE]

### 3.6 Peppol Directory
- **Validates/produces:** Peppol participant ID; can backfill register numbers as by-catch.
- **DE constraint:** **no CoC scheme for DE** (only VAT scheme 9930), and Peppol adoption is
  **thin for DE** (10.5k participants) → near-useless for DE coverage (SOLL doc §Peppol schemes,
  §"Peppol via bulk export"; COMP-20 "Geen CoC-scheme voor DE"). [STATED]
- **Status:** SOLL-only; not built in asr-service. [STATED]

### 3.7 Commercial German-register providers
- **Considered:** the deck's worker "probeert DE Registry Service (**commercieel** of
  gemeenschappelijk portal)" as step 1 before the manual fallback (`P.7`). SOLL doc names
  **D&B (DUNS) / Bureau van Dijk–Orbis / OpenCorporates** — but only for **corporate-hierarchy /
  ultimate-parent** coverage, not for German register validation specifically. [STATED]
- **North Data:** **not** proposed as a data source anywhere; appears only as a secondary
  *cross-check URL* for the EUID string format (`euid-transformation.md §4`). [STATED / absence]
- **Status:** no commercial DE-register provider is decided or named. The deck's "DE Registry
  Service" is an abstract placeholder that, in the stated design, **fails** and hands off to the
  manual route. [INFER]

### 3.8 DNS verification (backwards-compat fallback)
- The appendix NFR column for step 3b is "Backwards-compat fallback (DNS-validatie)" (`P.18`).
  Poort8 has a `DnsVerification` type; asr-service does not implement DNS verification.
  [STATED / INFER not-in-asr]

---

## 4. Manual-step proposals (the settled DE answer)

1. **Business-register extract upload + ByAdmin review** — the deck's decided design: applicant
   uploads a Handelsregister-Auszug; it queues for the admin with flag
   `de-handelsregister-fallback`; the admin validates by hand and sets `MANUAL_HIGH`
   assurance (`P.7`). Generalised by COMP-20 into a per-country **landprofiel** that declares
   which documents are mandatory and which manual `ByAdmin`-verifications are needed; "de Duitse
   route is ondersteund als expliciet voorbeeld van een overwegend handmatige route". [STATED]
2. **The `ByAdmin` / `ByOrganization` verification model** (`ctn-member-onboarding-workflow.md:
   211-214`): `BusinessRegisterExtract` is a `ByAdmin` verification type; trust level (IAL) is
   derived from which verifications are `Approved`. IAL table (`:243-248`): IAL1 = name+CoC only;
   **IAL2 = "Recent CoC statement submitted"** (the extract); IAL3 = eHerkenning. So a manually-
   reviewed German extract targets **IAL2 / Substantial**. [STATED]
3. **Manual admin judgement gate in the evaluator** — the reusable check
   `register.manual-judgement` returns `AWAITING_JUDGEMENT` for "register-specific matters an
   administrator must decide, since nothing here can be verified automatically"
   (`RegisterManualJudgementCheck.java:7-11`, `BLOCKS_APPROVAL`, admin-overridable with a reason).
   **Caveat / drift (see §7):** this check is composed **only by the core
   `DefaultOnboardingEvaluator`** (the mostly-manual route for countries with no evaluator),
   **not by `CtnDeOnboardingEvaluator`**. [IMPL]
4. **Admin "Enrich now" + override-with-reason** — the admin can trigger enrichment manually
   (COMP-189, [IMPL]) and clear a blocking check with a recorded reason at approve time
   (ADR-00024 override path). Every manual judgement records a reason, audit-visible (COMP-20
   acceptance criteria; `participant-acceptance-requirements.md §3c`). [IMPL]

---

## 5. What is implemented today for DE

### 5a. asr-service (branch feat/t206)
- **DE intake wizard exists and mints the EUID offline.** `CtnDeOnboardingProvider` +
  `CreateDeOnboardingReq` take `(registerCourt, registerType∈{HRA,HRB,GnR,PR,VR,GsR},
  registerNumber)` and build `DE<courtCode>.<type><number>` via `BrisCourtCodes`
  (116 courts); unresolvable court is rejected at intake. [IMPL]
- **DE evaluator exists but adds no DE-local check.** `CtnDeOnboardingEvaluator` composes only
  the reusable floor checks — `identifier.present` (BLOCKS_SUBMIT), `identifier.available` and
  **`identifier.verified` (BLOCKS_APPROVAL_HARD — the value that differs per country)**, plus
  two ADVISORY `terms.*` placeholders. "Germany adds no country-local check"
  (`CtnDeOnboardingEvaluator.java:18-46`). [IMPL]
- **No DE enricher of any kind.** The DE EUID enricher is ⚪ excluded from the demo; the DE
  external register enricher is ⚪ shape-only ("reuse the TDR-CORE-0113 split + `register.*` checks",
  `ctn-onboarding-enrichment-seam.md §5`). No `handelsregister`, `OffeneRegister`, `BundesAPI`,
  or DE-register client class exists in `asr-service/src/main`. [IMPL/absence]
- **No document-upload manual fallback wired.** No `de-handelsregister-fallback` flag,
  `Upload Handelsregister-Auszug` form, or `MANUAL_HIGH`/assurance-level code on this branch;
  `BusinessRegisterExtract` evidence type / manual DE queue is designed (glossary, COMP-18 Done
  for evidence generally) but the DE-specific manual route is not implemented. [INFER/PLAN]

### 5b. Poort8.Dataspace.CTN (sibling reference, read-only)
- **Court table:** `GermanCourts.cs` — a 386-line frozen dictionary of **court code → (code,
  English court name, GLEIF RA code)**, e.g. `K1101R`/`D2601V`/`F1103R` (Berlin-Charlottenburg),
  including a `UREG` "Commercial Register" entry. This is Poort8's equivalent of `BrisCourtCodes`.
  [STATED]
- **DE handling at intake:** `ProvisionOrganizationAsync` for DE derives the **EUID from
  court+HRB** and does a **GLEIF LEI lookup** — there is **no live Handelsregister lookup**
  (`poort8-ctn-accept-flow.md §2a; OrganizationProvisioningService.cs:73-104`). [STATED]
- **HRB validation:** regex `^(HRB)\d{1,10}[A-Z]{0,3}$`, court code validated separately via
  `GermanCourts.CourtInformation` lookup, then combined for the GLEIF lookup
  (`docs-internal/ctn/validations.md:120-131`). [STATED]
- **Manual DE proof:** Poort8 has a **`BusinessRegisterExtract`** verification (uploaded PDF →
  Approved) and a **`DnsVerification`** type — the same manual/DNS fallbacks the deck describes,
  materialised as first-class `Verification` rows (`poort8-ctn-accept-flow.md §3b`). [STATED]
- **Net:** Poort8 validates German orgs by **EUID-derivation + GLEIF-LEI + manual extract/DNS**,
  *not* by any German-register API — the same conclusion the deck reaches. [STATED/INFER]

---

## 6. PDF-integration status

**Integrated — yes, as a curated extract, plus reflected in living docs.**

- The 18-page Dutch kickoff deck (`ASR-conclusion-kickoff.pdf`, Ramon de Noronha, 2026-05-11) is
  transcribed/summarised in **`asr-service/docs/ASR-conclusion-kickoff-extract.md`** (extracted
  2026-05-28). That extract **preserves the DE material**: step-table row 3b (`de-handelsregister-
  fallback`, `MANUAL_HIGH`), the register list, the hybrid-model choice, and the ASRF/annex
  mapping row "3b Duitsland". [STATED]
- The extract deliberately **omits process narrative and anecdotes** ("read the original deck for
  those", extract §Preamble). So the full step-3b *prose* (the "commercieel of gemeenschappelijk
  portal" first-try, the exact fallback wording) lives only in the deck itself and this note's §2.
- The deck's DE substance is **also reflected** in the SOLL `ctn-identifier-enrichment-architecture`
  doc (DE flow, court codes, VAT-manual), in `ctn-member-onboarding-workflow` (ByAdmin extract,
  IAL), and in COMP-19 / COMP-20 (which cite the arc42 §05 doc directly). [STATED]
- **Verification method:** grepped `docs/` for the deck's distinctive terms; the DE
  content maps cleanly onto the extract MD + the two arc42 building-block docs. No *other* MD
  file re-transcribes the deck. [INFER]

---

## 7. Open questions for the upcoming conversation

1. **Does DE get its own manual-judgement gate?** Today `CtnDeOnboardingEvaluator` uses only
   `identifier.verified (BLOCKS_APPROVAL_HARD)` and does **not** compose
   `register.manual-judgement` (that check is core/Default-only). COMP-20's "DE = vaak
   ByAdmin-review" intent is therefore **not reflected** in the DE evaluator — is the DE route
   meant to add a DE-local manual/document check, or lean on `identifier.verified` + override? [INFER drift]
2. **Which automated DE source, if any, gets built?** OffeneRegister bulk (preferred by COMP-20,
   offline, no key) vs live scraping (rejected) vs GLEIF-LEI-with-name-guard vs a commercial
   provider (unnamed). The as-built DE external enricher is shape-only. [STATED gap]
3. **Is the document-upload flow in scope now?** The deck's `Upload Handelsregister-Auszug` +
   `MANUAL_HIGH` + review-queue flag is designed but unbuilt. COMP-18 (evidence, Done) and the
   `BusinessRegisterExtract` glossary type suggest the pieces exist — needs wiring for DE. [PLAN]
4. **IAL / assurance mapping.** The deck sets `MANUAL_HIGH` for a reviewed extract; the workflow
   doc maps a submitted CoC statement to **IAL2 (Substantial)**, and eHerkenning to IAL3. Which
   assurance value does a manually-reviewed German extract actually confer? Reconcile
   `MANUAL_HIGH` vs IAL2. [INFER contradiction to resolve]
5. **Subscription timing/cost.** COMP-169 defers *all* register data-subscriptions to
   Oct/Nov 2026 (InlandBase association), and requests **only KVK+KBO** keys now — so any
   paid/commercial German option is out of scope until then. Confirm DE stays manual for MVP1. [STATED]
6. **HRB uniqueness / court-code maintenance.** DE EUID + any GLEIF DE lookup depend on the
   court-code table (`BrisCourtCodes`, 116 courts, KoSIT v18) staying current and on the
   applicant supplying a court name that matches a table key. Coverage/refresh policy? [STATED constraint]
7. **`Auszug`/court-code drift already flagged in memory** — the register-court `XJustiz_Id`
   ≠ `GDS.Gerichte` finding is confirmed by `euid-transformation.md §3`; ensure the fill of the
   116→full court table uses the register codelist, not the general directory. [STATED confirm]

---

## 8. Source index

### PDF
- `ASR-conclusion-kickoff.pdf` — full text extracted this session. DE-relevant: `P.2` (11 steps
  + separate 3b), `P.6` (step 3 hybrid model, 7 registers), **`P.7` (step 3b Duitsland — the
  core statement)**, `P.18` (ASRF annex mapping, 3b row).
- `asr-service/docs/ASR-conclusion-kickoff-extract.md` — the integrated repo transcription
  (steps 3, 3b; module list "DE Handelsregister"; §6 annex map).

### Jira (project COMP)
- **COMP-121** (Done) — DE has no public/queryable Handelsregister; "Ramon zal dit uitwerken".
- **COMP-120** (In Review) — sibling placeholder; points at the arc42 enrichment/validation doc.
- **COMP-20** (Ready for dev) — **Landspecifieke beoordelingsroute**: the DE-route decision table
  (VAT manual, court-code for EUID, HRB-collision name-guard, scraping fragile → OffeneRegister
  preferred, ByAdmin extract review); per-country landprofiel; DE as the explicit manual example.
- **COMP-19** (Doing) — Automatische controle en verrijking (parent); DE row "VAT alleen handmatig".
- **COMP-18** (Done) — Evidence aanleveren (document upload machinery).
- **COMP-140** (Doing) — admin accept/judge; per-country stoplight validator.
- **COMP-169** (To Do) — Prod credentials **KVK + KBO only**; Ramon comment: register
  subscriptions deferred to Oct/Nov 2026, arranged by InlandBase.
- **COMP-201** (To Do) — revisit synchronous manual "Enrich now".
- Enrichment slice built: COMP-183/185/186/187/190/191/192/193/194/195/202/206 (NL/BE only for DE-absent tiers).

### ADRs / TDRs
- `bdi-core/docs/arc42/09-decisions/00026-onboarding-enricher-seam.md` — enricher SPI, cost tiers;
  "DE EUID enricher offline-feasible via BrisCourtCodes but **excluded** from demo"; DE external
  enricher shape-only (Consequences + Implementation Plan Phase 3).
- ADR-00024 (evaluator), ADR-00011 (identifier scheme / EUID), TDR-CORE-0113 (KVK split reused by DE
  external shape), TDR-MARKETPLACE-0009 (CBE channel — BE analogue).

### Docs
- `docs/arc42/05-building-blocks/archive/ctn-identifier-enrichment-architecture.md` (SOLL) — DE flow
  (§"Germany (DE)"), BundesAPI 60/hr scraping, OffeneRegister bulk, GLEIF fallback, VAT-manual,
  court-code examples, HRB-collision learning, risks.
- `bdi-core/docs/arc42/05-building-blocks/onboarding-enrichment-seam.md` (IST) — DE EUID ⚪ excluded,
  DE external register enricher ⚪ shape-only (§1, §5).
- `inlandbase/docs/arc42/05-building-blocks/member-onboarding-workflow.md:211-214,241-248` — ByAdmin
  `BusinessRegisterExtract`, IAL levels.
- `docs/ai/research/euid-transformation.md` — DE court-code problem, BrisCourtCodes, KoSIT source,
  UREG alt form (§2 DE, §3, §4, §5).
- `bdi-core/docs/arc42/12-glossary/GLOSSARY.md:38-39,273` and `bdi-core/docs/arc42/12-glossary/bdi-and-ctn-glossary.md:172,180,208,264,434`
  — Handelsregister, EUID, OffeneRegister, BRIS, HRB definitions.
- `docs/ai/research/participant-acceptance-requirements.md`, `poort8-ctn-accept-flow.md` — sibling
  notes (accept flow, Poort8 DE handling).

### Code
- `asr-service/.../nl/ctn/asr/onboarding/de/CtnDeOnboardingEvaluator.java` (floor checks, no DE-local).
- `asr-service/.../de/dto/CreateDeOnboardingReq.java:28-68` (DE intake → EUID via BrisCourtCodes).
- `asr-service/.../nl/ctn/asr/onboarding/BrisCourtCodes.java` + `bris-court-codes.csv` (116 courts).
- `asr-service/.../onboarding/internal/RegisterManualJudgementCheck.java` (Default-only manual gate).
- Poort8: `Poort8.Dataspace.Services/GermanCourts.cs` (386-line court dict),
  `Validation/IInputValidationService.cs` (HrbRegex), `OrganizationProvisioning/
  OrganizationProvisioningService.cs:73-104` (DE EUID+GLEIF, no register API),
  `OrganizationRegistry/Verification.cs` (`BusinessRegisterExtract`, `DnsVerification`).
