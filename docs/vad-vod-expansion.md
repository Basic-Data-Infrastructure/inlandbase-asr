# OPEN: VAD / VOD expansion — "Association Data" vs "Assurance Document"

**Status**: open — needs PO confirmation, then glossary change request.
**Owner**: Hartmut (raise with PO / Program Team CTN)
**This is a working note, not arc42.** Outcome is a ctn-glossary fix (two table rows) or a mass rewrite; then delete this file. Sibling note: [member-vs-participant.md](member-vs-participant.md).

## The question

What do VAD and VOD officially expand to?

| | Body text (everywhere) | Acronym table (two rows) |
|---|---|---|
| VAD | Verifiable Association **Data** | BDI Verifiable **Assurance Document** |
| VOD | Verifiable Orchestration **Data** | BDI Verifiable Orchestration **Document** |

Not a typo-level difference: "Association Data" describes *what it contains*, "Assurance Document" describes *what it's for*. Token names land in code, claims, API contracts — fix before first issuance code.

## Evidence

| Source | Expansion |
|---|---|
| ctn-glossary body (§Technical Terms, PO-approved v1.2) | Verifiable Association/Orchestration **Data** |
| ctn-glossary acronym table (same doc) | BDI Verifiable **Assurance/Orchestration Document** |
| Original DIL source (`12-glossary/archive/2020522-DIL-CTN-glossary.md`) | **Same internal conflict** — body "Data" (l.825, l.839), table "Document" (l.878, l.880). Bug inherited, not introduced. |
| arc42 chapters 01, 05 (initiative overview, building blocks) | Verifiable Association **Data** — consistent |
| BDI Reference Architecture glossary (upstream, checked 2026-06-04) | **Defines neither VAD nor VOD.** No external tiebreaker — CTN-local term. |
| Archived dev glossary (`12-glossary/archive/GLOSSARY.md`) | "Data"; documented the drift: "Body wins; acronym tables drift. Do not propagate the acronym-table expansion." |

Score: every prose occurrence in every doc says **Data**; only the two acronym-table rows (and their copy in the original DIL source) say **Document**.

## Likely resolution

Table rows are the bug. Recommended: change request against ctn-glossary fixing two acronym-table rows to "Verifiable Association Data" / "Verifiable Orchestration Data" (drop the "BDI" prefix too — upstream BDI doesn't define these, prefix claims false provenance).

Only alternative: PO declares "Assurance Document" the intended official name → rewrite all body text in ctn-glossary + arc42 chapters 01/05 + archive notes. No evidence supports this; ask PO to confirm before assuming.

## Related: stale earlier names (record in GLOSSARY.md once generated)

From archived dev glossary — rewrite to VAD/VOD when touching old copy, never introduce:

| Stale name | Current |
|---|---|
| MembershipProof | VAD |
| BVAD ("Bewijs van Associatie Deelname") | VAD |
| ChainContextProof | VOD |
| BVOD ("Bewijs van Organisatie Deelname") | VOD |

These linger in PvA docs and earlier drafts. Not a PO decision — pure usage rule, belongs in `bdi-core/docs/arc42/12-glossary/GLOSSARY.md` usage layer.

## To update once decided

- [ ] ctn-glossary acronym table: VAD + VOD rows (formal change request, doc is Approved v1.2)
- [ ] Verify no other doc copied the "Assurance Document" expansion (grep before closing)
- [ ] `bdi-core/docs/arc42/12-glossary/GLOSSARY.md`: record canonical expansion + stale-names table + "evidence token, not access token" usage rule
- [ ] Delete this file
