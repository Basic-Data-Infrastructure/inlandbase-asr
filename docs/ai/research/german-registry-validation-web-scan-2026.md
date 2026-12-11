---
title: German business-register validation — web scan (mid-2026), delta vs baseline
date: 2026-07-14
scan_date: 2026-07-14
branch: feat/t206
author: web research agent (team-lead task)
status: research note — external web survey, primary sources; not a decision record
baseline: docs/ai/research/german-company-enrichment-options.md
---

# German business-register validation — what exists on the web today (mid-2026)

Companion to the internal baseline note (`german-company-enrichment-options.md`), which
concluded: **no free, public, queryable German business-register API** →
`handelsregister.de` has no official API (fragile scrape, 60 req/hr), OffeneRegister.de is a
stale bulk dump → settled route is **manual Handelsregister-Auszug upload + admin review**.
This note re-checks that conclusion against the live web on **2026-07-14**.

Claim tags:

- **[STATED]** — asserted by the cited source (I read/fetched it this session).
- **[INFER]** — my reading across sources, not verbatim.
- Every row/claim carries a source URL + it was checked 2026-07-14.

---

## 1. TL;DR — is there a more automated way now?

**Partly — but not the way the baseline was hoping.** The core fact is UNCHANGED: **there is
still no free, official, public, queryable German register API.** `handelsregister.de` /
Registerportal still exposes only a rate-limited human portal (60 retrievals/hour, a *legal*
limit under §9 HGB), BRIS still has no public API, and the W-IdNr base register that *could*
one day be that API is not queryable yet. [STATED — handelsregister.de, e-justice, boniforce]

