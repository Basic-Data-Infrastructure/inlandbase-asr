# GLEIF (Global Legal Entity Identifier Foundation) LEI acquisition — research notes

How to resolve a company's **LEI** (Legal Entity Identifier, ISO 17442) and its
GLEIF-held entity data from the public GLEIF API (`api.gleif.org`). Companion to
[`kvk-api-research.md`](kvk-api-research.md) (KVK = Dutch business register; GLEIF = the
global LEI overlay that maps a *local* register number → a globally-unique 20-char LEI).
Same two-track method:

- **Track 1** — what the old Poort8 experiment
  (`/Users/hartmut/workspaces/BDI/Poort8.Dataspace.CTN`, read-only) actually did.
  **Historical**, concept-only, not a copy/paste source.
- **Track 2** — what the current official GLEIF API says today. **Authoritative.**

Downloaded specs / reference (offline) live in `docs/ai/research/gleif/`:
- `sample-lei-record.json` — one live `lei-records/{lei}` response (JSON:API), captured
  2026-07-11, as a field-shape reference. **GLEIF publishes no OpenAPI/Swagger spec** —
  see [Downloaded specs](#downloaded-specs).

---

## TL;DR

- **Poort8 has a real, live GLEIF integration** — it resolves a local register number to
  an LEI. It calls **GLEIF API v1**, endpoint `GET api/v1/lei-records`, filtered by
  registration authority + local register number
  ([`GleifService.cs:154-162`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)).
- **What Poort8 pulls & keeps:** from the paged `lei-records` response it extracts exactly
  **one thing** — the first record's `attributes.lei` (the 20-char LEI string)
  ([`GleifService.cs:141-142`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)).
  It models the *entire* LEI record (`GleifEntity`, addresses, `registration`, legal form,
  BIC/MIC/ISIN, parent/child relationships) but discards all of it
  ([`GleifLeiRecord.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/GleifLeiRecord.cs)).
  Purpose: enrich an organisation with its LEI during onboarding/verification
  ([`OrganizationProvisioningService.cs:79,96`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs),
  [`VerificationsService.cs:88`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Verifications/VerificationsService.cs)).
- **The relevant lookup (register number → LEI):** filter LEI records by the pair
  `filter[entity.registeredAt]=<RA code>` **and** `filter[entity.registeredAs]=<local
  number>`. RA codes are GLEIF's Registration Authority List codes:
  **`RA000463`** = NL KVK Handelsregister, **`RA000025`** = BE Crossroads Bank / KBO,
  and per-court codes for the German Handelsregister (e.g. `RA000197` = Amtsgericht Aachen).
- **Auth model:** **none.** The GLEIF API is **public, free, no API key, no signup**
  ([GLEIF API page](https://www.gleif.org/en/lei-data/gleif-api)). Contrast KVK, which
  needs an `apikey` header, a paid subscription, and a private-root TLS chain.
- **Cost:** free. **No test/sandbox environment exists** — you develop against production
  ([`GleifApiTests.cs:13-16`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/GleifApiTests.cs)).
- **Format:** JSON:API — `Content-Type: application/vnd.api+json` (verified live), records
  under `data[]`, cursor links under `links.first/next/last`, counts under
  `meta.pagination`.

**Top 3 quirks:**
1. **`registeredAs` format is not normalised** across jurisdictions, so an exact-match
   filter can miss. Live data shows Belgian numbers stored both dotted (`0896.406.593`)
   and bare (`0443959496`); Dutch numbers are bare 8-digit (`95512756`). Poort8 sends the
   local number verbatim ([`GleifService.cs:158`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)),
   so a formatting mismatch with GLEIF's stored value yields *zero* results — read as
   "no LEI" rather than an error.
2. **LAPSED / RETIRED LEIs are still returned.** Poort8 takes the first record with a
   non-null `lei` regardless of `registration.status` (ISSUED/LAPSED/RETIRED/…) or
   `entity.status` (ACTIVE/INACTIVE)
   ([`GleifService.cs:141`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)),
   so a dead LEI can be surfaced as valid. GLEIF returns these by design.
3. **No LEI checksum validation.** ISO 17442 LEIs carry an ISO 7064 mod-97-10 check, but
   Poort8 validates only the *input* (KVK 8-digit, German HRB pattern + court code) and
   trusts whatever LEI GLEIF returns
   ([`IInputValidationService.cs:111-145`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Validation/IInputValidationService.cs));
   there is no `IsValidLei`. Fine here (source of truth is GLEIF), but don't assume the
   string was verified locally.

---

## Track 1 — Poort8 experiment (historical)

Poort8 built a **full GLEIF client with EUID parsing, RA mapping, paging, caching and
JSON:API error mapping** — richer than a bare lookup.

### Which GLEIF data is pulled

Endpoint: `GET https://api.gleif.org/api/v1/lei-records?filter[entity.registeredAt]={RA}&filter[entity.registeredAs]={localNumber}&page[number]={n}&page[size]=100`
— the LEI-records search, filtered to a single legal entity by registration authority +
local register number
([`GleifService.cs:154-162`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)).

Field actually consumed:

- `data[].attributes.lei` → the LEI string, returned as `LeiLookupResult.Lei`
  ([`GleifService.cs:141-142`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs),
  [`IGleifService.cs:8-12`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/IGleifService.cs)).
  Poort8 picks the **first** record whose `lei` is non-null and stops.

The response model `GleifLeiRecord` maps *far more* than is used — full `GleifEntity`
(legalName, otherNames, legal + HQ + other addresses, `registeredAt`/`registeredAs`,
jurisdiction, category, `legalForm` ELF code, entity `status`, expiration, successor),
`GleifRegistration` (status, managingLou, corroborationLevel, validatedAt/As),
`bic`/`mic`/`ocid`/`spglobal`, and `GleifRelationships` (managing-lou, lei-issuer,
direct/ultimate parent, direct-children, managed-funds, isins) — all deserialized then
discarded ([`GleifLeiRecord.cs:11-141`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/GleifLeiRecord.cs)).
Useful as a map of what a lei-record returns. (Note: the live API also returns a `gem`
field not present in this model; extra JSON is ignored on deserialize.)

**Consumers:**
- `OrganizationProvisioningService.ProvisionOrganizationAsync` — for **NL and DE** it kicks
  off `gleifService.GetLeiByEuid(euid, ct)` to enrich the new org with its LEI; **BE skips
  LEI entirely** (`leiLookupTask = Task.FromResult(new LeiLookupResult())`, `LeiCheck`
  excluded)
  ([`OrganizationProvisioningService.cs:79,85-92,96`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
- `VerificationsService.CheckOrganizationLei` — re-runs the lookup, and on a hit **writes
  the LEI to a Keycloak org attribute `LEI`** (only if changed)
  ([`VerificationsService.cs:88-110`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Verifications/VerificationsService.cs)).

### The register-number → LEI mapping (the interesting part)

Poort8 takes an **EUID** (`{2-letter country}{court}.{localNumber}`, e.g.
`NLKVK.69599084` or a German `DE{court}.{HRB…}`), parses it, and maps country/court to a
GLEIF **RA code** ([`GleifService.cs:34-95`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)):

- **NL** → RA hardcoded **`RA000463`**; local number validated as 8-digit KVK
  ([`GleifService.cs:65-72`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)).
- **DE** → local number validated against the HRB pattern, court code looked up in a
  bespoke `GermanCourts.CourtInformation` dictionary that maps each XJustiz court code to
  its GLEIF authority (e.g. `R3101` Amtsgericht Aachen → `RA000197`); RA taken from
  `courtInformation.GleifAuthority`
  ([`GleifService.cs:73-90`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs),
  [`GermanCourts.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GermanCourts.cs)).
- **BE** → not wired into `GetLeiByEuid` (default branch returns "country not supported");
  BE onboarding never calls GLEIF. The correct RA for KBO would be **`RA000025`** (see
  Track 2) if this were extended.

### Quirks / workarounds in Poort8's usage

- **No auth at all** — `HttpClient` gets only `BaseAddress = https://api.gleif.org/`; no
  key header, no config ([`GleifService.cs:14,31`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)).
- **Named HttpClient `"Gleif"`** via `IHttpClientFactory`
  ([`GleifService.cs:26`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)),
  registered as a **singleton** `IGleifService`→`GleifService` with a plain
  `AddHttpClient()` ([`Program.cs:45,95`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.CoreManager/Program.cs)).
  No Polly/retry/backoff — one `GetAsync` per page.
- **Pagination loop:** walks pages (`page[size]=100`) until it finds a record with a
  non-null `lei` **or** `links.next` is empty; returns the first LEI, else null
  ([`GleifService.cs:120-152`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)).
- **HybridCache, 4-hour TTL**, key `Gleif-LeiRecords-{RA}-{localNumber}`
  ([`GleifService.cs:13,99-104`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)) —
  not for cost (API is free) but to dampen request volume against the rate limit.
- **Client-side input validation before the call:** invalid country/court/number
  short-circuits with a message and never hits the API
  ([`GleifService.cs:38-95`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs)).
  No LEI-format/checksum validation (quirk #3).
- **Error mapping:** non-2xx → parse JSON:API
  `{ "errors": [ { status, title, detail, source: { parameter } } ] }`
  (`GleifErrorResponse`), join into a message, wrap in `GleifApiException`, surface as
  `LeiLookupResult.Error`
  ([`GleifService.cs:164-205`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GleifService.cs),
  [`GleifLeiRecord.cs:167-180`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/GleifLeiRecord.cs)).
  Empty `data[]` is **not** an error — it maps to "no LEI found" (`LeiFound == false`).
- **Test approach (informative):** two suites. `GleifServiceTests` uses a
  `FakeHttpMessageHandler` with canned JSON:API bodies (offline). `GleifApiTests` hits the
  **production** API and is `Assert.Skip`-gated (manual only), with real anchors —
  ING `33031431`, Rabobank `30046259`, ABN AMRO `34334259`, a German Aachen (`R3101`)
  company resolving to LEI `724500XQ0D59JOI0P785`. Its class comment states
  *"GLEIF does not have a test environment … free … no authentication … Rate limit: 60
  requests per minute per user"*
  ([`GleifApiTests.cs:12-17,62-108`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/GleifApiTests.cs)).
- History: single squashed "Initial import" commit — no incremental intent to mine.

---

## Track 2 — current official GLEIF API (authoritative)

One public product, versioned `v1`, serving GLEIF **Golden Copy** LEI data.

- **Product:** *GLEIF API* ([gleif.org/en/lei-data/gleif-api](https://www.gleif.org/en/lei-data/gleif-api)).
- **Base URL:** `https://api.gleif.org/api/v1` (single environment — production; **no
  test/sandbox**).
- **Auth:** **none** — public, free, no key, no registration
  ([GLEIF API page](https://www.gleif.org/en/lei-data/gleif-api)).
- **Format:** JSON:API 1.0 — request/response media type
  **`application/vnd.api+json`** (verified live). Resources under `data[]` with
  `type`/`id`/`attributes`/`relationships`/`links`; collection paging under
  `meta.pagination` (`currentPage`, `perPage`, `total`, `lastPage`) and cursor URLs under
  `links.first/next/last`.
- **Paging params:** `page[number]` (1-based) and `page[size]` (Poort8 uses 100).
- **Rate limits:** **officially undocumented.** GLEIF's public material advertises no
  limit, but the API does throttle (HTTP 429) under load; the widely-cited figure — and the
  one Poort8's own tests assume — is **~60 requests/minute per client**
  ([`GleifApiTests.cs:16`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/GleifApiTests.cs)).
  Treat as best-effort; cache and back off. *(Exact number unverified against an official
  source — see [unverified claims](#unverified--to-confirm).)*
- **Docs:** the human docs are a **Postman collection**, not an OpenAPI file —
  `https://api.gleif.org/docs` (302 → `documenter.getpostman.com/view/7679680/SVYrrxuU`).
  A live demo/console sits at `https://api.gleif.org/demo`.

### Endpoint A — `GET /lei-records/{lei}` (single record)

Full LEI record by its 20-char LEI. Verified live (HTTP 200). Returns one `data` object
whose `attributes` carry `lei`, `entity`, `registration`, and identifier cross-refs
(`bic`, `mic`, `isin` via relationships). See `docs/ai/research/gleif/sample-lei-record.json`.

### Endpoint B — `GET /lei-records` (search / filter) — the workhorse

Paginated, filterable collection. This is what Poort8 uses and the entry point for
**register-number → LEI**. Key filters (JSON:API `filter[...]` params):

- **`filter[entity.registeredAt]`** = RA code + **`filter[entity.registeredAs]`** = local
  register number → **the KVK/KBO/HRB-number → LEI mapping.** Verified live: e.g.
  `filter[entity.registeredAt]=RA000463&filter[entity.registeredAs]=95512756` returns the
  single NL entity.
- `filter[entity.legalName]` — exact legal-name match.
- `filter[entity.legalAddress.country]` / `filter[entity.jurisdiction]` — ISO country.
- `filter[bic]`, `filter[isin]`, `filter[mic]` — resolve LEI from a market identifier.
- `filter[lei]=lei1,lei2,…` — bulk fetch, **max 200 LEIs per request**.
- `filter[entity.status]` (ACTIVE/INACTIVE), `filter[registration.status]`
  (ISSUED/LAPSED/RETIRED/…) — narrow to live records (Poort8 does **not** use these, hence
  quirk #2).

Response `attributes.entity` fields (see sample JSON): `legalName{name,language}`,
`otherNames[]`, `legalAddress` + `headquartersAddress` (`addressLines[]`, `city`, `region`,
`country`, `postalCode`), `registeredAt{id,other}` (the RA code), `registeredAs` (the local
register number — see quirk #1 on formatting), `jurisdiction`, `category`,
`legalForm{id}` (ELF code, e.g. `54M6`), `status`, `expiration{date,reason}`,
`successorEntity`. `attributes.registration`: `status`, `initialRegistrationDate`,
`lastUpdateDate`, `nextRenewalDate`, `managingLou`, `corroborationLevel`
(e.g. `FULLY_CORROBORATED`), `validatedAt{id}`/`validatedAs`.

### Endpoint C — `GET /registration-authorities` (RA code lookup)

The list that turns a national register into an RA code for the `entity.registeredAt`
filter — 1071 authorities (verified live). `GET /registration-authorities/{code}` returns
one, with `internationalName`, `localName`, `internationalOrganizationName`, `website`,
`jurisdictions[]`. Verified live:

- **`RA000463`** — "Business Register" / "Handelsregister", *The Netherlands Chamber of
  Commerce (Kamer van Koophandel)*, NL. (Matches Poort8's hardcoded NL RA.)
- **`RA000025`** — "Crossroad Bank of Enterprises" / *Kruispuntbank van Ondernemingen /
  Banque-Carrefour des Entreprises*, BE. **This is the RA for Belgian KBO numbers** — the
  one to use if extending the [KBO track](kvk-api-research.md) into GLEIF. (Beware:
  `RA000027` is *Benin*, not Belgium.)
- German Handelsregister courts have per-court RA codes (`RA000197` Aachen …); Poort8's
  `GermanCourts` table is a court-code → RA map for exactly this.

### Endpoint D — fuzzy / autocomplete search (name → LEI)

- `GET /fuzzycompletions?field=entity.legalName&q=<text>` — fuzzy name completions;
  verified live (HTTP 200), each hit carries a `relationships.lei-records` link to the LEI.
  Use when you have a name but no register number.
- `GET /autocompletions?field=fulltext&q=<text>` — prefix autocomplete (documented in the
  Postman collection).

### Endpoint E — relationship endpoints (Level 2 data, brief)

Corporate hierarchy, exposed as JSON:API relationship links on each record
(`relationships.direct-parent`, `ultimate-parent`, `direct-children`, `managing-lou`,
`lei-issuer`, `isins`, `managed-funds`)
([`GleifLeiRecord.cs:117-137`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/GleifLeiRecord.cs)).
Follow e.g. `GET /lei-records/{lei}/direct-parent`. **Level-2 (parent/child) data is
optional** — where a company reports no parent, GLEIF returns a *reporting-exception* link
instead of a relationship (seen live: `direct-parent-reporting-exception`). Don't assume
parents exist.

### LEI format (ISO 17442)

20 characters, `[A-Z0-9]`: chars 1–4 = LOU prefix, 5–6 reserved (`00`), 7–18 entity part,
19–20 = check digits (ISO 7064 **mod 97-10**). Poort8's tests assert
`^[0-9A-Z]{20}$` and length 20 but do **not** verify the checksum
([`GleifApiTests.cs:75-76`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/GleifApiTests.cs)).

---

## Quirks & gotchas (consolidated)

1. **No auth, no cost, no sandbox.** Public production API only; free; no key. The polar
   opposite of KVK (paid, `apikey` header, private-root TLS, test env). Develop straight
   against prod ([`GleifApiTests.cs:13-16`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/GleifApiTests.cs)).
2. **`registeredAs` not normalised** across registers (dotted vs bare, leading zeros) — an
   exact-match filter can silently return zero rows → misread as "no LEI". Normalise both
   sides or fall back to name/fuzzy search. (quirk #1)
3. **LAPSED/RETIRED LEIs are returned** by default; add `filter[registration.status]` /
   `filter[entity.status]` if you need only live entities. Poort8 doesn't. (quirk #2)
4. **JSON:API media type** `application/vnd.api+json`; filters are `filter[path]=value`,
   paging is `page[number]`/`page[size]`. Not a plain REST/HAL shape.
5. **Rate limit is undocumented but real** (429s); ~60 req/min is the working assumption.
   Cache aggressively (Poort8: 4h TTL).
6. **RA code is the join key**, and the number space is jurisdiction-specific:
   `RA000463` NL-KVK, `RA000025` BE-KBO, per-court German RAs. Don't confuse the *court*
   code (XJustiz, e.g. `R3101`) with the GLEIF *RA* code (`RA000197`) — Poort8 keeps a
   translation table ([`GermanCourts.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/GermanCourts.cs)).
   See also [`euid-court-code-not-genericode-id`] note: the German EUID court segment is not
   the genericode internal ID either.
7. **No OpenAPI/Swagger** — docs are a Postman collection
   (`documenter.getpostman.com/view/7679680/SVYrrxuU`). Model the shapes from live
   responses (captured sample provided) rather than a machine spec.
8. **Level-2 relationship data is optional** — expect `reporting-exception` links where a
   parent/child isn't reported.
9. **No client-side LEI checksum** in Poort8 — GLEIF is the source of truth, but if you
   accept an LEI from elsewhere, validate ISO 7064 mod-97-10 yourself.
10. **BE never calls GLEIF in Poort8** — the wiring exists for NL/DE only; extending to BE
    means adding the `RA000025` branch.

---

## Downloaded specs

**GLEIF publishes no OpenAPI/Swagger document** (probed `swagger.json`, `openapi.json`,
`/api/v1/openapi.json`, `/swagger/v1/swagger.json` → all 404; `/docs` 302-redirects to a
Postman collection). In lieu of a machine spec:

- `docs/ai/research/gleif/sample-lei-record.json` — one live `GET /api/v1/lei-records/{lei}`
  response (NL entity, LEI `8945002ADMFIHS0BK948`), captured 2026-07-11, JSON:API
  (`application/vnd.api+json`), ~2.4 KB. Field-shape reference for the record model.

Primary online references (cite these, no offline copy):
- GLEIF API overview — https://www.gleif.org/en/lei-data/gleif-api
- API docs (Postman collection) — https://documenter.getpostman.com/view/7679680/SVYrrxuU
- Live demo/console — https://api.gleif.org/demo

---

## Unverified / to confirm

- **Rate limit "60 req/min per user"** comes from Poort8's test comment
  ([`GleifApiTests.cs:16`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/GleifApiTests.cs)),
  not an official GLEIF page; GLEIF's public copy claims no limit, yet 429s occur in
  practice. No rate-limit headers were exposed on the responses I inspected. Confirm the
  exact throttle against the Postman docs or by observing `429`/`Retry-After` under load
  before relying on a number.
- **`filter[country]` on `/registration-authorities`** did not filter in my live test
  (returned the full 1071); use `/registration-authorities/{code}` by known code, or filter
  `lei-records` by `entity.jurisdiction` and read back `registeredAt`.
