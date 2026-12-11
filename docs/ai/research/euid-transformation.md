# EUID Construction from National Business-Register Identifiers (NL / BE / DE)

*Research for CNCL-BDI / asr-service. No product code modified.*
*Date: 2026-07-09*

## Question

For an EU-dataspace onboarding intake that already holds `(national business-register identifier, country)`,
can we mint the company's **EUID** (European Unique Identifier, the ISO 6523 / BRIS form) by a **deterministic,
offline string transformation**, or does it need an external lookup / mapping table? Answered per country for
**NL (KvK)**, **BE (KBO/BCE)**, **DE (HRB)**, plus the German court-code sub-problem and the authoritative sources.

---

## 1. EUID format / structure (BRIS, per the Implementing Regulations)

The EUID is defined by the Business Registers Interconnection System (BRIS) legislation:
Directive 2012/17/EU → **Commission Implementing Regulation (EU) 2015/884** (Annex), repealed and re-enacted by
**(EU) 2020/2244**, in turn replaced by **(EU) 2021/1042**. Structure is unchanged across the chain and is
**ISO 6523-compliant**.

**Grammar (concatenated string):**

```
<CC><REGISTER-ID>.<REGISTRATION-NUMBER>[.<verification-digit>]
```

| Segment | Content | Notes |
|---|---|---|
| `CC` | Country code, ISO 3166-1 alpha-2 (Greece = `EL`) | e.g. `NL`, `BE`, `DE` |
| `REGISTER-ID` | Identifier of the specific register/court that holds the entry | fixed per-country token (NL/BE) or a per-court code (DE) |
| `.` | Separator | literal dot between register-id and registration number |
| `REGISTRATION-NUMBER` | The entity's number within that register | e.g. `HRB116737`, KvK `73377309` |
| `.verification-digit` | **Optional** check digit | not used by NL/BE/DE in practice |

Canonical worked example (North Data): **`DEK1101R.HRB116737`** — `DE` = Germany, `K1101R` = Hamburg
Handelsregister, `HRB116737` = the register number.

**Key point:** the whole EUID is a mechanical concatenation. The only country-varying difficulty is obtaining the
`REGISTER-ID` segment. For NL and BE that segment is a **single constant token**; for DE it is a **per-court code**
that is *not* recoverable from the HRB number alone.

---

## 2. Per-country findings

### NL — KvK (Kamer van Koophandel)

- **Register-ID token:** constant **`NHR`** (Nederlands Handelsregister).
- **Registration number:** the **8-digit KvK number** — the same value held at intake. (Not the 9-digit RSIN;
  see caveat below.)
- **EUID:** `NL` + `NHR` + `.` + `<8-digit KvK>` → **`NLNHR.73377309`**.
- **Transform:** `"NLNHR." + kvkNumber`. Pure concatenation, zero lookup.
- **Verdict: FREE deterministic offline transform. Demo-ready.**
- **Caveat (documented conflict):** some secondary/business-advice pages state "for BRIS/EUID use the RSIN, not the
  KvK number." That is a misconception at the *register-identifier* level: the actual BRIS `REGISTER-ID` +
  registration-number for NL is `NHR` + the **8-digit KvK number** (the fund-xp EUID directory and the repo's own
  ADR-00011 example `NLNHR.68750110` both use the 8-digit KvK number, not the 9-digit RSIN). RSIN is a tax/legal-person
  number, orthogonal to the register key. Hold KvK → EUID is deterministic.

### BE — KBO / BCE (Kruispuntbank van Ondernemingen / Banque-Carrefour des Entreprises)

- **Register-ID token:** constant **`KBOBCE`**.
- **Registration number:** the **10-digit enterprise number**, conventionally **with the dot grouping preserved**
  (`0000.000.000`).
- **EUID:** `BE` + `KBOBCE` + `.` + `<dotted 10-digit KBO>` → **`BEKBOBCE.1529.158.212`**.
- **Transform:** `"BEKBOBCE." + kboNumberWithDots`. Pure concatenation, zero lookup.
- **Verdict: FREE deterministic offline transform. Demo-ready.**
- **Note on separators:** the published BRIS form keeps the dot grouping. The repo currently stores BE as an
  ISO 6523 `0208` identifier with separators **stripped** (`urn:iso6523:0208:0439291125`), which is the correct
  *Peppol/ISO 6523* form but not the *EUID* form. If a BE EUID string is ever required, re-insert the dot grouping
  (or accept both) — trivial and still deterministic.

### DE — HRB (Handelsregister)