What HAS moved is the **commercial** layer, enough that a fully-automated DE existence +
name/address check is now buyable off-the-shelf (it wasn't cleanly so at baseline):

- **Moody's kompany KYC API** now advertises **live, real-time** pulls **direct from the
  official Handelsregister**, and — because a German legal change **set the government document
  fee to zero** — those live extracts/datasets now carry no per-document register fee. Genuinely
  new and authoritative. [STATED — kompany]
- **North Data API** is a usable derived-DB REST API returning **EUID + LEI + address + register
  key** for a DE company, with **5,000 free requests/month**. At baseline North Data was only a
  cross-check *URL*; it's now a concrete cheap enricher option. [STATED — northdata]
- **Scraper-as-API startups** (**handelsregister.ai**, **OpenRegister.de**, plus Apify actors)
  package the portal behind a clean REST API with free starter tiers (handelsregister.ai: 500
  free credits, editions €0–€499; OpenRegister: 4M+ DE companies, free Start tier). Derived/
  scraped, ToS-grey, but real and cheap. New since baseline. [STATED]
- **Creditsafe Connect API** offers real-time DE company data with direct Bundesanzeiger/
  Unternehmensregister links; **daily** core-data refresh. [STATED — businessdataguide, creditsafe]
- The official portal has a **sanctioned high-volume escape hatch**: apply to the Registerportal
  service point at **Amtsgericht Hagen** to whitelist an IP and exceed 60/hr. Still HTML scraping,
  no structured API, but ToS-legal at volume. [STATED — handelsregister.de FAQ]

**So: the manual Handelsregister-Auszug + admin-review fallback is still the right *free*
default, but an automated DE register enricher is now genuinely feasible if the project is
willing to pay a commercial provider or accept a scraper-as-API.** The blocker is no longer
"nothing exists" — it's cost/contract + ToS risk appetite, which COMP-169 already defers to the
InlandBase association (Oct/Nov 2026). [INFER]

**One correction to the baseline:** the "OffeneRegister.de bulk" that the SOLL doc / COMP-20
prefer is effectively **DEAD as a fresh source** — the public dump is **frozen at 2019-02-01**
(confirmed via the OpenSanctions mirror), so any "preferred offline OffeneRegister enricher"
would import 7-year-old data. [STATED — opensanctions]

---

## 2. What changed since the baseline

| Baseline claim | 2026-07-14 status | Note |
|---|---|---|
| No official public German register API | **UNCHANGED** | handelsregister.de/Registerportal still portal-only; 60/hr legal cap under §9 HGB |
| handelsregister.de scrape, 60 req/hr, fragile | **IMPROVED (access)** | Sanctioned IP-whitelist exemption via Amtsgericht Hagen to exceed 60/hr |
| OffeneRegister.de = stale bulk dump | **DEAD (worse)** | Public dump frozen at **2019-02-01**; unusable as "fresh" source |
| North Data = cross-check URL only | **IMPROVED → usable API** | REST, returns EUID+LEI+address, 5,000 free req/mo, €500/mo package |
| Commercial DE provider unnamed/undecided | **NEW options** | Moody's kompany (live official register, fees zeroed), Creditsafe Connect, handelsregister.ai, OpenRegister.de |
| GLEIF LEI keyless (DE needs name-guard) | **UNCHANGED / growing** | Global active LEIs >3.02M Q1 2026; DE well-covered; still HRB-collision name-guard needed |
| VAT only via VIES, DE VAT not derivable | **UNCHANGED** | VIES still the path; DE VAT still manual-entry-then-validate |
| BRIS no machine interface | **UNCHANGED** | e-Justice portal only; no public API / EUID lookup endpoint |
| — (not in baseline) W-IdNr / Unternehmensbasisdatenregister | **NEW (future)** | beWiNr base register building; stage 2 Q4 2026, no public validation endpoint yet |
| — (not in baseline) BZSt eVatR REST API | **NEW but off-target** | Live since 2025-07-01 (XML-RPC dead 2025-11-30); outbound OSS/DE-business VAT check, overlaps VIES, not a DE-validation path |
| — (not in baseline) EUDI wallet organisational EAA | **NEW (future)** | DE SPRIND sandbox opened Jan 2026; EAA rollout through 2026; not production |

---

## 3. Option table

Validates: existence / name+address-match / number-format-only. Auth: how authoritative.
Automation: REST / scrape / bulk / manual.

| Option | Validates | Automation | Authoritative? | Cost | Access req | ToS/reliability risk | Source |
|---|---|---|---|---|---|---|---|
| handelsregister.de portal | existence + name/addr + docs | HTML scrape only | **Primary register** | free | none (60/hr legal cap) | HIGH — scrape fragile; 60/hr §9 HGB | handelsregister.de |
| ↳ IP-whitelist exemption | same | scrape, higher volume | primary | free | apply @ AG Hagen, state purpose | MED — sanctioned but still scrape | handelsregister.de FAQ |
| Moody's kompany KYC API | existence + name/addr + live extract/docs | **REST, real-time** | **live from primary register** | commercial, sales-quote | contract/KYC onboarding | LOW — authoritative, doc fee now €0 | moodys/kompany |
| Creditsafe Connect API | existence + reg details + credit | REST, real-time | derived (direct Bundesanzeiger/UR links) | commercial | contract | LOW-MED — daily refresh | creditsafe / businessdataguide |
| North Data API | EUID + LEI + name/addr + officers/financials | REST (JSON/XML, OpenAPI) | derived DB (not live register) | 5,000 free req/mo; €500/mo pkg | signup/API key | MED — derived, not authoritative | northdata |
| handelsregister.ai | company data + docs (register scope) | REST, credit-based | derived/scrape of portal | 500 free credits; €0–€499 editions | signup | MED-HIGH — scraper-as-API, ToS-grey | handelsregister.ai |
| OpenRegister.de | search/retrieve/monitor, 4M+ DE cos | REST | derived/scrape | free Start / Business / Enterprise | signup | MED-HIGH — scraper-as-API | openregister.de |
| OffeneRegister.de bulk | EUID+HRB+court+name/addr | offline bulk (JSON/SQLite) | derived, **frozen 2019** | free CC-BY-NC | download | DEAD — 7yr stale | opensanctions mirror |
| GLEIF LEI | LEI ↔ entity (reg number+country) | keyless REST | authoritative for LEI | free | none | LOW — but DE HRB collisions → name-guard | gleif |
| VIES (DE VAT) | VAT validity + approx name/addr | keyless SOAP/REST | authoritative (VAT) | free | none | LOW — DE VAT must be supplied first | (already in asr-service) |
| BZSt eVatR REST API | qualified VAT name/addr match | REST (since 2025-07-01) | authoritative (VAT) | free | **eligibility: DE VAT-ID / OSS NETPID** | LOW — but outbound-only, off-target | bzst.de |
| BRIS (e-Justice) | existence + EUID + status | portal only, **no API** | primary (aggregator) | free | none | n/a — not machine-accessible | ec.europa.eu / e-justice |
| W-IdNr / UBDR | (future) cross-register identity | none public yet | primary (future base register) | tbd | tbd | future — not usable 2026 | bzst.de / bmf / verwaltungsdaten |
| EUDI organisational EAA | (future) attested company attrs | wallet/OID4VP (pilot) | issuer-dependent | tbd | RP registration | future — sandbox only | ec.europa.eu / lissi / sprind |

---

## 4. Deep-dives (promising options)

### 4.1 Moody's kompany KYC API — the one genuinely new authoritative automation
- **What:** "live search seamlessly connects to commercial registers, financial authorities and
  tax offices … in real-time," 328M+ companies / 200+ jurisdictions; entity data "retrieved in
  real-time at every request and time-stamped." RESTful API or web tool. [STATED —
  https://www.moodys.com/web/en/us/kyc/products/kompany.html]
- **DE specifics:** the German Register connection was restored; **structured data + documents**
  available from the German Handelsregister, and "as a consequence of a change in the German
  legislature, the government fee for documents and datasets from the German Register have been
  set to zero." [STATED — kompany developer-news post; page returned 403 to my fetch but the
  claim is quoted in the search index snippet, so treat the exact wording as [INFER-secondary]]
