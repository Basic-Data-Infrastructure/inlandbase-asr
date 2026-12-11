# VIES (VAT Information Exchange System) — research notes

How to validate an EU VAT identification number against the **VIES** service run by the
European Commission (DG TAXUD). VIES is a *search engine, not a database*: it relays each
query to the relevant member-state tax authority in real time. Companion to
[`docs/ai/research/kvk-api-research.md`](kvk-api-research.md) (KVK = Dutch companies) and the KBO
research (Belgian companies) — VIES is the pan-EU layer that confirms a VAT number is
*valid for intra-Community trade*, across all member states. Same two-track method:

- **Track 1** — what the old Poort8 experiment
  (`/Users/hartmut/workspaces/BDI/Poort8.Dataspace.CTN`, read-only) actually did.
  **Historical**, concept-only, not a copy/paste source.
- **Track 2** — what the current official VIES service (REST + legacy SOAP) says today.
  **Authoritative.**

Downloaded specs (offline reference) live in `docs/ai/research/vies/`:
- `checkVatService.wsdl` — production SOAP contract (`checkVat`, `checkVatApprox`).
- `checkVatTestService.wsdl` — test SOAP contract + the canonical fault-code list.

VIES publishes **no OpenAPI/Swagger** for its REST facade (every probed spec path 404s);
the **SOAP WSDL is the only formal contract**, and the REST endpoints are a thin JSON
mirror of it. Response shapes below were captured by calling the live REST API once.

---

## TL;DR