- **Register-ID segment:** a **per-court code** (Registergericht), e.g. `K1101R` (Hamburg), `D2601V` (München),
  `B8535` (Mannheim). This is the crux — see section 3.
- **Registration number:** `<type><number>`, type ∈ {HRA, HRB, GnR, PR, VR, GsR}, e.g. `HRB116737`.
- **EUID:** `DE` + `<court-code>` + `.` + `<type><number>` → **`DEK1101R.HRB116737`**.
- **Transform:** requires resolving `court-name → court-code` **before** concatenation. A bare HRB number is
  ambiguous across the ~100+ Amtsgerichte, so the court segment is mandatory and **not derivable** from the number.
- **Verdict: NOT a pure concatenation.** It is deterministic **only with a court name→code mapping table**. That
  table can be bundled offline (the repo does exactly this — see below), so at runtime it is still free and offline;
  the dependency is a **build-time data artifact**, not a live API. Demo-ready **only for courts present in the table**
  and **only if the applicant's court name matches** the table key.
- **Alternative form seen in the wild (`DEUREG.…`):** Germany's central *Unternehmensregister* also emits EUIDs
  using a single register token **`UREG`** with a composite registration number (e.g. `DEUREG.HRB6913995640O`),
  which side-steps per-court codes. But the classic/prevailing BRIS form (used by e-Justice search results, North Data,
  GLEIF registration authorities) is the **per-court** form. The repo targets the per-court form, so the court-code
  mapping is required.

---

## 3. The German court-code problem

### What the EUID court segment actually is

The DE EUID court segment (`K1101R`, `D2601V`, `B8535`, `X1112R`, …) is the **register-court code** as published in
live German EUIDs. It is **NOT** the same as the XJustiz **`GDS.Gerichte`** genericode (the *general court directory*)
internal IDs:

| Court | `GDS.Gerichte` general-directory ID | EUID / register-court code |
|---|---|---|
| München | `D2601` | **`D2601V`** |
| Mannheim | `B1601` | **`B8535`** |

The register/EUID code is a *different* codelist from the general court directory: same courts, different internal IDs,
and the suffix letter is **not uniform** (München carries `V`, Hamburg/Flensburg carry `R`, many carry none). So the
code **cannot be inferred by a shape heuristic** (e.g. "append R") — it must come from the authoritative register-court
codelist verbatim.

### What `BrisCourtCodes.java` currently covers (this repo)

- `asr-service/src/main/java/nl/ctn/asr/onboarding/BrisCourtCodes.java` — a `Registergericht name → EUID court code`
  lookup. Name is normalised (trim + `Locale.ROOT` lower-case); an unmapped/blank court returns `Optional.empty()`
  (never a silent default), so an unresolvable court is *rejected at intake* rather than mis-minted.
- Data lives in the checked-in classpath CSV
  `asr-service/src/main/resources/nl/ctn/asr/onboarding/bris-court-codes.csv` (loader is fixed; filling the table is a
  data-only change). Both self-service DE intake (`CreateDeOnboardingReq.toCreateOnboardingReq()`) and the bulk import
  resolve through this one table.
- **Coverage today: 116 courts.** Scope decisions baked into the CSV header:
  - Codes are the **`XUnternehmen "Registergerichte"` codelist `XJustiz_Id` column, verbatim** (incl. trailing letter) —
    explicitly *not* `gds.gerichte`.
  - Keys are the bare location with the uniform `"Amtsgericht "` prefix stripped (intake supplies `"München"`, not
    `"Amtsgericht München"`).
  - **Only currently-valid** entries (genericode `gültigBis` empty); expired codes and successor mappings are not
    modelled (historical-EUID reconstruction deferred).
  - **Only courts keeping a company register** (Handels-/Genossenschaftsregister); pure Vereinsregister-only courts
    (Charlottenburg, Jena) excluded to avoid one-location-two-codes collisions.
- Consumed at `CreateDeOnboardingReq.java:64` — `var courtCode = BrisCourtCodes.codeFor(registerCourt).orElse("");`
  then `"DE" + courtCode + "." + registerType + registerNumber`, minted via `SchemeMint` under the BDI EUID scheme
  `urn:bdi:legal-id:euid` (which falls through to IDENTITY normalisation so the `.` separator survives —
  `org/bdinetwork/asr/common/SchemeMint.java`).

