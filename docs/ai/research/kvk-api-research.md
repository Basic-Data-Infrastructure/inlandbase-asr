# KVK (Kamer van Koophandel) data acquisition — research notes

How to acquire company information from the Dutch business register (Handelsregister,
run by KVK — Kamer van Koophandel). Companion to
[`docs/kadaster-api-research.md`](kadaster-api-research.md) (Kadaster = land/real-estate;
KVK = companies). Same two-track method:

- **Track 1** — what the old Poort8 experiment
  (`/Users/hartmut/workspaces/BDI/Poort8.Dataspace.CTN`, read-only) actually did.
  **Historical**, concept-only, not a copy/paste source.
- **Track 2** — what the current official KVK APIs say today. **Authoritative.**

Downloaded specs (offline reference) live in `docs/ai/research/kvk/`:
- `api_basisprofiel.yaml` — Basisprofiel API v1.5.0 (OAS 3.0.2)
- `api_zoeken.yaml` — Zoeken API v2.1.0 (OAS 3.0.2)
- `api_vestigingsprofiel.yaml` — Vestigingsprofiel API v1.4.0 (OAS 3.0.2)
- `api_naamgeving.yaml` — Naamgeving API v1.1.1 (OAS 3.0.2)

---

## TL;DR

- **Unlike the Kadaster track, Poort8 has a real, live KVK integration** — not just
  storing KVK numbers. It calls the **KVK Basisprofiel API v1**, endpoint
  `GET api/v1/basisprofielen/{kvkNummer}`
  ([`KvKService.cs:120`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).
- **What Poort8 pulls & keeps:** from the basisprofiel it extracts only three things —
  official name (`naam`), RSIN (`_embedded.eigenaar.rsin`), and the main-branch address
  (`_embedded.hoofdvestiging.adressen[]`) — plus it reads `materieleRegistratie.datumEinde`
  to reject deregistered companies
  ([`KvKService.cs:79-115`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).
  It models far more fields than it uses (handelsnamen, SBI activities, geoData,
  vestigingen) but discards them
  ([`KvKBasisprofiel.cs`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/KvKBasisprofiel.cs)).
  Purpose: validate & enrich an organisation during onboarding/provisioning
  ([`OrganizationProvisioningService.cs:76`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
- **Which real API to use today, by need:**
  - Look up ONE company by its 8-digit KVK-nummer, get full profile (name, address,
    SBI, trade names, main branch, owner) → **Basisprofiel API v1** (what Poort8 uses;
    now v1.5.0). Paid, €0.02/query.
  - **Search** for companies by name/place/etc. (fuzzy, paginated) → **Zoeken API v2**
    (v2.1.0). **Free.**
  - Profile of a specific establishment by vestigingsnummer → **Vestigingsprofiel API v1**.
  - Legal/trade names only → **Naamgeving API v1**.
- **Auth model:** all KVK APIs use an **`apikey`** request header (lowercase). Get a key
  by taking an API subscription on the [KVK Developer Portal](https://developers.kvk.nl/apis).
  There is a **public test environment** with a **published test key** and fixed
  fictitious test companies — no signup needed to develop against it.
- **Cost:** €6.40/month per API-key subscription + €0.02 per query; **Zoeken is free**.
  Rate limits: **100 queries/second, 300,000 queries/month**
  ([pricing](https://developers.kvk.nl/nl/pricing)).

**Top 3 quirks:**
1. **Private-root TLS.** Both prod and test endpoints present certificates chaining to
   the **"Staat der Nederlanden Private Root CA – G1"**, which is **not** in default OS/JDK
   trust stores. You must add that CA chain to your trust store or TLS handshakes fail —
   this bites most integrators first. (Stated in every KVK OAS `servers` block.)
2. **Inconsistent auth error code.** A bad/missing key returns **401 Unauthorized** on
   Zoeken (per its OAS security description) but KVK docs/other profiles have historically
   returned **403**; don't hard-code one. Poort8 treats any non-2xx as failure and parses
   a `{ "fout": [ { code, omschrijving } ] }` error body
   ([`KvKService.cs:122-129`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).
3. **`_embedded` needs opt-in / sub-resources.** Basisprofiel embeds `hoofdvestiging`
   and `eigenaar`, but address geo-coordinates only come back when you pass `geoData=true`;
   Poort8 reads `_embedded.hoofdvestiging.adressen` yet sends **no** `geoData` param
   ([`KvKService.cs:120`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)),
   so its `KvKGeoData` fields are always null in practice.

---

## Track 1 — Poort8 experiment (historical)

Unlike the Kadaster case (where Poort8 only did a boolean existence check), here Poort8
has a **full KVK client with caching, validation and error mapping**.

### Which KVK data is pulled

Endpoint: `GET https://api.kvk.nl/api/v1/basisprofielen/{kvkNumber}` — the **Basisprofiel
API**, one company by KVK number
([`KvKService.cs:31,120`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).

Fields actually consumed into the app's `KvkInfo` result
([`IKvKService.cs:12-18`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/IKvKService.cs),
[`KvKService.cs:109-115`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)):

- `naam` → `OfficialName`
- `_embedded.eigenaar.rsin` → `Rsin`
- `_embedded.hoofdvestiging.adressen[]` → `Address` (first address with all of
  straatnaam/huisnummer/postcode/plaats/land present)
  ([`KvKService.cs:91-107`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs))
- `materieleRegistratie.datumEinde` → used to **reject** companies whose registration
  end-date is in the past (`KVK_EXPIRED`), format `yyyyMMdd`
  ([`KvKService.cs:79-89`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs))

The response model `KvKBasisprofiel` maps *much more* than is used — `handelsnamen`,
`statutaireNaam`, `sbiActiviteiten` (SBI code + description), `totaalWerkzamePersonen`,
full `vestiging` details, `geoData` (lat/long + Rijksdriehoek), `eigenaar.rechtsvorm` —
but these are deserialized and then discarded
([`KvKBasisprofiel.cs:5-94`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/KvKBasisprofiel.cs)).
Useful as a map of what the Basisprofiel returns.

**Consumer:** `OrganizationProvisioningService` calls `GetKvkInfo(businessRegisterNumber)`
during org onboarding to validate the KVK number and enrich the org with official name +
address + RSIN
([`OrganizationProvisioningService.cs:76`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs)).
Note Poort8 also has a separate `GleifService` (GLEIF LEI lookup) alongside KVK — out of
scope here, but relevant if the goal is international legal-entity identifiers.

### Which KVK API / product

- **Product:** KVK Handelsregister **Basisprofiel API, v1**.
- **Base URL (hardcoded, production):** `https://api.kvk.nl/`
  ([`KvKService.cs:31`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)),
  path `api/v1/basisprofielen/{kvkNumber}`
  ([`KvKService.cs:120`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).
- No Zoeken, Vestigingsprofiel or Naamgeving calls. Only Basisprofiel-by-number.

### Quirks / workarounds in Poort8's usage

- **Auth header:** `apikey` (lowercase), set as a default request header from config
  `KvK:ApiKey`; throws on startup if missing
  ([`KvKService.cs:32`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).
- **Named HttpClient `"KvK"`** via `IHttpClientFactory`
  ([`KvKService.cs:26`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs));
  registered as a singleton service in
  [`Program.cs:93`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.CoreManager/Program.cs).
  No Polly/retry policy configured — single `GetAsync`, no backoff.
- **Client-side validation before the call:** KVK number must match `^\d{8}$` (exactly
  8 digits) or it short-circuits with `KVK_INVALID` and never hits the API
  ([`IInputValidationService.cs:43-44,111-117`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Validation/IInputValidationService.cs),
  [`KvKService.cs:39-48`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).
- **HybridCache, 4-hour TTL**, keyed `KvK-Basisprofiel-{kvkNumber}` — dedupes/limits
  paid calls (Basisprofiel is €0.02/query)
  ([`KvKService.cs:13,53-59`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs)).
- **Error mapping:** non-2xx → parse `{ "fout": [ { "code", "omschrijving" } ] }`
  (`KvKErrorResponse`), wrap in `KvKApiException`, surface as `KVK_NOT_FOUND`
  ([`KvKService.cs:122-129`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/KvKService.cs),
  [`KvKBasisprofiel.cs:96-103`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/KvKBasisprofiel.cs)).
- **`geoData` param not sent** — see quirk #3 above; geoData fields therefore always null.
- **Test approach (informative):** `KvKTestApiTests` hits the **official KVK test env**
  by rewriting `https://api.kvk.nl/api/...` → `https://api.kvk.nl/test/api/...` via a
  `DelegatingHandler`, using the **public test key `l7xx1f2691f2520d487b902f4e0b57a0b197`**
  and KVK's fixed fictitious test companies (e.g. `69599084` Eenmanszaak, `68750110`
  BV, `69599068` Stichting, `90004973` = forced error). Tests are `Assert.Skip`-gated
  (manual run only).
  ([`KvkTestApiTests.cs:14-19,57-77,93-402`](../../../../Poort8.Dataspace.CTN/Poort8.Dataspace.Services.Tests/KvkTestApiTests.cs)).
- History: single squashed "Initial import" commit — no incremental intent to mine.

---

## Track 2 — current official KVK APIs (authoritative)

All KVK Handelsregister APIs live under `api.kvk.nl`, split by product and version.
Shared facts (from each product's OAS + the developer portal):

- **Auth:** header **`apikey`** (OAS `securitySchemes.ApiKeyAuth`, `type: apiKey`,
  `name: apikey`, `in: header`). Bad/missing key → `401 Unauthorized` (Zoeken OAS
  security description).
- **TLS:** every `servers` entry notes the endpoint "uses Staat der Nederlanden Private
  Root CA – G1 certificate chain" — add this CA to your trust store (see quirk #1).
- **Environments:** production `https://api.kvk.nl/api/...` and a public test env
  `https://api.kvk.nl/test/api/...` with a published test key and fixed fictitious data
  ([test env](https://developers.kvk.nl/documentation/testing)).
- **Get a key:** take an API subscription on the
  [Developer Portal](https://developers.kvk.nl/apis) (`/apply-for-apis`).
- **Pricing:** €6.40/month per API-key + €0.02/query; **Zoeken free**. Limits: 100 q/s,
  300k q/month ([pricing](https://developers.kvk.nl/nl/pricing)).

### Product A — Basisprofiel API v1 (the one Poort8 uses)

Full profile of one company by KVK number. Current spec **v1.5.0**
(`docs/ai/research/kvk/api_basisprofiel.yaml`; [docs](https://developers.kvk.nl/documentation/basisprofiel-api)).

- **Base URLs** (OAS `servers`): prod `https://api.kvk.nl/api/v1`,
  test `https://api.kvk.nl/test/api/v1`.
- **Endpoints** (OAS `paths`):
  - `GET /basisprofielen/{kvkNummer}` — the main profile. Query param **`geoData`**
    (boolean, default false) adds address geo-coordinates.
  - `GET /basisprofielen/{kvkNummer}/eigenaar` — owner (rechtsvorm, RSIN).
  - `GET /basisprofielen/{kvkNummer}/hoofdvestiging` — main branch.
  - `GET /basisprofielen/{kvkNummer}/vestigingen` — list of branches.
- **Data returned:** naam, statutaireNaam, handelsnamen, formele/materiële
  registratiedatum (incl. `datumEinde` for deregistration), SBI activities (code +
  omschrijving + hoofdactiviteit flag), totaalWerkzamePersonen, `_embedded`
  hoofdvestiging (with adressen, websites, employee counts) and eigenaar. See
  `KvKBasisprofiel.cs` for a field map, or the OAS.
- **Format:** JSON with HAL-style `_embedded` (hoofdvestiging, eigenaar) and `_links`.
- **Cost:** paid — €0.02/query.
- **Swagger/OAS:** [swagger-basisprofiel-api](https://developers.kvk.nl/documentation/testing/swagger-basisprofiel-api);
  spec `https://developers.kvk.nl/cms/api/uploads/api_basisprofiel.yaml`
  — **downloaded** to `docs/ai/research/kvk/api_basisprofiel.yaml`.

### Product B — Zoeken (Search) API v2 (free)

Fuzzy/paginated search to find a company and its KVK number. Current spec **v2.1.0**
(`docs/ai/research/kvk/api_zoeken.yaml`; [docs](https://developers.kvk.nl/documentation/zoeken-api)).
This is the entry point when you have a name but not a number.

- **Base URLs:** prod `https://api.kvk.nl/api/v2`, test `https://api.kvk.nl/test/api/v2`.
- **Endpoint:** `GET /zoeken`.
- **Query params** (OAS): `kvkNummer`, `rsin`, `vestigingsnummer`, `naam`, `straatnaam`,
  `plaats`, `postcode`, `huisnummer`, `huisletter`, `postbusnummer`, `type` (filter:
  hoofdvestiging / nevenvestiging / rechtspersoon), `inclusiefInactieveRegistraties`,
  and pagination **`pagina`** (1–100) + **`resultatenPerPagina`** (default 10, max 100).
- **Cost:** **free**. Same 100 q/s, 300k q/month limits.
- **Swagger/OAS:** [swagger-zoeken-api](https://developers.kvk.nl/documentation/testing/swagger-zoeken-api);
  spec `https://developers.kvk.nl/cms/api/uploads/api_zoeken.yaml`
  — **downloaded** to `docs/ai/research/kvk/api_zoeken.yaml`.

### Product C — Vestigingsprofiel API v1

Profile of a specific establishment (vestiging) by vestigingsnummer. Spec **v1.4.0**
(`docs/ai/research/kvk/api_vestigingsprofiel.yaml`;
[docs](https://developers.kvk.nl/documentation/vestigingsprofiel-api)).

- **Base URLs:** prod `https://api.kvk.nl/api/v1`, test `https://api.kvk.nl/test/api/v1`.
- **Endpoint:** `GET /vestigingsprofielen/{vestigingsnummer}`.
- **Cost:** paid — €0.02/query.
- **Spec:** `https://developers.kvk.nl/cms/api/uploads/api_vestigingsprofiel.yaml`
  — **downloaded** to `docs/ai/research/kvk/api_vestigingsprofiel.yaml`.

### Product D — Naamgeving API v1

Just the legal/trade names of a company/branch. Lightweight name lookup. Spec **v1.1.1**
(`docs/ai/research/kvk/api_naamgeving.yaml`;
[swagger](https://developers.kvk.nl/documentation/testing/swagger-naamgeving-api)).

- **Endpoint:** `GET /naamgevingen/kvknummer/{kvkNummer}`. Uses an `api-version` header.
- **Base:** `https://api.kvk.nl/(test/)api/v1`.
- **Spec:** `https://developers.kvk.nl/cms/api/uploads/naamgeving.yaml`
  — **downloaded** to `docs/ai/research/kvk/api_naamgeving.yaml`.

### Test environment & test data (for offline/dev building)

- **Public test key:** `l7xx1f2691f2520d487b902f4e0b57a0b197` (published by KVK, header
  `apikey`) ([test env](https://developers.kvk.nl/documentation/testing)).
- **Test base URLs:** `https://api.kvk.nl/test/api/v2/zoeken`,
  `.../test/api/v1/basisprofielen`, `.../test/api/v1/vestigingsprofielen`,
  `.../test/api/v1/naamgevingen/kvknummer`.
- **Fixed fictitious test KVK numbers** (per legal form): `69599084` Eenmanszaak,
  `68727720` NV, `90004760` NV, `68750110` BV, `90001354` BV (afgeschermd adres),
  `69599068`/`90000102`/`90006623` Stichting, `69599076`/`90005414` VoF,
  `55344526` Coöperatie, `90002520` Kerkgenootschap, `90002490` Onderlinge Waarborg
  Maatschappij, `90000749` VvE, `90001745` Maatschap, `90003942` Commanditaire
  Vennootschap, `55505201` Overige Privaatrechtelijke Rechtspersoon; `90004973` and
  `90002903` deliberately return errors
  ([test env](https://developers.kvk.nl/documentation/testing)).

### Related / adjacent (not KVK APIs, for orientation)

- **KVK Open Dataset (Basis Bedrijfsgegevens)** — bulk open dataset of basic company
  data; alternative to per-query APIs for large volumes
  ([docs](https://developers.kvk.nl/documentation/open-dataset-basis-bedrijfsgegevens-api)).
- **GLEIF LEI** — Poort8 also has a `GleifService` for global Legal Entity Identifiers;
  separate authority, complements KVK for cross-border identity.
- **Kadaster** — real estate / land, not companies. See
  [`docs/kadaster-api-research.md`](kadaster-api-research.md). KVK and Kadaster
  cross-reference: a KVK Basisprofiel address carries `geoData.addresseerbaarObjectId`
  and `nummerAanduidingId` — those are **BAG** identifiers, the bridge between the two
  registers.

---

## Quirks & gotchas (consolidated)

1. **Staat der Nederlanden Private Root CA – G1 TLS chain** on prod *and* test — not in
   default trust stores; add it or handshakes fail. (Every KVK OAS `servers` block.)
2. **Auth error code varies** — Zoeken OAS says `401` for a bad key; other KVK material
   uses `403`. Handle both as "auth failure". Error body is `{ "fout": [ {code,
   omschrijving} ] }`.
3. **`geoData=true` required** for address coordinates on Basisprofiel; without it the
   geoData block is absent (Poort8 omits it and gets nulls).
4. **Header is `apikey`** (lowercase, custom header) — not `X-Api-Key` (which is what
   *Kadaster* uses). Easy to mix up when integrating both registers.
5. **Zoeken is free; Basisprofiel/Vestigingsprofiel/Naamgeving are €0.02/query** on top
   of €6.40/month per key. Cache aggressively (Poort8 uses a 4h TTL). Limits: 100 q/s,
   300k q/month.
6. **KVK number = exactly 8 digits.** Validate client-side (`^\d{8}$`) before spending a
   paid call. RSIN is a different 9-digit identifier (fiscal), returned under `eigenaar`.
7. **Search-then-fetch pattern:** you generally need Zoeken (free) to resolve a
   name → kvkNummer, then Basisprofiel (paid) for the full profile.
8. **Versions drift independently:** Zoeken is on **v2**, the profile APIs on **v1**.
   Don't assume a single version across products.
9. **BAG bridge:** Basisprofiel geoData exposes BAG `addresseerbaarObjectId` /
   `nummerAanduidingId` — the join key to the Kadaster BAG API (see the Kadaster doc).

---

## Downloaded specs

All from `https://developers.kvk.nl/cms/api/uploads/`, OAS 3.0.2:

- `docs/ai/research/kvk/api_basisprofiel.yaml` — Basisprofiel API **v1.5.0** (~19 KB).
- `docs/ai/research/kvk/api_zoeken.yaml` — Zoeken API **v2.1.0** (~12 KB).
- `docs/ai/research/kvk/api_vestigingsprofiel.yaml` — Vestigingsprofiel API **v1.4.0** (~11 KB).
- `docs/ai/research/kvk/api_naamgeving.yaml` — Naamgeving API **v1.1.1** (~11 KB;
  source file `naamgeving.yaml`).

---

## Appendix — RSIN canonical scheme URI (pre-build lookup, 2026-07-11, COMP-190)

Question (flagged as a pre-build research task by the NL KVK Enricher spec): under which
canonical scheme URI (TDR-CORE-0002 form) does the derived RSIN land in `SchemeMint`? Is there a
standard ISO 6523 ICD for a bare RSIN?

Findings, against the ISO 6523 ICD registry as published in the Peppol code lists
([ICD list](https://docs.peppol.eu/poacc/billing/3.0/codelist/ICD/), authoritative mirror of the
ISO 6523 register) and KVK's own RSIN documentation
([kvk.nl RSIN-nummer](https://www.kvk.nl/over-het-handelsregister/rsin-nummer/)):

- **There is no ISO 6523 ICD for the bare RSIN.** The Dutch entries in the ICD registry are
  `0106` (KVK-nummer, "Vereniging van Kamers van Koophandel en Fabrieken in Nederland") and
  `0190` (**OIN**, "Organisatie-identificatienummer (OIN)"); the NL VAT number rides separate
  schemes. Nothing registers the RSIN itself.
- **0190 is NOT the RSIN.** The OIN is a 20-digit government identifier *derived from* the RSIN
  (padded/prefixed), used in Digikoppeling; publishing a 9-digit RSIN under `urn:iso6523:0190`
  would mint syntactically and semantically wrong identifiers.
- RSIN is a 9-digit number issued by KVK at registration, the legal-person counterpart of the
  BSN; the Basisprofiel returns it under `_embedded.eigenaar.rsin`.

**Decision (mirrors the EUID precedent `urn:bdi:legal-id:euid`, which equally has no ICD):** the
RSIN lands under the BDI-owned scheme **`urn:bdi:legal-id:rsin`**, registered in
`SchemeMint.defaults()` with the `STRIP_SEPARATORS` normaliser (RSIN is digits-only; KVK returns
it bare). Should ISO 6523 ever register a bare-RSIN ICD, a follow-up migration can re-home the
scheme; the URI form itself follows TDR-CORE-0002.

Sources: [Peppol ISO 6523 ICD list](https://docs.peppol.eu/poacc/billing/3.0/codelist/ICD/),
[KVK RSIN-nummer](https://www.kvk.nl/over-het-handelsregister/rsin-nummer/).
