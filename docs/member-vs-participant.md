# OPEN: "Member" vs "Participant" — naming resolution needed

**Status**: open — needs decision before `bdi-core/docs/arc42/12-glossary/GLOSSARY.md` is generated and before first real domain code lands.
**Owner**: Hartmut (raise with PO / Program Team CTN)
**This is a working note, not arc42.** Outcome goes into an ADR or a ctn-glossary change request; then delete this file.

## The question

What do we call an organization onboarded to the CTN Association — in code, APIs, DB schema, token claims, and architectural copy: **Member** or **Participant**?

## Why now

- Code is greenfield (`asr-service` has only template code) — renaming later touches entities, endpoints, claims, contracts.
- `bdi-core/docs/arc42/12-glossary/GLOSSARY.md` regeneration derives from ctn-glossary, which would pick **Participant** — the previously documented resolution (deleted root `GLOSSARY.md`) picked **Member**. Whichever runs first silently wins unless decided explicitly.
- The term names the core entity of the ASR.Å Worst possible place for ambiguity.

## Evidence by source

| Source | Term used | Notes |
|---|---|---|
| BDI Reference Architecture glossary | **Member** | Canonical upstream term |
| ctn-glossary preamble | — | "where they differ, the BDI gitbook is leading" → favors Member |
| ctn-glossary body (PO-approved v1.2) | **Participant** | Pervasive; "Member (Founding)" reserved for board orgs; explicit entry: "all organizations that join after founding are called **Participants**" |
| CTN legal form | **Participant** | Coöperatieve Vereniging has no "members" in Dutch legal sense; charter reserves Member for Founding Members (Contargo, ITG, Van Berkel) |
| ADR-00003 (arc42, accepted process) | **Member** | Original title/filename used "members" — arc42 was inconsistent with own glossary (since resolved: renamed to "…participants") |
| PvA documents / stakeholder talk | **Participant** / Deelnemer | Dutch-language context |
| Keycloak | "member" | Built-in group/organization membership vocabulary — collision risk either way |
| Deleted root GLOSSARY.md (git: `git show 7e0d3b7:GLOSSARY.md`) | **Member** | Resolved via BDI-ref precedence; treated Participant as alias to rewrite |

## Prior resolution (deleted, for reference)

> Per BDI Reference Architecture glossary, "Member" is the canonical term — and the CTN glossary's own preamble states "where they differ, the BDI gitbook is leading," so this definition wins.
> CTN-local divergence: the CTN association is legally a Coöperatieve Vereniging … reserves "Member" for Founding Members only and uses "Participant" for everyone else. Operationally and architecturally we still use Member per BDI ref; the CTN-legal usage is a property of the legal form, not of the BDI vocabulary.
> When to qualify: write **BDI Member** when surrounding text uses CTN-legal vocabulary, or when collision with Keycloak group "member" is possible.

## Options

### A — Member (BDI-canonical)
- Pro: matches BDI ref architecture (interop, federation with other Associations), matches ADR-00003, matches deleted resolution.
- Pro: ctn-glossary preamble itself grants precedence to BDI gitbook.
- Con: contradicts ctn-glossary body and CTN legal documents; PO/stakeholder copy says Participant; perpetual translation at the human boundary.
- Con: collides with Keycloak "member" vocabulary (group membership) — needs qualifying convention.

### B — Participant (CTN/PO term)
- Pro: matches approved glossary body, legal form, PvA, stakeholder language. Zero translation toward PO/stakeholders.
- Pro: no Keycloak collision.
- Con: diverges from BDI ref vocabulary in code that is supposed to be BDI-generic (Core layer must be association-agnostic — other Associations may not be coöperaties and may use Member).
- Con: ADR-00003 and any BDI-facing interfaces need the Member term anyway → translation at the federation boundary instead.

### C — Split by layer
- Core/BDI-generic code: **Member**; CTN-specific layer + human-facing copy: **Participant**, with documented mapping.
- Pro: each audience gets its native term; matches the 3-layer model (Core must not contain CTN vocabulary).
- Con: mapping is permanent cognitive overhead; boundary discipline must be enforced in review.

## Decision vehicle

1. Raise with PO / Program Team — this touches the approved glossary either way.
2. Record outcome as ADR (`docs/arc42/09-decisions/`, next free number) — it meets the test: hard to reverse, surprising, real trade-off.
3. If outcome ≠ ctn-glossary body: file glossary change request (formal process, doc is Approved v1.2).

## To update once decided

- [ ] ctn-glossary entries: Member (Founding), Participant, Association Register, User
- [ ] ctn-glossary acronym table — VAD/VOD expansion conflict tracked separately in [vad-vod-expansion.md](vad-vod-expansion.md); bundle both into one change request if possible
- [ ] ADR-00003 wording (title uses "members")
- [ ] New ADR recording this decision
- [ ] `bdi-core/docs/arc42/12-glossary/GLOSSARY.md` (generate after decision, include qualifying/usage rules: when to write "BDI Member", Keycloak collision note)
- [ ] Delete this file