Note: `CreateDeOnboardingReq` javadoc still cites `K1101R`/`DEK1101R`; TDR-CORE-0002 describes an *earlier* state where the
court was **hard-coded `K1101R` (Hamburg)**. The current code resolves the real court via `BrisCourtCodes` — the
hard-coded stub has been replaced by the 116-court table (issue #94 fill).

### Authoritative source for the German mapping

- **KoSIT XRepository — XUnternehmen "Registergerichte" codelist**, URN
  `urn:xoev-de:xunternehmen:codeliste:registergerichte` (repo pinned **version 18**, resolved 2026-06-22 via the
  `.../gueltigeVersion` endpoint; machine-readable **genericode** download). This is the authoritative, machine-readable
  source of the register-court `XJustiz_Id` codes that equal the EUID court segment. `gds.gerichte` must NOT be used.
- Off-the-shelf full mapping shortcut: **OffeneRegister.de** bulk data emits each company's `company_number` already in
  court-code form (e.g. `K1101R_HRB150148`), so the DE EUID is directly derivable per-record without a separate
  name→code lookup — useful for batch enrichment (per the enrichment-architecture doc).

---

## 4. Authoritative, machine-readable sources (URLs)

**EU legislation (EUID structure):**
- Commission Implementing Regulation (EU) **2015/884** — https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32015R0884
- (EU) **2021/1042** (current, in the 2015/884 → 2020/2244 → 2021/1042 chain) —
  https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32021R1042

**BRIS / EUID portal (per-country register identifiers, live EUID lookup):**
- EU e-Justice — Business registers, search for a company in the EU —
  https://e-justice.europa.eu/topics/registers-business-insolvency-land/business-registers-search-company-eu_en
- EU e-Justice — Business registers in DE —
  https://e-justice.europa.eu/topics/registers-business-insolvency-land/business-registers-eu-countries/de_en

**German register-court codes (authoritative for the DE court segment):**
- KoSIT XRepository — `urn:xoev-de:xunternehmen:codeliste:registergerichte` — https://www.xrepository.de/
- German central company register (Unternehmensregister, `UREG` form) — https://www.unternehmensregister.de/en

**Convenience / cross-check (secondary, not primary):**
- fund-xp EUID directory & generator (per-country register tokens + example strings) — https://fund-xp.lu/euid-search/
- North Data EUID explainer — https://blog.northdata.com/european-unique-identifier
- Wikipedia, "European Unique Identifier" — https://en.wikipedia.org/wiki/European_Unique_Identifier
- OffeneRegister.de bulk open data (DE, `company_number` already in court-code form) — https://offeneregister.de/

**Repo primary sources read:**
- `asr-service/src/main/java/nl/ctn/asr/onboarding/BrisCourtCodes.java`
- `asr-service/src/main/resources/nl/ctn/asr/onboarding/bris-court-codes.csv` (116 courts)
- `asr-service/src/main/java/nl/ctn/asr/onboarding/de/dto/CreateDeOnboardingReq.java`
- `asr-service/src/main/java/org/bdinetwork/asr/common/SchemeMint.java`
- `bdi-core/docs/arc42/09-decisions/00011-uri-based-legal-entity-identifier-scheme.md`
- `bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0002-onboarding-stores-registry-identifier-as-identifier-uri.md`
- `docs/arc42/05-building-blocks/archive/ctn-identifier-enrichment-architecture.md`

---

## 5. Bottom-line feasibility table

| Country | Transform | FREE offline deterministic? | Minimum external dependency |
|---|---|---|---|
| **NL** | `"NLNHR." + kvkNumber` (8-digit KvK) | **YES — pure concat** | none |
| **BE** | `"BEKBOBCE." + kboNumber` (10-digit, keep dots) | **YES — pure concat** | none (re-insert dots if stored stripped) |
| **DE** | `"DE" + courtCode + "." + type + number`, `courtCode = table[courtName]` | **YES at runtime, but needs a bundled court name→code table** (not pure concat) | build-time data artifact: KoSIT XUnternehmen *Registergerichte* codelist (116 courts already checked in; refresh = data-only) |

**Feasibility summary:**
- **NL and BE:** genuine FREE deterministic offline transforms — a constant register token plus the number held at
  intake. No mapping, no API, no data artifact. Demo-ready today.
- **DE:** deterministic **only via a court-name → court-code mapping**. A bare HRB number cannot yield the mandatory
  court segment, and the segment is a distinct codelist (register-court `XJustiz_Id`), *not* the general court
  directory and *not* a suffix heuristic. The repo already bundles this as an offline 116-court CSV, so at runtime it
  is still free/offline — but it is **not a pure string transform**, it depends on a maintained data table whose
  authoritative source is the KoSIT XRepository *Registergerichte* codelist, and it only works for courts present in
  the table (currently-valid, company-register-keeping courts).