- **Authoritativeness:** advertised as **primary-source, live** — this is the differentiator vs
  every derived DB. Best fit for a legally-defensible automated existence + name/address check.
- **Cost/access:** no public per-request price; sales-quote + KYC-vendor contract. [STATED]
- **Fit:** strongest candidate to *replace* the manual Auszug review with an automated check —
  if the project accepts a commercial KYC contract. [INFER]

### 4.2 North Data API — cheap derived cross-check
- Query by `registerId` (e.g. "HRB 12345") + `registerCity` (court city), or `registerKey`.
  Returns internal id, **`lei`, `euId`**, register {country,city,uniqueKey}, status, name+legal
  form, full address (+history), HGB financials, officers, ownership. JSON/XML, OpenAPI. [STATED
  — https://northdata.github.io/doc/api/]
- Explicitly "programmatic access to the **North Data DB**" — **derived, not live register**; no
  authoritative-status claim. Warns internal `id` may change (don't persist it). [STATED]
- Cost: each month includes **5,000 free requests**; Data+Widget package **€500/mo** (excl VAT).
  [STATED — datarade/northdata]
- Fit: excellent low-cost enricher to derive/confirm **EUID + LEI + name/address** at intake
  (matches what asr-service already does offline for EUID and via GLEIF for LEI) — but not a
  legal proof of existence. Note it also *solves the court-code problem* by taking `registerCity`
  and returning `euId` directly. [INFER]

### 4.3 Scraper-as-API startups (handelsregister.ai, OpenRegister.de)
- **handelsregister.ai:** "the entire German commercial register as an API," credit-based
  (1 credit simple search, 5–21 for full company query), 500 free credits, 5 editions €0–€499.
  [STATED — handelsregister.ai/en/faq, g2 pricing]
- **OpenRegister.de:** search/retrieve/monitor **4M+ DE companies across all 16 states and all
  register courts**; tiers Start (free) / Business / Enterprise ("contractual guarantees").
  [STATED — openregister.de/en/api snippet, docs.openregister.de]
- Both are **derived/scraped**, so they inherit the portal's ToS/60-hr grey area and can break
  when the portal changes. Fine for dev/low-volume or as a secondary; risky as sole authoritative
  source. [INFER]

### 4.4 Official portal + IP-whitelist exemption
- 60 retrievals/hour is a **legal** cap (Nutzungsordnung, §9 HGB). To exceed it, "apply with the
  service office of the Register Portal at the local court of **Hagen** for an access with a
  registered IP address," stating extent + purpose. [STATED —
  https://www.handelsregister.de/rp_web/faq.do ; boniforce/zephira]
- Still no structured API — you scrape HTML from a whitelisted IP. Sanctioned, but you own the
  scraping fragility. [INFER]

### 4.5 BZSt eVatR REST API — new, but off-target for us
- New **REST API live 2025-07-01**; XML-RPC endpoint **shut down 2025-11-30**. Qualified check
  returns match codes (A match / B no-match / C not-requested / D not-provided) for
  Firmenname(+Rechtsform)/Ort/PLZ/Straße. **Free.** [STATED — bzst.de eVatR pages,
  fuchsedv.de]
- **Direction matters:** this is for a **German business (or OSS NETPID holder) to confirm
  *other* EU member states' VAT IDs** — you must send your own DE VAT-ID/NETPID "zum Nachweis der
  Anfrageberechtigung." It is the German mirror of VIES, **not** a way for asr-service to validate
  a German applicant. For validating a *German* company's VAT, asr-service's existing **VIES**
  path already returns DE validity + approximate name/address. → Effectively **UNCHANGED** for our
  use case. [STATED — bzst.de; INFER on the "off-target" conclusion]

### 4.6 W-IdNr / Unternehmensbasisdatenregister (UBDR) — the future authoritative base register
- Wirtschafts-Identifikationsnummer rollout: **stage 1 since Nov 2024** (VAT-registered / §19
  micro), **stage 2 Q4 2026** (remaining active entities), stage 3 from Q4 2027; the W-IdNr is the
  **bundeseinheitliche Wirtschaftsnummer (beWiNr)** per §2 UBDR-Gesetz, used for cross-register
  unique identification in the base register. Mandatory-use in tax correspondence from
  2026-12-31. [STATED — bzst.de, bmf.de, ihk, verwaltungsdaten-informationsplattform]
- **No public validation endpoint exists yet** — the UBDR is being *bewirtschaftet* by the
  Statistisches Bundesamt as an administrative base register; it is not a public company-lookup
  API in 2026. Watch item, not a buildable path now. [INFER]

### 4.7 EUDI Wallet organisational attestations (EAA) — further-future
- Germany runs its EUDI programme via **SPRIND**; the **SPRIND Sandbox opened Jan 2026**, with EAA
  functionality added through 2026 (Q1 2026 expected). Production wallets widely expected **not**
  ready in 2026. A company would need to be a registered **Relying Party** to request credentials.
  [STATED — lissi.id, biometricupdate, logiolegion]
- Long-term this could let a German applicant *present* a verifiable organisational attestation
  instead of us pulling a register — architecturally a nice fit for the evidence/verification
  model, but not usable for MVP1. [INFER]

### 4.8 BRIS / e-Justice
- Covers ~20M EU/EEA limited companies; returns name, legal form, office, reg number, **EUID**,
  status, filing links. **Accessible only through the e-Justice Portal web UI — no public API, no
  programmatic access.** UNCHANGED. (BORIS beneficial-ownership: 17/30 countries connected early
  2026 — adjacent, not company-existence.) [STATED — ec.europa.eu, e-justice.europa.eu]

---

## 5. Recommendation shortlist for the asr-service enricher seam

Behind the existing per-country enricher SPI (the DE external-register enricher is ⚪ shape-only
today), in priority order:

1. **Keep the manual Handelsregister-Auszug + `ByAdmin` review as the free default / MVP1.** The
   web confirms no free authoritative automation appeared; this stays correct and cheapest.
   [INFER]
2. **If/when budget is approved (COMP-169 → InlandBase, Oct/Nov 2026): add a commercial
   live-register enricher.** First choice **Moody's kompany** (live, primary-source, DE doc fee
   zeroed → authoritative automated existence + name/address, can *replace* manual review at
   IAL2+). Alternative **Creditsafe Connect** (real-time, daily refresh, multi-jurisdiction — also
   covers NL/BE). Both = contract + per-request cost. [INFER]
3. **Add North Data API as a low-cost derived cross-check enricher now-ish** (5,000 free req/mo):
   confirms **EUID + LEI + name/address** for a DE applicant and *sidesteps the court-code table*
   (query by register city, get `euId` back). Not authoritative, so it augments — does not
   replace — manual review. Good NL/BE/AT coverage too. [INFER]
4. **Retain GLEIF DE (keyless) with the HRB-collision name-guard** — unchanged, still valid, free.
   [STATED baseline + gleif]
5. **VAT: unchanged** — keep VIES for DE VAT validity + approx name/address; DE VAT stays
   manual-entry-first. Do **not** wire BZSt eVatR (outbound-only, needs our own DE VAT-ID/NETPID).
   [INFER]
6. **Drop / de-prioritise the "OffeneRegister bulk" enricher idea** — public dump frozen at 2019;
   a scraper-as-API (handelsregister.ai / OpenRegister.de) is the better cheap derived option if
   an offline/derived source is wanted, accepting ToS-grey risk. [INFER]
7. **Watch items (not buildable 2026):** W-IdNr/UBDR base register (may become the authoritative
   free lookup post-2026/2027) and EUDI organisational EAA (applicant-presents-attestation model)
   — both fit the verification/evidence seam later. [INFER]

---

## 6. Source index (all checked 2026-07-14)

Official / government:
- handelsregister.de Registerportal & FAQ (60/hr §9 HGB, IP-whitelist via AG Hagen) —
  https://www.handelsregister.de/rp_web/information/welcome.xhtml ,
  https://www.handelsregister.de/rp_web/faq.do
- BZSt eVatR — XML-RPC obsolete 2025-11-30 / REST since 2025-07-01, qualified check semantics,
  eligibility, free —
  https://www.bzst.de/DE/Unternehmen/Identifikationsnummern/Umsatzsteuer-Identifikationsnummer/eVatR/eVatR_Info_Schnittstelle/eVatR_info_schnittstelle_node.html ,
  https://www.bzst.de/DE/Unternehmen/Umsatzsteuer/One-Stop-Shop_NichtEU/BestaetigungUSt-IdNr/bestaetigung_ust-idnr_node.html ,
  https://www.fuchsedv.de/bzst-neue-ust-id-pruefung-rest-api/
- W-IdNr / UBDR / beWiNr rollout —
  https://www.bzst.de/DE/Unternehmen/Identifikationsnummern/Wirtschafts-Identifikationsnummer/wirtschaftsidentifikationsnummer_node.html ,
  https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2024/11/Inhalte/Kapitel-3-Analysen/3-2-wirtschafts-identifikationsnummer-startet.html ,
  https://www.verwaltungsdaten-informationsplattform.de/register/61
- BRIS / e-Justice —
  https://e-justice.europa.eu/topics/registers-business-insolvency-land/business-registers-search-company-eu/general-information-find-company_en ,
  https://ec.europa.eu/digital-building-blocks/sites/pages/viewpage.action?pageId=533365899
- EUDI Wallet DE (SPRIND sandbox, EAA 2026) —
  https://www.lissi.id/blog/germanys-eudi-wallet-sandbox-is-coming-your-guide-to-getting-ready ,
  https://www.biometricupdate.com/202512/will-the-eudi-wallet-be-ready-in-2026-experts-say-probably-not

Commercial APIs:
- Moody's kompany — https://www.moodys.com/web/en/us/kyc/products/kompany.html ,
  https://kyc.kompany.com/kycapi/community/developer-news/post/germany-de-handelsregister-connection-restored (403 to fetch; wording from search index)
- North Data API — https://northdata.github.io/doc/api/ ,
  https://github.com/northdata/api/blob/master/doc/data-api-userguide/data-api-userguide.md ,
  https://datarade.ai/data-providers/north-data/profile
- handelsregister.ai — https://handelsregister.ai/en , https://handelsregister.ai/en/faq ,
  https://www.g2.com/products/handelsregister-ai/pricing
- OpenRegister.de — https://openregister.de/en/api , https://docs.openregister.de/sources/handelsregister
- Creditsafe Connect — https://www.creditsafe.com/gb/en/enterprise/integrations/company-data-api.html ,
  https://businessdataguide.com/blog/jurisdictions/germany-company-search-guide
- OpenCorporates (DE dump ~2018, pricing) — https://opencorporates.com/pricing/ ,
  https://api.opencorporates.com/

Indirect / adjacent:
- GLEIF (>3.02M active LEIs Q1 2026; DE renewal 74.5%) —
  https://www.gleif.org/en/newsroom/blog/the-lei-in-numbers-active-lei-population-surpasses-3-million-in-q1-2026
- OffeneRegister.de mirror (frozen 2019-02-01) —
  https://www.opensanctions.org/datasets/de_offeneregister/
- Overview guides (secondary, for cross-check only): boniforce.de/unternehmensregister-api-2026/,
  zephira.ai germany-handelsregister guide, businessdataguide.com germany-company-search-guide.

### Caveats
- kompany DE "fees zeroed" + "live from official register": the developer-news page 403'd my
  fetch; wording is from the search index → [INFER-secondary]. Verify on the live page before
  relying on it in a decision.
- Scraper-as-API vendors (handelsregister.ai, OpenRegister) self-describe coverage; not
  independently verified. ToS-grey re: portal Nutzungsordnung.
- Commercial pricing beyond North Data's published tiers is sales-quote only.
