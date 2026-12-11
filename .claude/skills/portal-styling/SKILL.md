---
name: portal-styling
description: Styling rules for the two portals (admin and participant) — design tokens, radii, shadows, spacing and text colour. Use when writing or changing a Vue template, Tailwind classes, a stylesheet or a design token in `asr-admin-portal`, `asr-participant-portal` or `portal-shared`, including a bug fix in a Vue view that touches its markup.
---

# Portal styling

Every token value lives once, in `bdi-core/portal-shared/src/theme/tokens.css`; both portals' `main.css` import it. Decision and reasoning: [TDR-CORE-0082](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0082-portal-design-tokens-one-source-on-tailwinds-scale.md).

In new or touched Vue code, avoid:

- **Arbitrary-value literals**: `text-[13px]`, `rounded-[11px]`, `p-[22px]`, `bg-[#…]`. Use the semantic classes (`text-meta`, `rounded-card`, `shadow-menu`), a Tailwind spacing step, or `h-(--control-h)`. If nothing fits, add a token to `tokens.css`, never a literal to the component.
- **A new radius or shadow as a raw number.** Make it a role over Tailwind's scale (`--radius-card: var(--radius-xl)`), and never redeclare Tailwind's own `--radius-sm`/`-lg`/… — that silently restyles every `rounded-sm`/`rounded-lg` in the app.
- **`text-ink-faint` on text someone has to read.** `ink-muted` is the lightest readable ink (4.5:1); `ink-faint` (3:1) is for disabled text and icons only.
- **A hex, px radius or shadow anywhere but `tokens.css`.** The one exception is the PrimeVue preset `bdi-core/portal-shared/src/theme/asrPreset.ts`, which holds the same values by hand, pinned by `asrPreset.spec.ts` — change both together.
- **A package `@import` in `tokens.css`.** Tailwind resolves it from the stylesheet's own directory, and `portal-shared` has no `node_modules`. For the same reason `main.css` stays one per portal.

About 670 `text-[Npx]`, 90 radius and 500 spacing literals predate these rules. Fix the ones in code you touch; do not sweep untouched files in an unrelated change.
