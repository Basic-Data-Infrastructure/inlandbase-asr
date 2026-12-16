---
name: portal-styling
description: Styling rules for the two portals (admin and participant) — design tokens, radii, shadows, spacing and text colour, and reusing components from Storybook. Use when writing or changing a Vue template, Tailwind classes, a stylesheet or a design token in `asr-admin-portal`, `asr-participant-portal` or `portal-shared`, including a bug fix in a Vue view that touches its markup.
---

# Portal styling

Every token value lives once, in `bdi-core/portal-shared/src/theme/tokens.css`; both portals' `main.css` import it. Decision and reasoning: [TDR-CORE-0082](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0082-portal-design-tokens-one-source-on-tailwinds-scale.md).

In new or touched Vue code, avoid:

- **Arbitrary-value literals**: `text-[13px]`, `rounded-[11px]`, `p-[22px]`, `bg-[#…]`. Use the semantic classes (`text-meta`, `rounded-card`, `shadow-menu`), a Tailwind spacing step, or `h-(--control-h)`. If nothing fits, add a token to `tokens.css`, never a literal to the component.
- **A new radius or shadow as a raw number.** Make it a role over Tailwind's scale (`--radius-card: var(--radius-xl)`), and never redeclare Tailwind's own `--radius-sm`/`-lg`/… — that silently restyles every `rounded-sm`/`rounded-lg` in the app.
- **`text-ink-faint` on text someone has to read.** `ink-muted` is the lightest readable ink (4.5:1); `ink-faint` (3:1) is for disabled text and icons only.
- **A hex, px radius or shadow anywhere but `tokens.css`.** The one exception is the PrimeVue preset `bdi-core/portal-shared/src/theme/asrPreset.ts`: it reads its brand scale from `tokens.css`, but holds its neutrals and radii by hand, pinned by `asrPreset.spec.ts` — change both together.
- **A brand colour outside the brand block of `tokens.css`.** That block (`--color-brand-50` … `-950`, the ring and the two hovers) is the one place a client's colour is set. Views use `accent`, never `brand-*` directly. Files that cannot read CSS (favicons, e-mail templates) hold the hex and are listed in the participant portal's `brandCopies.spec.ts`, which fails on a copy that is out of step or not listed.
- **A package `@import` in `tokens.css`.** Tailwind resolves it from the stylesheet's own directory, and `portal-shared` has no `node_modules`. For the same reason `main.css` stays one per portal.

## Components: Storybook first

Before building or restyling a piece of UI, look in Storybook for a component that already does it. The stories are the catalogue: `asr-admin-portal/src/main/webui/src/stories/` (`shared/` for both portals, `admin/` for the admin portal) and `asr-participant-portal/src/main/webui/src/stories/`. Run it with `npm run storybook` in `asr-admin-portal/src/main/webui` (port 6006).

Avoid:

- **Markup copied from another view** (a pill, a card, a drop zone). Reuse the component; when the thing is still loose markup inside a view, extract it into `src/components/` first, then use it in both places.
- **Restyling one instance.** A change the designer asks for on one screen goes into the component, so every screen that uses it changes with it. Check every state and every page that uses it.
- **A design behind a mock state.** A mock toolbar state picks the data, never which component or layout shows. A redesign replaces the old UI in every state; never `if (mock state is X) new design, else old design`. `noMockStateGatedUi.spec.ts` (admin portal) fails on a view or component that reads the mock state. Before calling a change done, look at it in at least two other states.
- **A new or changed component without its story.** Add or update its `*.stories.ts` in the same change, with every state side by side (empty, filled, disabled, locked, error…).

About 670 `text-[Npx]`, 90 radius and 500 spacing literals predate these rules. Fix the ones in code you touch; do not sweep untouched files in an unrelated change.
