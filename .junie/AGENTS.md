# CLAUDE.md

## AI Guidelines
This project follows the shared AI guidelines defined in `AGENTS.md`. 
Refer to that file for general project context, tech stack details, and AI-specific best practices.

## Architecture & Technical Decision Records (ADR/TDR) Guideline

### Creating an ADR or TDR
When writing a new Architecture Decision Record (ADR) or Technical Decision Record (TDR):
- For ADRs: use `bdi-core/docs/arc42/09-decisions/ADR-TEMPLATE.md` in the accountable owner's `docs/arc42/09-decisions/` tree.
- For TDRs: use `bdi-core/docs/arc42/09-decisions/tdr/TDR-TEMPLATE.md` in the accountable owner's `docs/arc42/09-decisions/tdr/` tree, numbered `TDR-CORE-NNNN`, `TDR-MARKETPLACE-NNNN` or `TDR-INLANDBASE-NNNN`.
- Ensure records are numbered sequentially and monotonically.
- **Before creating any ADR/TDR**: check for the highest used number in all remote branches to prevent collisions.
- **After creating a new ADR/TDR**: nudge the human to push this as early as possible, perhaps as a separate PR ahead of the implementation.

### Architectural Decisions
When making any architectural decision during a task:
- You **MUST ASK** the user if an ADR needs to be proposed before proceeding with the implementation of that decision.
  When introducing new entities or concepts, consider if it needs to be added to the glossary.
