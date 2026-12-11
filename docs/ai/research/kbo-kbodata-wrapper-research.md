# kbodata.app v2 wrapper — schema research (COMP-206, TDR-MARKETPLACE-0009 Amendment 1)

Companion to [`kbo-api-research.md`](kbo-api-research.md) (the general KBO/CBE channel research from COMP-194):
that doc covers the *existence* of the kbodata.app wrapper and why it isn't the authoritative channel (Product C).
This doc is the field-level schema check COMP-206 needs before mapping the wrapper's JSON onto
[`EnterpriseSnapshot`](../../../asr-service/src/main/java/nl/ctn/asr/onboarding/be/kbo/EnterpriseSnapshot.java),
specifically: are denomination type codes/languages and the registration end date exposed 1:1 with the SOAP reply?

Two sources, cross-checked:

1. **Historical wrapper client** — the old Poort8 experiment's C# models
   (`Poort8.Dataspace.CTN/Poort8.Dataspace.Services/Models/Kbo*.cs`, read-only sibling repo), which called this exact
   product (`api.kbodata.app` v2) and deserialise its JSON verbatim via `JsonPropertyName` attributes. Concrete,
   field-accurate, but **historical** (whatever version of v2 that code targeted) and only maps the three fields
   Poort8 needed (`active`, official name, address) — no `dateEnd` field is modelled there at all.
2. **Live docs** (`kruispuntdatabank.be/documentatie/v2`), fetched 2026-07-14 via an AI web-fetch summarisation tool
   (not a raw curl of the OpenAPI/JSON schema itself) — treat as **moderate-confidence**, not a verbatim schema dump.
   The skip-gated `KbodataLiveSmokeIT` is the real verification net: a human with sandbox access must confirm the wire
   contract before flipping `cbe.provider=kbodata` in a real deployment.

## Endpoint shape

- **Production differs from the sandbox this document was first written against** (verified 2026-11-23 against
  `api.kbodata.app` with an acc token, enterprise 0439291125). Every resource is wrapped in an envelope named after it
  (`{"Enterprise": {…}}`, `{"Address": {…}}`, and each list item `{"Denomination": {…}}`), and the enterprise resource
  carries **neither denominations nor address**: they are `GET /enterprise/{n}/denominations` and
  `GET /enterprise/{n}/address`. `KbodataApi` therefore makes **three paid HTTP calls per read**; `CbePublicSearchClient`
  is still invoked once per Enrichment Run, so TDR-CORE-0113's one-call-per-run contract holds at the seam. The statements
  below about `denominations[]` and `dateEnd` hold for the production shape with that envelope: `dateEnd`,
  `dateStart`, `active` and `JuridicalForm` (`juridicalFormCode`, `description.{nl,fr,de,en}`, `abbreviation`) sit inside
  `Enterprise`; the denomination `type` values are as tabulated below.
- A 404 on the enterprise means "not found". A 404 on a sub-resource of a found enterprise means the register holds no
  such data: no address maps to a null address line, and no denomination makes `BeKboEnricher` fail the run.
- **Re-running enrichment for BE requests already on acc** (re-enrichment itself is out of scope): the admin's "Enrich now"
  (`POST /v1/onboarding-requests/{requestId}/enrich`) does not refresh them on its own. `BeKboEnricher` skips a KBO
  identifier that already carries an `Automatic` `RegisterExtract` (`EnrichmentProvenance.hasOutputFrom`), and the
  extracts archived before this fix hold only the number. Those extract rows have to be removed first (soft-deleted), after
  which "Enrich now" consults the register again and archives the full extract.
- The reply shapes recorded from production are the fixtures of `KbodataCbeClientTest`; the sandbox shape (no envelope,
  names and address embedded) is no longer read. Legal form maps from `JuridicalForm.description.nl`, falling back to
  `en`, `fr`, `de`.
- Enterprise number in the path: **bare digits, dots stripped** (Poort8: `kboNumber.Replace(".", "")`) — same wire
  form [`CbeSoapClient`](../../../asr-service/src/main/java/nl/ctn/asr/onboarding/be/kbo/CbeSoapClient.java) uses for
  the SOAP `EnterpriseNumber` element, so `KbodataCbeClient` reuses the identical `[0-9]{10}` bare-number contract.
- 404 for a non-existent enterprise number (live docs: `"The enterprise item specified could not be found"`, code
  `-2`) — mapped to `IllegalStateException` via the generic non-2xx handling in `KbodataCbeClient#readEnterprise`.
- Error body shape (both sources agree): `{"error": "<description>", "type": "<exception type>", "code": <int>}` —
  distinct from KVK's `{"fout": [...]}` shape (a recurring "every register's error body is different" quirk).

