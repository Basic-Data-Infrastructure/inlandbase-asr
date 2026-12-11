---
name: configure-grill-with-docs
description: Repo-specific doc-target configuration for the doc-producing skills (owner-specific arc42 layout, BDI Core glossary, ADR/TDR conventions). Use whenever grill-with-docs or domain-modeling is invoked or about to run in this repo, and before writing or updating GLOSSARY.md, the glossary, an ADR or a TDR — apply these remappings before generating any documents.
user-invocable: false
---

# Configure the doc-producing skills for this repo

When `grill-with-docs` runs in this repo — or `domain-modeling`, which it delegates the actual writing to — remap the generic defaults: **do not** create root-level `GLOSSARY.md`, `GLOSSARY-MAP.md`, or `docs/adr/`. This is a layered repository with three accountable documentation owners. (Releases of the skill before 1.3 called these `CONTEXT.md` and `CONTEXT-MAP.md`; the mapping below is the same role under either name.)

## Doc targets

```
/
├── docs/
│   ├── arc42/README.md                  ← repository-wide architecture navigation index
│   ├── arc42/09-decisions/README.md     ← repository-wide ADR index
│   └── ai/adrs/README.md                ← repository-wide TDR index
├── bdi-core/docs/arc42/
│   ├── 09-decisions/                   ← Core ADRs + shared ADR template
│   │   └── tdr/                        ← owner-prefixed and unique legacy Core TDRs + shared TDR template
│   └── 12-glossary/                    ← canonical combined BDI/CTN glossary and AI summary
├── bdi-marketplace/docs/arc42/
│   └── 09-decisions/                   ← Marketplace ADRs and TDRs
└── inlandbase/docs/arc42/
    └── 09-decisions/                   ← Inlandbase ADRs and TDRs
```

## Glossary

The "challenge against the glossary" step checks **both** `bdi-core/docs/arc42/12-glossary/GLOSSARY.md` and `bdi-core/docs/arc42/12-glossary/bdi-and-ctn-glossary.md`. On conflict, the arc42 glossary wins.

## GLOSSARY.md rules

`bdi-core/docs/arc42/12-glossary/GLOSSARY.md` is a condensed summary of arc42 sources optimized for AI consumption, extended with low-level concepts relevant for development. Entry format follows `domain-modeling`'s own `GLOSSARY-FORMAT.md` (a sibling file in the installed skill); the rules below layer on top.

- **No redefinition**: GLOSSARY.md never redefines arc42 terms — it compresses and references them. Usage rules (`_Avoid_` lists, casing, ambiguity resolutions) are GLOSSARY.md's own layer and need no arc42 change.
- **Derivation tracking**: GLOSSARY.md carries front-matter listing its arc42 source files and the commit hash at derivation time. Regenerate (or at least review) GLOSSARY.md after any change to those sources.

  ```yaml
  ---
  derived-from:
    - bdi-core/docs/arc42/12-glossary/bdi-and-ctn-glossary.md
    - docs/arc42/05-building-blocks/...
  derived-at: <commit hash>
  ---
  ```

- **Candidates**: entries not derived from arc42 are marked `[candidate]`. Periodically (per sprint), promote accumulated candidates into arc42 via the normal change process (glossary change request or ADR); after promotion the entry loses its marker and becomes a derived reference.

## Decision records — two tiers

Decisions split into two tiers by audience. **Choose the tier first**, then use that tier's directory, template, sequence and README index.

- **ADR — Architecture Decision Record**: board-level, large-scale choices (stack, structure, identity, federation).
  - Location: the accountable owner's `docs/arc42/09-decisions/` tree, using one global **5-digit** sequence (`NNNNN-slug.md`). A **retired** number — one vacated by a demotion — is **never reused**; the repository-wide ADR index carries a row naming the replacement. The index ([`docs/arc42/09-decisions/README.md`](../../../docs/arc42/09-decisions/README.md)) records retired numbers and claims on unmerged branches. Derive the next free number across **all refs**, not just the checkout.
  - Use the shared Core template at `bdi-core/docs/arc42/09-decisions/ADR-TEMPLATE.md` — **not** `domain-modeling`'s `ADR-FORMAT.md`. Add the new ADR to the repository-wide index.