- **Poort8 has a real, live VIES integration** — it calls the **REST** facade, endpoint
  `POST check-vat-number`, to confirm a VAT number is valid and (optionally) read the
  trader name
  ([`ViesService.cs:22,65`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
- **What Poort8 sends & keeps:** it splits an `euVatNumber` into `countryCode` (first 2
  chars) + `vatNumber` (rest), POSTs `{countryCode, vatNumber}`, and keeps only two fields
  from the response — `valid` → `IsValid` and `name` → `TraderName`
  ([`ViesService.cs:62-84`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
  It models the full response (`traderName/Street/PostalCode/City/CompanyType` + fuzzy
  `*Match` results) but discards everything except `valid` and `name`
  ([`ViesResponse.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/ViesResponse.cs)).
  Purpose: a `VatCheck` verification during org onboarding/provisioning
  ([`OrganizationProvisioningService.cs:187`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs),
  [`VerificationsService.cs:141`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Verifications/VerificationsService.cs)).
- **Official channel today, by need:**
  - Validate ONE EU VAT number, get `valid` + (per-MS) name/address → **REST
    `POST /rest-api/check-vat-number`** (what Poort8 uses) or **SOAP `checkVat`**.
  - Same, **plus** a *consultation number* to prove to a tax authority that you checked →
    supply your own requester VAT (`requesterMemberStateCode`/`requesterNumber` in REST,
    `requesterCountryCode`/`requesterVatNumber` in SOAP `checkVatApprox`).
  - Check whether a member state's database is reachable *before* querying → **REST
    `GET /rest-api/check-status`**.
- **Auth model:** **none.** No API key, no token, no signup. The service is **free** and
  public. Poort8 sets only a `BaseAddress` and sends no auth header
  ([`ViesService.cs:21-22`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
- **Cost:** free. Constraint is a **fair-use policy** enforced by **IP/VAT blocking on
  abuse** (documented error codes `IP_BLOCKED`, `VAT_BLOCKED`), plus per-MS and global
  concurrency caps (`MS_MAX_CONCURRENT_REQ`, `GLOBAL_MAX_CONCURRENT_REQ`). Cache and
  throttle. Legal basis: Council Regulation (EC) No 904/2010, art. 31
  ([`checkVatService.wsdl`](vies/checkVatService.wsdl)).

**Top 3 quirks:**
1. **Errors come back as HTTP 200 with an error body, not an HTTP error status.** A bad
   input returns `200 OK` + `{"actionSucceed":false,"errorWrappers":[{"error":"INVALID_INPUT"}]}`
   (verified live). Poort8 branches only on `response.IsSuccessStatusCode`
   ([`ViesService.cs:70`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)),
   so application-level errors slip through as a "successful" deserialize — the
   `errorWrappers` shape is never handled. Check `valid`/`errorWrappers`, not the status.
2. **The consultation number only appears if you send a requester VAT.** `requestIdentifier`
   is `""` for a bare `{countryCode, vatNumber}` call and only populated (e.g.
   `WAPIAAAAZ9Slz1Qr`) when `requesterMemberStateCode`/`requesterNumber` are supplied
   (both verified live). Poort8 never sends them, so it can never produce the audit-proof
   number VIES exists to give.
3. **Name/address are per-member-state and frequently `"---"` or absent.** Several MS
   withhold name/address for data-protection reasons; the trader-match (`traderName*`)
   fields stay `NOT_PROCESSED` unless you send trader data via `checkVatApprox`. Live BE
   returns a `name`+`address` but `traderName` = `"---"`. Don't rely on VIES for
   enrichment — treat `name` as best-effort.

---

## Track 1 — Poort8 experiment (historical)

A **full VIES REST client with caching, client-side validation and (coarse) error
mapping**, wired as a `VatCheck` onboarding verification.

### Which VIES data is pulled

Endpoint: `POST https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number` —
the REST facade, one VAT number per call
([`ViesService.cs:22,65`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).

Request body sent: `{ countryCode, vatNumber }`, where `euVatNumber` is split into
`countryCode = euVatNumber[..2]` and `vatNumber = euVatNumber[2..]`
([`ViesService.cs:62-68`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
**No requester fields** are sent.

Fields actually consumed into the app's `VatCheckResult`
([`IViesService.cs:8-13`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/IViesService.cs),
[`ViesService.cs:80-84`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)):

- `valid` → `IsValid`
- `name` → `TraderName`

The response model `ViesResponse` maps *much more* than is used — `requestDate`,
`requestIdentifier`, `address`, `traderName`, `traderStreet`, `traderPostalCode`,
`traderCity`, `traderCompanyType`, and five fuzzy `*Match` results with a
`VALID/INVALID/NOT_PROCESSED` enum — but these are deserialized and then discarded
([`ViesResponse.cs:5-31`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/ViesResponse.cs)).
Useful as a map of what `check-vat-number` returns.

**Consumers:** two paths call `CheckVat`:
- `OrganizationProvisioningService` runs it for a `VatCheck` verification during org
  onboarding — `Approved` if `IsValid`, else `Rejected`; the trader name is stored as
  evidence (`"Trader name from VIES: {…}"`)
  ([`OrganizationProvisioningService.cs:186-203`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
- `VerificationsService.CheckOrganizationVat` re-runs the same check on demand
  ([`VerificationsService.cs:137-158`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Verifications/VerificationsService.cs)).

Note Poort8 has sibling `KvKService`, `KboService`, `GleifService` alongside VIES — VIES
is the VAT-validity layer, the others resolve company identity in NL/BE/globally.

### Which VIES product

- **Product:** VIES **REST** facade, `check-vat-number`. No SOAP, no `check-status`, no
  `checkVatApprox`.
- **Base URL (hardcoded):** `https://ec.europa.eu/taxation_customs/vies/rest-api/`
  ([`ViesService.cs:22`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)),
  path `check-vat-number`
  ([`ViesService.cs:65`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).

### Quirks / workarounds in Poort8's usage

- **No auth** — only `BaseAddress` set, no headers, no key; matches VIES being keyless
  ([`ViesService.cs:21-22`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
- **Named HttpClient `"Vies"`** via `IHttpClientFactory`
  ([`ViesService.cs:21`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs));
  registered as a singleton in
  [`Program.cs:96`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.CoreManager/Program.cs).
  No Polly/retry — a single `PostAsJsonAsync`, no backoff (VIES timeouts/`MS_UNAVAILABLE`
  are not retried).
- **Client-side validation before the call:** rejects empty/whitespace, then requires
  `^[A-Z]{2}[A-Za-z0-9]+$` (2-letter country code + alphanumerics) or short-circuits with
  an error and never hits the API
  ([`ViesService.cs:31-41,87`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
  Looser than the official SOAP pattern (`[0-9A-Za-z\+\*\.]{2,12}` for the number part).
- **HybridCache, 4-hour TTL**, keyed `Vies-VatCheck-{euVatNumber}` — dedupes calls and
  respects fair-use
  ([`ViesService.cs:11,45-51`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
- **Error mapping is coarse:** only `!IsSuccessStatusCode` → generic
  `"VIES API error: {StatusCode}"`
  ([`ViesService.cs:70-74`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/ViesService.cs)).
  Because VIES returns application errors as **HTTP 200 + `errorWrappers`** (see quirk #1),
  an `INVALID_INPUT`/`MS_UNAVAILABLE` deserializes into a `ViesResponse` with default
  fields (`valid=false`) rather than surfacing the real cause.
- **Requester fields omitted** — so `requestIdentifier` (consultation number) is always
  empty and the `traderName*`/`*Match` fields never populate (see quirks #2, #3). Poort8
  gets validity + a best-effort name, nothing archivable.
- **Test approach (informative):** `ViesServiceTests` uses a fake `HttpMessageHandler`
  with canned JSON (a valid BE `SA BRUSSELS AIRLINES NV` fixture and an invalid `"---"`
  fixture) plus one `Skip`-gated live test against real BE VAT `BE0439291125`
  ([`ViesServiceTests.cs:82-168`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/ViesServiceTests.cs)).
  Integration tests swap in a `FakeViesService` returning a fixed valid result
  ([`FakeViesService.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.API.IntegrationTests/Fakes/FakeViesService.cs)).
- History: single squashed "Initial import" commit — no incremental intent to mine.

---

## Track 2 — current official VIES service (authoritative)

VIES exposes two channels for the same underlying check. Shared facts:

- **Auth:** none. No key, no signup. **Free**, public.
- **Legal basis / permitted use:** confirming a counterparty's VAT number for
  intra-Community supply (Council Regulation (EC) No 904/2010, art. 31). Bulk
  extraction/retransmission is expressly forbidden by the service disclaimer
  ([`checkVatService.wsdl`](vies/checkVatService.wsdl)).
- **Fair use:** enforced by **IP/VAT blocking on abuse** and concurrency caps — see the
  fault codes below. No published quota; cache and throttle (Poort8 uses a 4h cache).
- **Data caveat:** VIES is a *search engine, not a database* — it relays to national
  databases, which may be down for backups (`MS_UNAVAILABLE`) and may withhold name/address
  for data-protection reasons
  ([Your Europe — Check a VAT number](https://europa.eu/youreurope/business/taxation/vat/check-vat-number-vies/index_en.htm)).

### Product A — REST facade (the one Poort8 uses)

Base: `https://ec.europa.eu/taxation_customs/vies/rest-api/`. JSON in/out. No OpenAPI
published (spec paths 404). Shapes below verified by one live call each (2026-07-11).

- **`POST /check-vat-number`** — validate one VAT number.
  - Request: `{ "countryCode", "vatNumber", "requesterMemberStateCode"?, "requesterNumber"? }`.
  - Response (success): `{ countryCode, vatNumber, requestDate, valid, requestIdentifier,
    name, address, traderName, traderStreet, traderPostalCode, traderCity,
    traderCompanyType, traderNameMatch, traderStreetMatch, traderPostalCodeMatch,
    traderCityMatch, traderCompanyTypeMatch }`. `requestIdentifier` (the **consultation
    number**) is non-empty **only** when requester fields are supplied. The `*Match` fields
    are `VALID/INVALID/NOT_PROCESSED` and stay `NOT_PROCESSED` unless you also send trader
    values to match against.
  - Response (error): **HTTP 200** + `{ "actionSucceed": false, "errorWrappers": [ {
    "error": "INVALID_INPUT" } ] }` — *not* an HTTP error status (verified).
- **`GET /check-status`** — member-state availability. Response: `{ "vow": { "available":
  true }, "countries": [ { "countryCode", "availability" } ] }` where `availability` is
  `Available`/`Unavailable` (verified — e.g. `CZ`/`SI` were `Unavailable`). Note pseudo-MS
  codes: `EL` (Greece), `XI` (Northern Ireland, post-Brexit).
- **`GET /ms/{ms}/vat/{vat}`** — an alternate GET form of the check. **Different response
  shape**: `{ isValid, requestDate, userError, name, address, requestIdentifier,
  originalVatNumber, vatNumber, viesApproximate: { name, street, postalCode, … } }`
  (verified). `userError` carries `VALID` or an error code. Prefer `check-vat-number` for
  consistency with the SOAP contract; this variant's field names diverge.

### Product B — SOAP legacy service (the formal contract)

The original, still-live service and the **only channel with a published schema**.

- **WSDL:** `https://ec.europa.eu/taxation_customs/vies/checkVatService.wsdl` (mirror at
  `.../vies/services/checkVatService.wsdl`) — **downloaded** to
  [`vies/checkVatService.wsdl`](vies/checkVatService.wsdl).
- **Endpoint:** `http://ec.europa.eu/taxation_customs/vies/services/checkVatService`.
- **Operations:**
  - `checkVat` — input `{ countryCode, vatNumber }`, output `{ countryCode, vatNumber,
    requestDate, valid, name, address }`.
  - `checkVatApprox` — adds trader inputs `{ traderName, traderCompanyType, traderStreet,
    traderPostcode, traderCity }` and optional requester `{ requesterCountryCode,
    requesterVatNumber }`; output adds the `trader*` echoes, the five `*_Match` results,
    and the **`requestIdentifier` consultation number** (populated only with requester VAT).
    "If you want to be able to prove … that you checked a given VAT number at a given time,
    keep this consultation number."
- **Input patterns (from the WSDL):** `countryCode` must match `[A-Z]{2}`; `vatNumber`
  must match `[0-9A-Za-z\+\*\.]{2,12}`.

### Fault / error codes (authoritative list)

From the WSDL disclaimer + the test-service code map
([`checkVatService.wsdl`](vies/checkVatService.wsdl),
[`checkVatTestService.wsdl`](vies/checkVatTestService.wsdl)):

- `INVALID_INPUT` — bad country code or empty VAT number.
- `INVALID_REQUESTER_INFO` — bad requester country/VAT.
- `SERVICE_UNAVAILABLE` — VIES network/app error; retry later.
- `MS_UNAVAILABLE` — the member-state database is not replying; check `check-status`.
- `TIMEOUT` — no reply within the allocated window.
- `VAT_BLOCKED` / `IP_BLOCKED` — the queried VAT or **your IP** has been blocked (abuse).
- `GLOBAL_MAX_CONCURRENT_REQ` / `GLOBAL_MAX_CONCURRENT_REQ_TIME` — global concurrency cap.
- `MS_MAX_CONCURRENT_REQ` / `MS_MAX_CONCURRENT_REQ_TIME` — per-member-state concurrency cap.

### Throttling: what VIES actually sends

Observed 2026-11-23, against the REST test service and in the ASR's own operator logs.

- **The busy answer is an HTTP-200 fault body, not an HTTP status.** The test service's magic
  numbers `500`, `501`, `600` and `601` each answer `HTTP/1.1 200 OK` with
  `{ "actionSucceed": false, "errorWrappers": [ { "error": "<code>" } ] }`, naming
  `GLOBAL_MAX_CONCURRENT_REQ`, `GLOBAL_MAX_CONCURRENT_REQ_TIME`, `MS_MAX_CONCURRENT_REQ` and
  `MS_MAX_CONCURRENT_REQ_TIME` respectively. The `_TIME` variants are documented nowhere beyond their
  names; the ASR treats them as the same cap.
- **No wait time is given.** None of those answers carries a `Retry-After` header, and the body has
  no wait field. Neither the WSDL disclaimer nor the Your Europe page documents one.
- **The ASR's `vies-service-busy` failures on acc and preview were fault bodies.** Every
  `vies-service-busy` failure in the 72 hours of `ctn-asr-api` logs up to 2026-11-23 has no
  `WebApplicationException` cause, which an HTTP 429 would have carried. The log line then named only
  the reason code, so which of the caps VIES hit is not recoverable from those logs. The step now logs
  the raw answer for every failed attempt.
- **HTTP 429 and `Retry-After` were not observed.** Neither the test service nor the logged failures
  showed one, but a 429 could come from the service or the HTTP gateway in front of it. The step treats
  a 429 as busy and honours a `Retry-After` (seconds or an HTTP date) up to `vies.retry.max-wait` as a
  defensive measure. HTTP 409 is not a VIES throttling answer.
- **Handling in the ASR.** A concurrency cap with no wait time means the member state's VIES is full
  for every caller, so the step pauses `vies.retry.busy-backoff` (seconds, growing per attempt)
  rather than the sub-second `vies.retry.backoff`, within the Enrichment Run's step timeout.

### Test service & test data (for offline/dev building)

- **Test WSDL:** `https://ec.europa.eu/taxation_customs/vies/checkVatTestService.wsdl`
  — **downloaded** to [`vies/checkVatTestService.wsdl`](vies/checkVatTestService.wsdl).
- **Magic test VAT numbers** (send as `vatNumber`, any country code) drive deterministic
  responses: `100` = valid, `200` = invalid, `201` = `INVALID_INPUT`, `202` =
  `INVALID_REQUESTER_INFO`, `300` = `SERVICE_UNAVAILABLE`, `301` = `MS_UNAVAILABLE`, `302`
  = `TIMEOUT`, `400` = `VAT_BLOCKED`, `401` = `IP_BLOCKED`, `500` = `GLOBAL_MAX_CONCURRENT_REQ`,
  `501` = `GLOBAL_MAX_CONCURRENT_REQ_TIME`, `600` = `MS_MAX_CONCURRENT_REQ`, `601` =
  `MS_MAX_CONCURRENT_REQ_TIME`.

### VAT number formats & the KBO/KVK bridge

- Every EU VAT number = **2-letter prefix + country-specific body** (digits, sometimes
  letters, variable length). Prefix matches the ISO country code **except Greece = `EL`**;
  Northern Ireland uses **`XI`**
  ([EU VAT number formats](https://europa.eu/youreurope/business/taxation/vat/check-vat-number-vies/index_en.htm)).
- **Belgium:** the VAT number is the **KBO/BCE enterprise number** with a `BE` prefix
  (`BE` + 10 digits, e.g. `BE0439291125`) — the join to the KBO research. So a Belgian VAT
  check and a KBO lookup key off the same underlying number.
- **Netherlands:** `NL` + 9 digits + `B` + 2 digits (embeds a literal `B`). The RSIN/KVK
  identifiers from the KVK research are related-but-distinct — see
  [`docs/ai/research/kvk-api-research.md`](kvk-api-research.md).

---

## Quirks & gotchas (consolidated)

1. **Application errors are HTTP 200.** Errors ride in `{"actionSucceed":false,
   "errorWrappers":[{"error":"…"}]}` (REST) or a SOAP fault, not an HTTP status. Never gate
   only on `IsSuccessStatusCode` (Poort8 does — quirk it inherits).
2. **Consultation number requires a requester VAT.** No `requesterMemberStateCode`/
   `requesterNumber` (REST) or `requesterCountryCode`/`requesterVatNumber` (SOAP
   `checkVatApprox`) → `requestIdentifier` is empty. You need it to prove a check to a tax
   authority.
3. **Name/address are per-MS and often `"---"` or missing** (data protection / MS choice).
   `traderName*` match fields stay `NOT_PROCESSED` unless you send trader data. Don't treat
   VIES as an enrichment source; it's a *validity* oracle.
4. **No auth, but strict fair use.** Free and keyless, yet abuse → `IP_BLOCKED`/`VAT_BLOCKED`
   and concurrency caps. Cache aggressively (4h in Poort8), throttle, don't poll.
5. **`MS_UNAVAILABLE` is normal.** National databases go down for backups. Call
   `GET /check-status` first, and retry transient `SERVICE_UNAVAILABLE`/`TIMEOUT`
   (Poort8 does neither).
6. **No OpenAPI for REST.** The SOAP **WSDL is the authoritative contract**; REST is an
   undocumented JSON mirror whose `GET /ms/{ms}/vat/{vat}` variant even uses *different*
   field names (`isValid`, `userError`, `viesApproximate`) than `check-vat-number`.
7. **Pseudo country codes:** Greece = `EL` (not `GR`), Northern Ireland = `XI`. A naive
   ISO-code check rejects valid Greek/NI VAT numbers.
8. **VIES ≠ company register.** It confirms a VAT number is valid for intra-EU trade; it
   does not resolve full legal identity. Pair it with KVK (NL) / KBO (BE) / GLEIF for
   identity; VIES for VAT validity. For BE the VAT body *is* the KBO number.

---

## Downloaded specs

Both from `https://ec.europa.eu/taxation_customs/vies/`, WSDL 1.1 / SOAP:

- `docs/ai/research/vies/checkVatService.wsdl` — production SOAP contract, operations
  `checkVat` + `checkVatApprox`, input patterns and fault-code documentation (~11 KB).
- `docs/ai/research/vies/checkVatTestService.wsdl` — test SOAP contract; carries the
  canonical magic-test-number → response/fault map (~9 KB).

No OpenAPI/Swagger exists for the REST facade (all spec paths return 404); REST response
shapes in this doc were captured from the live service on 2026-07-11.