## Denomination type codes — **not** 1:1 with the SOAP reply

The SOAP reply's `Denomination/Code` is one of CBE's own numeric codes: `001` name, `002` abbreviation, `003` trade
name, `004` branch name (see `kbo-api-research.md` and `CbeSoapClient`). The wrapper's `denominations[].type` is a
**semantic string**, confirmed by both sources:

| Wrapper `type` | CBE numeric equivalent | Notes |
|---|---|---|
| `social` | `001` (official name) | |
| `abbreviation` | `002` | |
| `commercial` | `003` (trade name) | |
| *(none)* | `004` (branch name) | Branch names belong to *establishments*, not the enterprise resource — not a wrapper gap, a different entity type in both channels. |

**Consequence for the mapping**: `KbodataCbeClient` translates the wrapper's `type` string onto the matching CBE
numeric code (`CBE_TYPE_CODE_BY_WRAPPER_TYPE`) so `BeKboEnricher`'s `"001"`-official-name lookup keeps working
unchanged regardless of which channel produced the `EnterpriseSnapshot` — this is what makes the two channels'
`EnterpriseSnapshot` output the same *shape*, not merely the same Java type. An unrecognised `type` value (a wrapper
schema change) is **not** thrown away: it is WARN-logged and passed through as the raw string, so a wrapper drift
degrades loudly (the name stops matching `"001"`) rather than silently vanishing.

`language` values (live docs): `unknown`, `nl`, `en`, `fr`, `de` — the SOAP reply only ever carries `nl`/`fr`/`de`
(cookbook). An `unknown` language is passed through as-is; nothing in `BeKboEnricher` currently branches on language,
so this is a cosmetic difference, not a degradation.

## Registration end date — **is** exposed 1:1

The live docs confirm the enterprise resource carries a **`dateEnd`** field, `string|null`, null when the
registration is open-ended — the direct counterpart of the SOAP reply's `Period/End` (present only for discontinued
entities per the cookbook). **No architectural degradation is needed**: `KbodataCbeClient` maps `dateEnd` to
`EnterpriseSnapshot.cessationDate()` exactly like `CbeSoapClient` maps `Period/End`.

This is notable because the *historical* Poort8 model (source 1) does **not** carry a `dateEnd` field at all on its
`KboEnterprise` record — either that C# code simply didn't bother modelling it (Poort8 only needed the active flag),
or the wrapper added the field to its schema after Poort8's integration was written. Either explanation is consistent
with "the field exists today"; there is no evidence the field was ever *removed*.

**Defensive convention** (documented in [TDR-MARKETPLACE-0009 Amendment 1](../../../bdi-marketplace/docs/arc42/09-decisions/tdr/TDR-MARKETPLACE-0009-cbe-public-search-soap-channel.md)):
because this finding rests on a moderate-confidence source (an AI-summarised doc fetch, not a verbatim JSON schema or
a live sandbox call), `KbodataCbeClient` treats a present-but-unparseable `dateEnd` as a WARN-logged degrade to `null`
rather than a thrown exception — so if live reality turns out to differ from what the docs say, the failure mode is a
loud log line and one missing register fact, never a crashed Enrichment Run and never a silently wrong date. The
skip-gated `KbodataLiveSmokeIT` is what actually closes this loop against the real sandbox.

## Address shape

Both sources agree the address is multilingual (`nl`/`fr` renderings of `street` and `city`) plus `addressNumber`,
`zipcode`, `countryCode`. `KbodataCbeClient` prefers the Dutch rendering, falling back to French — mirroring the
documented Poort8 quirk ("prefers `social` denomination, reads NL address only") and the SOAP channel's own `nl`
`RequestContext/Language` choice, so a Walloon-only entity degrades to its French rendering rather than a blank
address, and the two channels' address-line convention stays consistent.

## Auth

`Authorization: Bearer <token>` (tokens issued from `https://en.login.kbodata.app`) — confirmed by both sources.
Distinct from KVK's custom `apikey` header and CBE SOAP's WS-Security UsernameToken: three registers, three schemes,
a recurring quirk across every register integration in this codebase.

## Open items for a human with real kbodata.app sandbox access

- Confirm the exact JSON shape (a raw response body, not an AI-summarised doc page) via `KbodataLiveSmokeIT`
  (`-Dkbodata.live.smoke=true`) before relying on `provider=kbodata` for a production legal-admission decision.
- The wrapper's sandbox (`api.kbodata.io`) has no published fictitious-company set analogous to KVK's test numbers
  (per `kbo-api-research.md` quirk #8) — provisioning a sandbox account/token and finding a queryable test enterprise
  number is a one-time manual step, not something this ticket can automate or verify offline.