- **TDR — Technical Decision Record**: low-level, purely technical, builder-facing choices (schema tooling, DTO/intake field mapping, converters).
  - Location: the accountable owner's `docs/arc42/09-decisions/tdr/` tree, with a separate **4-digit** sequence per owner. New identifiers are `TDR-CORE-NNNN`, `TDR-MARKETPLACE-NNNN`, or `TDR-INLANDBASE-NNNN`; never create a new unprefixed TDR. Existing unique legacy IDs remain unchanged. The repository-wide TDR index is [`docs/ai/adrs/README.md`](../../../docs/ai/adrs/README.md).
  - Use the shared Core template at `bdi-core/docs/arc42/09-decisions/tdr/TDR-TEMPLATE.md`. Add the new TDR to the repository-wide index.

**Tier test — who decided it, not how big it feels.** An **ADR** records a decision the **PO** owns:
board-level and board-ratified. A **TDR** records a decision the **builders** own — and that includes
everything that comes out of a wayfinding, design or grilling session held *with the developer*. Such a
session produces a TDR however architectural its subject sounds, because no one in the room had the
authority to commit the board.

Secondary test, unchanged: a decision is a TDR when a future *reader of the code* needs it but an
architecture board would not weigh in.

**When in doubt, prefer TDR.** This default was previously the other way round and it was wrong: a TDR
can be promoted to an ADR by the PO at any time, whereas an ADR filed without the PO claims a
ratification that never happened — and it claims it in the tier the PO is expected to trust. Under-claim,
never over-claim.

**Records are authored at `Proposed`.** Only a human with the authority for that tier moves a record to
`Accepted`. An agent never authors a record at `Accepted`, and never ratifies one, in either tier — the
status flow below starts at `Proposed` for everything, including a record whose content everyone in the
session agreed with.

**Demotion — a record filed in the wrong tier.** Worked precedents include `00034` and `00036`, plus the
COMP-333 demotions of `00005`, `00007`, `00008`, `00010`, and `00013`. Preserve the prior approval history
when explicitly directed; otherwise the TDR starts at `Proposed` and only its owning authority may ratify it.
Move the record into its owner's TDR tree, **retire the vacated ADR number and never reuse it**, leave a
retired-number row in the ADR index naming the replacement TDR, and update every citation of the old id.
Demotion is not a supersede: there is one record in a new tier, so no `Superseded by` line is used.

Both tiers:
- Follow the status flow `Proposed → Accepted → Reviewed → Approved` (or `Rejected`).
- The skill's offer-record-sparingly test still applies (hard to reverse + surprising + real trade-off).
- Never edit the body of a record with status `Accepted` or later — file a new `Proposed` record that supersedes it and flip the old record's status line to `Superseded by <id>` (status line is the only permitted edit). **Exception:** `ADR-00002` (preferred stack) is an explicitly *living* record — it states it "will be extended over time as the stack evolves"; extend its stack table in place (bump `lastUpdate`, add a Status History line) rather than superseding.
  **Exception — factual correction (COMP-855).** A change that does not alter what was decided may be
  made in place: a broken path or link, a renamed symbol or identifier, a typo, a formatting or heading
  defect, or a statement of fact about the codebase that has since become untrue while the decision
  itself stands. Bump `lastUpdate` and add a Status History row naming what was corrected and the
  ticket — the same mechanism as the living-record exception above, so an in-place edit is never silent.
  **The line.** If a reader who acted on the old text would have done something different, it is a
  change of substance and needs a superseding record. Correcting `see docs/x.md` to `see docs/y.md` is a
  factual correction; narrowing the scope a decision applies to, adding or removing an option, or
  changing a stated consequence is not — even when it reads as a clarification. When in doubt,
  supersede: a superfluous superseding record is cheap and reversible, an unlogged change of substance
  is neither.
- Cross-tier references are by id (`ADR-00011`, `TDR-CORE-0001`) with relative-path links between the owner-specific `09-decisions/` trees.

## Precedence

When in doubt, the arc42 documents are leading. Within `09-decisions/`, the `README.md` conventions lead over template placeholder text.
