# KBO / CBE (Kruispuntbank van Ondernemingen) data acquisition — research notes

How to acquire company information from the Belgian business register — the
**Kruispuntbank van Ondernemingen** (KBO, NL) / **Banque-Carrefour des Entreprises**
(BCE, FR) / **Crossroads Bank for Enterprises** (CBE, EN), run by **FOD/SPF Economie**
(FPS Economy). Companion to [`kvk-api-research.md`](kvk-api-research.md) (KVK = the
Dutch register; same subsystem, different country). Same two-track method:

- **Track 1** — what the old Poort8 experiment
  (`/Users/hartmut/workspaces/BDI/Poort8.Dataspace.CTN`, read-only) actually did.
  **Historical**, concept-only, not a copy/paste source.
- **Track 2** — what the current official KBO/CBE channels say today. **Authoritative.**

Downloaded specs (offline reference) live in `docs/ai/research/kbo/`:
- `wsKBOPub.wsdl` — Public Search Web Service WSDL, version R018.00 (SOAP).
- `Cookbook-CBE-Public-Search-Webservice.pdf` — Public Search web-service cookbook R018.00.
- `Cookbook-CBE-Open-Data.pdf` — Open Data (bulk CSV) cookbook R018.00.

---

## TL;DR

- **Poort8's Belgian integration does NOT call the official Belgian register.** It calls
  **`https://api.kbodata.app/`**, a **third-party REST wrapper** (commercial, Bearer-token,
  now branded *crossroadsbankenterprises.com*), not any FOD Economie endpoint
  ([`KboService.cs:36-37`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).
  This is the single most important distinction in this doc: the official register offers
  **SOAP** and **bulk files**, *not* a modern REST-by-number API — the REST shape Poort8
  used is the wrapper's, not the state's.
- **What Poort8 pulls & keeps:** three separate wrapper calls per company —
  `v2/enterprise/{kbo}` (active-flag + VAT), `.../denominations` (official/social name),
  `.../address` (registered address) — keeping only **official name** and a **parsed
  address**; it rejects inactive registrations
  ([`KboService.cs:40-184`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).
  Purpose: validate & enrich a Belgian org during onboarding/provisioning
  ([`OrganizationProvisioningService.cs:84-92`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
- **Which official channel to use today, by need:**
  - **Bulk / offline / free** — snapshot the whole register → **CBE Open Data**: daily
    full + update ZIPs of CSVs, **free** under a click-through licence, registration
    required. This is the natural fit for offline EUID enrichment.
  - **Per-company live lookup** — one company by number, or search by name/address/activity
    → **CBE Public Search Web Service**: **SOAP** (WS-Security UserName token), **paid**
    (€50 per 2 000 requests).
  - **No official OpenAPI/REST-by-number API exists.** The convenient REST-by-number shape
    only comes from third-party wrappers (kbodata.app, cbeapi.be, kbo.party, data.be …),
    all of which resell the CBE open data.
- **Belgian enterprise number:** 10 digits, first digit **0** (pre-2014) or **1** (2014+),
  conventionally dotted **`0xxx.xxx.xxx`**; last 2 digits are a **mod-97 check**
  (`check = 97 − (first 8 digits mod 97)`). **VAT number = `BE` + the 10 digits**
  (`BE0xxxxxxxxx`) — same number, so no separate VAT lookup is needed.
- **EUID:** `BE` + constant token **`KBOBCE`** + `.` + the dotted 10-digit number →
  `BEKBOBCE.0xxx.xxx.xxx`. Pure offline concatenation, no lookup — see
  [`euid-transformation.md`](euid-transformation.md). Poort8 mints exactly this
  ([`OrganizationProvisioningHelpers.cs:11-14`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningHelpers.cs)).

**Top 3 quirks:**
1. **The "KBO API" Poort8 uses is not the register.** `api.kbodata.app` is a commercial
   reseller of CBE open data; the official state channels are a **SOAP** web service and
   **downloadable CSV files**. Anyone porting Poort8's code who assumes they are talking to
   FOD Economie is wrong — different protocol, different auth, different SLA/licence.
2. **Number carries a mod-97 check but the dot grouping is load-bearing across layers.**
   The register/VAT form strips dots (`BE0439291125`); the ISO 6523 `0208` form strips dots;
   the **EUID** form keeps them (`BEKBOBCE.0439.291.125`). Poort8 stores/derives with dots
   present and strips them only for the VAT string
   ([`OrganizationProvisioningService.cs:90`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
3. **Names and addresses are multilingual and typed.** Denominations come in types
   (`social` vs `commercial`) and languages (nl/fr/de); addresses carry NL+FR street/city
   pairs. Poort8 prefers the `social` denomination and reads the **NL** street/city, so a
   Wallonia-only company can yield a French official name but a null-ish NL address
   ([`KboService.cs:123`,`151-155`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).

---

## Track 1 — Poort8 experiment (historical)

Like the KVK case (and unlike Kadaster), Poort8 has a **full client with caching,
validation and error mapping** — but pointed at a **third-party wrapper**, not the state
register.

### Which KBO data is pulled

Base URL (hardcoded): **`https://api.kbodata.app/`**, Bearer-token auth from config
`Kbo:ApiKey`
([`KboService.cs:36-37`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).
Three sequential `GET` calls per company, each cached separately, with the enterprise
number **dots stripped** in the path (`kboNumber.Replace(".", "")`):

- `GET v2/enterprise/{kbo}` → `KboEnterpriseResponse`. Reads only `Enterprise.active` (to
  reject inactive registrations) — the model also carries `vatNumber`, `type`,
  `JuridicalForm`, `JuridicalSituation`, `dateStart`, all deserialized then discarded
  ([`KboService.cs:200-213`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs),
  [`KboEnterpriseResponse.cs:5-37`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/KboEnterpriseResponse.cs)).
- `GET v2/enterprise/{kbo}/denominations` → `List<KboEnterpriseDenominationsResponse>`.
  Picks the **`social`** denomination if present, else the first; its `value` becomes
  `OfficialName`
  ([`KboService.cs:123`,`215-228`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs),
  [`KboEnterpriseDenominationsResponse.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/KboEnterpriseDenominationsResponse.cs)).
- `GET v2/enterprise/{kbo}/address` → `KboEnterpriseAddressResponse`. Reads NL street/city
  (`street.nl`, `city.nl`), `zipcode`, `countryCode`, and parses the free-text
  `addressNumber` into (number, letter, addition) via a regex; a non-numeric house number
  yields a **null address** (not a hard failure)
  ([`KboService.cs:135-176`,`186-198`,`230-243`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs),
  [`KboEnterpriseAddressResponse.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/KboEnterpriseAddressResponse.cs)).

Result surfaced to the app is the tiny `KboInfo` record — `IsValid`, `OfficialName`,
`Address`, `Error`
([`IKboService.cs:12-18`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/IKboService.cs)).

**Consumer:** `OrganizationProvisioningService` calls `GetKboInfo(...)` for
`OrganizationCountry.BE`, fails provisioning on `!IsValid`, mints the EUID
`BEKBOBCE.{number}`, derives the VAT string `BE{number-without-dots}`, and excludes the
LEI/KvK/eHerkenning verifications
([`OrganizationProvisioningService.cs:84-92`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
Registered as a singleton
([`Program.cs:94`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.CoreManager/Program.cs)).

### Which KBO API / product

- **Product:** `api.kbodata.app` **v2** — a **third-party commercial REST wrapper** over CBE
  open data (production `https://api.kbodata.app/v2/`, sandbox `https://api.kbodata.io/v2/`;
  now marketed as *crossroadsbankenterprises.com*). **Not** a FOD Economie endpoint.
- **Only** `enterprise/{number}`, `/denominations`, `/address` are called. The wrapper also
  offers `/activities`, `/contact`, `/financial`, `/roles`, `/nsso`, establishment
  endpoints, and name/address search — none used by Poort8.

### Quirks / workarounds in Poort8's usage

- **Auth header:** `Authorization: Bearer <Kbo:ApiKey>`; throws on startup if the key is
  missing ([`KboService.cs:37`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).
  (Contrast KVK, which uses an `apikey` header.)
- **Named HttpClient `"Kbo"`** via `IHttpClientFactory`; **no Polly/retry** — three plain
  `GetAsync` calls, no backoff
  ([`KboService.cs:31`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).
- **Client-side validation before any call:** number must match
  **`^(0|1)\d{3}\.\d{3}\.\d{3}$`** (dotted, leading 0 or 1) or it short-circuits with
  `KBO_INVALID`
  ([`IInputValidationService.cs:46-47`,`119-124`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Validation/IInputValidationService.cs)).
  Note this checks **shape only — the mod-97 check digit is NOT verified.**
- **HybridCache, 4-hour TTL**, three keys `Kbo-Enterprise-{n}`,
  `Kbo-EnterpriseDenominations-{n}`, `Kbo-EnterpriseAddress-{n}` — dedupes the paid wrapper
  calls ([`KboService.cs:15`,`58-64`,`97-103`,`138-144`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).
- **Error mapping:** non-2xx → parse `{ "error", "type", "code" }` (`KboErrorResponse`),
  throw internal `KboApiException`, surface as `KBO_NOT_FOUND` /
  `KBO_DENOMINATIONS_NOT_FOUND`
  ([`KboService.cs:204-210`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs),
  [`KboErrorResponse.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/KboErrorResponse.cs)).
  Note the wrapper's error body differs from KVK's `{ "fout": [...] }`.
- **Graceful degradation on address:** an address fetch failure or an unparseable house
  number returns a **valid** result with a null address; only enterprise/denomination
  failures are fatal
  ([`KboService.cs:167-176`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KboService.cs)).
- **Multilingual bias:** prefers `social` denomination, reads `street.nl`/`city.nl` only —
  a Walloon company may resolve name-only with no NL address.
- **Tests** (`KboServiceTests.cs`) are pure `NSubstitute`/fake-handler unit tests against
  synthetic JSON — **no** live wrapper or official-register calls, no test-env key
  ([`KboServiceTests.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/KboServiceTests.cs)).
- History: single squashed "Initial import" commit — no incremental intent to mine.

---

## Track 2 — current official KBO/CBE channels (authoritative)

FOD/SPF Economie exposes the register through **two** official channels, both reached from
the CBE "services for everyone" page
([FPS Economy — CBE services for everyone](https://economie.fgov.be/en/themes/enterprises/crossroads-bank-enterprises/cbe-services-everyone)).
Crucially, **neither is a modern REST/OpenAPI product**: one is bulk CSV, the other is
SOAP. Both share the same account/registration portal
([kbo-open-data login](https://kbopub.economie.fgov.be/kbo-open-data/login?lang=en)) and
publish "R018.00" cookbooks (the docs are trilingual — KBO/NL, BCE/FR, CBE/EN variants of
each PDF).

### Product A — CBE Open Data (bulk files) — free

Snapshot of all *active* registered entities and establishment units as downloadable files.
The best fit for **offline EUID enrichment** and batch validation.
([CBE — Open Data](https://economie.fgov.be/en/themes/enterprises/crossroads-bank-enterprises/services-everyone/public-data-available-reuse/cbe-open-data),
cookbook `docs/ai/research/kbo/Cookbook-CBE-Open-Data.pdf`.)

- **Format:** a **ZIP of CSV files** (comma delimiter). Files in a *full* archive:
  `meta.csv`, `code.csv`, `enterprise.csv`, `establishment.csv`, `denomination.csv`,
  `contact.csv`, `activity.csv`, `address.csv`, `branch.csv` (one row per
  entity/establishment/name/address/activity/branch respectively).
- **Full vs update:** a **full** file (`KboOpenData_<extract>_<year>_<month>_Full.zip`) and
  an **update** file (`..._Update.zip`) carrying only diffs. Update archives use paired
  `<table>_delete.csv` / `<table>_insert.csv` documents (delete-then-insert by
  `entitynumber`); `code.csv` is always shipped complete, not diffed.
- **Cadence & retention:** new files are generated **daily** from a snapshot of the
  register; each file stays available for **31 days**. (An earlier scheme published monthly
  on the first Sunday; current docs say daily.)
- **Auth / cost:** **free**, but you must **register an account** and **accept the KBO/BCE
  Open Data licence** (click-through) before downloading. Key licence restriction:
  personal data may **not** be reused for **direct marketing**
  ([licence PDF](https://economie.fgov.be/sites/default/files/Files/Entreprises/BCE/Licence-BCE-Open-Data-Conditions-d-utilisation.pdf)).
- **Delivery:** web download from the open-data portal, or **SFTP** on request
  (`kbo-bce-webservice@economie.fgov.be`).
- **Field catalogue:**
  [Catalogue des données réutilisables](https://economie.fgov.be/sites/default/files/Files/Entreprises/BCE/Catalogue-des-donnees-reutilisables-BCE-opendata.pdf).
- **Official download tool** (reference implementation): Fedict's
  [`cbe-download`](https://github.com/Fedict/cbe-download).
- **No OpenAPI** — it is a file feed, not an API. The cookbook PDF is the spec.

### Product B — CBE Public Search Web Service (SOAP) — paid

Live per-company lookup and search, the programmatic twin of the CBE Public Search web UI.
([CBE — Public Search web service](https://economie.fgov.be/en/themes/enterprises/crossroads-bank-enterprises/services-everyone/public-data-available-reuse/cbe-public-search-web-service),
cookbook `docs/ai/research/kbo/Cookbook-CBE-Public-Search-Webservice.pdf`.)

- **Protocol:** **SOAP** (document-style, HTTP transport). **No REST.**
  - **Production WSDL:** `https://kbopub.economie.fgov.be/kbopubws180000/services/wsKBOPub?wsdl`
  - **Production endpoint:** `https://kbopub.economie.fgov.be/kbopubws180000/services/wsKBOPub`
  - **Acceptance/test:** `https://kbopub-acc.economie.fgov.be/kbopubws180000/services/wsKBOPub[?wsdl]`
  - Service `WSKBOPubService`, port `WSKBOPub`, target namespace
    `http://economie.fgov.be/kbopub/webservices/v1`
    (from `docs/ai/research/kbo/wsKBOPub.wsdl`).
- **Auth:** **WS-Security UserName token** (username/password from the registered account) in
  the SOAP header; each response carries a `ReplyId` UUID.
- **Operations** (14, per the WSDL): `ReadEnterprise`, `ReadEnterpriseByPhoneme`,
  `ReadEstablishmentByEnterpriseNumber`, `ReadEstablishmentByEstablishmentNumber`,
  `ReadEnterpriseByPhysicalPersonNameExactMatch`,
  `ReadEnterpriseLegalPersonByCompanyNameExactMatch`, `ReadEstablishmentByNameExactMatch`,
  `ReadEstablishmentByPhoneme`, `ReadEnterpriseOrEstablishmentByAddress`, `ReadStreetName`,
  `ReadEnterpriseOrEstablishmentByActivity`, `ReadEnterpriseByAuthorization`,
  `ReadEstablishmentByAuthorization`, `ReadCodeList`. (`ReadEnterprise` is the
  lookup-by-number equivalent of what Poort8 does via the wrapper's
  `enterprise/{number}`.)
- **Cost:** free tier for testing with a registered account; production billed in
  **packages of 2 000 requests at €50** each, paid by bank transfer, activated within ~7
  working days.
- **Freshness:** registered/changed data is available the **next day** (same snapshot basis
  as open data).
- **No OpenAPI** — WSDL only. A .NET WCF demo client is published
  ([kbopubws-client](https://economie.fgov.be/sites/default/files/Files/Entreprises/KBO/kbopubws-client.pdf),
  [demo clients page](https://economie.fgov.be/en/themes/enterprises/crossroads-bank-enterprises/services-everyone/public-data-available-reuse/public-search-web-service/public-search-web-service)).

### Product C — third-party REST wrappers (what Poort8 actually used)

Because the official channels are SOAP + files, a cottage industry of **commercial REST
wrappers** resells CBE open data with a modern JSON API. Poort8 used one of these
(`api.kbodata.app`); others include
[crossroadsbankenterprises.com](https://crossroadsbankenterprises.com/) (same product /
rebrand of kbodata.app), [cbeapi.be](https://cbeapi.be/en), [kbo.party](https://kbo.party),
and [data.be](https://developer.signicat.com/docs/data-verification/data-sources/organisations/databe-kbo-belgium/).

- **`api.kbodata.app` / crossroadsbankenterprises.com:** REST, **Bearer-token** auth (tokens
  from `https://en.login.kbodata.app`), production `https://api.kbodata.app/v2/`, sandbox
  `https://api.kbodata.io/v2/`, tiered Small/Medium/Large plans gating endpoints
  ([wrapper docs](https://crossroadsbankenterprises.com/documentation/v2)).
- **What the wrapper adds over the official channels:** REST-by-number ergonomics, per-field
  sub-resources (`/denominations`, `/address`, `/activities`, `/roles`, `/financial`,
  `/nsso`, `/contact`), name/address autocomplete search, a sandbox, and a modern token
  model — none of which the state offers directly.
- **Why the official may differ:** data ultimately derives from the same CBE open data, so
  content should match, but **freshness, availability, licence and SLA are the wrapper's**,
  not FOD Economie's. For a production/authoritative pipeline, prefer Product A (bulk, free,
  official licence) or Product B (SOAP, official). The wrapper is a convenience layer with a
  commercial dependency.

### Belgian enterprise number, VAT & EUID

- **Enterprise number (ondernemingsnummer):** 10 digits, first digit **0** (registered
  pre-2014) or **1** (2014+), conventionally dotted **`0xxx.xxx.xxx`**. The last two digits
  are a **mod-97 check digit**: `check = 97 − (first 8 digits mod 97)`
  ([LookupTax — Belgium TIN guide](https://lookuptax.com/docs/tax-identification-number/belgium-tax-id-guide),
  [org-id.guide BE-BCE_KBO](https://org-id.guide/list/BE-BCE_KBO)).
- **VAT number:** **`BE` + the same 10 digits** (`BE0xxxxxxxxx`) — the VAT number *is* the
  enterprise number, so Poort8 derives it by string-concat rather than a separate lookup
  ([`OrganizationProvisioningService.cs:90`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
  Confirm existence/validity via VIES if needed (Poort8 has a separate `ViesService`).
- **EUID (BRIS/ISO 6523 form):** `BE` + constant register token **`KBOBCE`** + `.` +
  the **dotted** 10-digit number → **`BEKBOBCE.0439.291.125`**. Pure offline concatenation,
  no lookup — full derivation and the dots-vs-stripped caveat are in
  [`euid-transformation.md`](euid-transformation.md) §2 (BE). Poort8's minter is
  [`OrganizationProvisioningHelpers.GetEuidByKboNumber`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningHelpers.cs)
  (`$"BEKBOBCE.{kboNumber}"`, dots preserved). Contrast NL (`NLNHR.<8-digit KvK>`, see
  [`kvk-api-research.md`](kvk-api-research.md)) and DE (per-court code, needs a mapping table).

---

## Quirks & gotchas (consolidated)

1. **"KBO API" ≠ the Belgian register.** Poort8's `api.kbodata.app` is a **commercial
   third-party REST wrapper**. The official FOD Economie channels are **SOAP**
   (Public Search Web Service) and **bulk CSV files** (Open Data). There is **no official
   REST/OpenAPI**. Don't assume the wrapper's shape, auth, licence or SLA carries over.
2. **Two official channels, two very different models.** Open Data = free, licence +
   registration, daily full/update ZIP-of-CSV, 31-day retention, offline. Public Search =
   paid (€50 / 2 000 req), WS-Security SOAP, live-ish (next-day freshness).
3. **Enterprise number = VAT number.** `BE` + the 10 digits. One identifier, three renderings:
   dotted (`0439.291.125`, register/EUID), stripped (`0439291125`, ISO 6523 `0208`), and
   VAT (`BE0439291125`).
4. **Dot grouping is layer-dependent.** EUID keeps dots (`BEKBOBCE.0439.291.125`); VAT/ISO
   6523 strip them. Store canonically and convert deliberately.
5. **mod-97 check digit exists but Poort8 doesn't verify it** — it only shape-validates
   `^(0|1)\d{3}\.\d{3}\.\d{3}$`. A typo passing the shape check still reaches the API. If
   doing offline enrichment, validate mod-97 before minting an EUID.
6. **Multilingual, typed data.** Denominations have a `type` (`social` / `commercial`) and a
   `language` (nl/fr/de); addresses carry NL+FR pairs. Pick a language/type policy
   explicitly (Poort8: prefer `social`, read NL) or a Walloon-only entity yields partial data.
7. **Auth header differs from KVK.** KBO wrapper uses `Authorization: Bearer …`; KVK uses a
   custom `apikey` header. The official CBE SOAP service uses **WS-Security UserName token**,
   a third scheme again. Easy to conflate when integrating both registers.
8. **No sandbox/test companies from the state for REST** — the SOAP service has an
   acceptance environment (`kbopub-acc…`), and the wrapper has its own sandbox
   (`api.kbodata.io`), but there is no published fictitious-company set analogous to KVK's
   test KVK-numbers.

---

## Downloaded specs

In `docs/ai/research/kbo/`:

- `wsKBOPub.wsdl` — CBE Public Search Web Service **WSDL R018.00** (~22 KB); service
  `WSKBOPubService`, 14 SOAP operations. Fetched from
  `https://kbopub.economie.fgov.be/kbopubws180000/services/wsKBOPub?wsdl`.
- `Cookbook-CBE-Public-Search-Webservice.pdf` — Public Search web-service cookbook
  **R018.00** (~1.8 MB, 78 pp). Fetched from
  `https://economie.fgov.be/sites/default/files/Files/Entreprises/CBE/Cookbook-CBE-Public-Search-Webservice.pdf`.
- `Cookbook-CBE-Open-Data.pdf` — Open Data (bulk CSV) cookbook **R018.00** (~346 KB).
  Fetched from
  `https://economie.fgov.be/sites/default/files/Files/Entreprises/BCE/Cookbook-BCE-Open-Data.pdf`.

Not downloaded (linked only): the Open Data **licence** and **data catalogue** PDFs, and the
`kbopubws-client` / WCF demo-client PDFs — see links inline above. No OpenAPI/Swagger spec
exists for either official channel (SOAP + files only).
