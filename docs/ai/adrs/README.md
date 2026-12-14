---
status: Published
lastUpdate: 2026-12-08
---

# Technical Decision Records (TDRs)

TDRs capture builder-owned technical decisions. Canonical records live under the accountable owner's `docs/arc42/09-decisions/tdr/` tree; this file is the repository-wide navigation index, not a separate record store.

## Owner trees

| Owner | Arc42 home | TDR identifiers |
|---|---|---|
| BDI Core | [Core arc42 index](../../../bdi-core/docs/arc42/README.md) | `TDR-CORE-NNNN` |
| BDI Marketplace | [Marketplace arc42 index](../../../bdi-marketplace/docs/arc42/README.md) | `TDR-MARKETPLACE-NNNN` |
| Inlandbase | [Inlandbase arc42 index](../../../inlandbase/docs/arc42/README.md) | `TDR-INLANDBASE-NNNN` |

Each owner's `09-decisions/tdr/` directory contains its canonical TDRs and the shared template is [here](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-TEMPLATE.md). The [ADR index](../../../docs/arc42/09-decisions/README.md) lists architecture-tier records across all owners.

The KvK acquisition and verified-identifier write-guard record is owned by Core: [TDR-CORE-0113](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0113-kvk-one-call-acquisition-and-write-guard-semantics.md) (Proposed).

The generic admin-judgement evidence mechanism is proposed as [TDR-CORE-0114](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0114-generic-admin-judgement-evidence-mechanism.md), with [TDR-CORE-0058](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0058-admin-judgement-recorded-as-evidence.md) retained as superseded implementation history.

The provider-neutral email contract is proposed as [TDR-CORE-0115](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0115-owner-supplied-email-provider-implementations.md), succeeding accepted [TDR-CORE-0103](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0103-email-spi.md) for provider-selection scope.

The release policy, candidates `x.y.z-rc.n` on every merge and a public version only after PO approval, is proposed as [TDR-CORE-0116](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0116-release-candidates-and-po-approved-releases.md), amending [TDR-CORE-0092](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0092-versioning-and-artifact-contract-after-the-split.md).

## Identifier conventions

- Every TDR, including migrated historical records, uses its owner's prefix and one four-digit sequence across all directories belonging to that owner. Infrastructure decisions use Inlandbase's sequence.
- Existing numeric suffixes are preserved when adding the owner prefix; none of the legacy identifiers remain bare. When duplicate suffixes shared one owner during migration, the original root series retained the suffix and the other records received the next free number.
- Before allocating a new number, check all remote branches. Cross-layer decisions are assigned to one accountable owner; there is no shared fourth namespace.
- A superseded TDR retains its file and uses `Superseded by TDR-OWNER-NNNN` in its status.
- Cross-tier references use IDs such as `ADR-00011` and `TDR-CORE-0001`, with links to the canonical owner-tree paths.

The owner-prefix convention and migration policy are proposed in [TDR-CORE-0112](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0112-owner-namespaced-tdr-identifiers.md).
