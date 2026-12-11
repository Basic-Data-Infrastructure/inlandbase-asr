---
title: Quinoa/Vue runtime extensibility — can a 3rd-party jar contribute frontend GUI, and what shape must /start return?
date: 2026-07-21
ticket: COMP-284 (wayfinder research under map COMP-283)
branch: research/comp-284-quinoa-extensibility (throwaway — not merged, not pushed)
status: research findings — no production code changed
grounded-in:
  - asr-frontend/pom.xml (Quinoa 2.8.3, Quarkus 3.36.0)
  - asr-frontend/src/main/resources/application.properties (quinoa config)
  - asr-frontend/src/main/webui/vite.config.ts, package.json
  - asr-frontend/src/main/webui/src/router/index.ts
  - asr-service .../spi/OnboardingProvider.java, .../onboarding/dto/OnboardingStartResp.java,
    .../onboarding/rest/OnboardingStartResource.java, .../nl/ctn/asr/onboarding/CtnCountryOnboardingProvider.java
  - bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0109-evolving-to-quarkus-extensions.md
---

# Quinoa/Vue runtime extensibility (COMP-284)

## The question

In this Quinoa deployment (Quarkus serving a built Vue 3 SPA), can a third-party jar placed on
the ASR classpath contribute **both** a backend `OnboardingProvider` (already an SPI) **and** the
frontend GUI for that provider's intake wizard (e.g. a France onboarder)? And — because it blocks
the COMP-285 contract-shape decision — should `/v1/onboarding/start` hand back a **navigable URL**
or an **identifier/key**?

**One-line answer.** The backend half is already solved (CDI/SPI, and the TDR-CORE-0109 path to
drop-in Quarkus-extension jars). The frontend half is the hard constraint: **Quinoa's Vue bundle
is strictly build-time and immutable at runtime**, so a jar can only surface UI through mechanisms
that live *outside* the Vite build graph. Every such mechanism is driven by a **runtime URL**, not
by a key that resolves against pre-bundled components. Therefore the `/start` descriptor should be
shaped as a **URL** (see recommendation).

---

## 1. Is Quinoa's Vue bundle build-time or runtime?

**Build-time, baked into one immutable artifact.** This is grounded in both the Quinoa docs and
this project's config.

As-built config (`asr-frontend/src/main/resources/application.properties`):

```
quarkus.quinoa.ui-dir=src/main/webui      # the Vite/Vue project
quarkus.quinoa.build-dir=dist             # Vite build.outDir
quarkus.quinoa.package-manager-install=true
quarkus.quinoa.ci=true
quarkus.quinoa.run-tests=true
quarkus.quinoa.enable-spa-routing=true
```

What Quinoa mechanically does (Quarkus Quinoa guide):
- During the **Quarkus build**, Quinoa runs the package manager (`npm ci`, then the `build`
  script → `vue-tsc -b && vite build`) and copies the Vite output from `dist/` into the
  application's static resources, where it is served in production as plain static files. The
  built SPA becomes part of the single immutable Quarkus artifact.
- In **prod**, Quinoa is a static-file server for that baked output plus SPA-routing fallback
  (`enable-spa-routing=true` rewrites unknown non-API paths to `index.html`). There is no runtime
  Node/Vite process and no runtime rebuild.
- Quinoa's **dev mode** can proxy to a live Vite dev server, but that is a dev-only convenience and
  is explicitly disabled here under `@QuarkusTest`/prod. It is not a runtime extension seam.

Consequence: **a jar added to the classpath cannot inject anything into the Vite module graph.**
The graph is sealed at build time on the machine that has `src/main/webui`. Anything a jar ships is,
by definition, *outside* that graph.

Sources:
- Quarkus Quinoa extension guide — build/serve model, `ui-dir`/`build-dir`, SPA routing, dev proxy:
  https://docs.quarkiverse.io/quarkus-quinoa/dev/
- Vite build (Rollup, static output to `outDir`): https://vite.dev/guide/build

---

## 2. Runtime options for a jar to surface UI

Five candidate mechanisms. The dividing line is whether the mechanism needs the provider's code
present **at SPA build time** (→ dead for a third-party jar) or can run from a **URL discovered at
runtime** (→ works when the UI ships separately).

### 2a. Static assets from the jar (`META-INF/resources`) — VIABLE, URL-based

Quarkus (Vert.x HTTP layer) serves any file placed under `META-INF/resources/` of **any jar on the
classpath** as a static web resource, at a path mirroring its location in that folder. So a
`fr-onboarder.jar` can ship `META-INF/resources/onboarding/fr/index.html` (+ its own JS/CSS bundle)
and the *same* Quarkus app will serve it at `/onboarding/fr/index.html` with no rebuild of the SPA.

- The jar's UI is **self-contained** — it brings its own JS/CSS (it is not part of Vite's graph and
  gets none of the host's bundling, tree-shaking, or shared deps).
- Limits: path/prefix collisions between jars; assets served as-is (no build-time optimization);
  must coexist with Quinoa's SPA-routing fallback (pick a path prefix the SPA router does not claim,
  or exclude it from `enable-spa-routing`).
- The host reaches it via a **URL** (navigate, or embed via iframe/ES-import). There is no key that
  the baked SPA could resolve against — it must be a URL.

Source: Quarkus "Serving static resources … from `META-INF/resources`" —
https://quarkus.io/guides/http-reference#serving-static-resources

### 2b. Dynamic ES-module import from a provider-supplied URL — VIABLE, URL-based

The host SPA can call `import(/* @vite-ignore */ runtimeUrl)` where `runtimeUrl` is only known at
runtime. `@vite-ignore` tells Vite/Rollup **not** to try to analyze/bundle the target — so the
module is fetched over the network at runtime and is *not* in the build graph. This is exactly the
mechanism that lets a jar (or any origin) hand back a URL to an ES module the SPA loads on demand.

- Requires a runtime **URL** (a bare specifier/key cannot be resolved — there is nothing in the
  build to map it to).
- The remote module must expose a stable contract (e.g. a `mount(el, props)` export). Sharing the
  host's Vue instance across a separately-built module is fragile (duplicate Vue, differing versions);
  Web Components (2c) or Module Federation (2e) address that.

Sources:
- Vite dynamic import & the `@vite-ignore` escape hatch:
  https://vite.dev/guide/features#dynamic-import
- Rollup on why fully-dynamic targets are excluded from the graph:
  https://rollupjs.org/configuration-options/#output-inlinedynamicimports (dynamic-import semantics)

### 2c. Web Components / Custom Elements — VIABLE, URL-based

A jar can ship a script that `customElements.define('fr-onboarder', …)`. The host loads that script
by **URL** (from `META-INF/resources` or another origin) and then renders `<fr-onboarder>`. Custom
elements are framework-agnostic and style-encapsulated (Shadow DOM), so the provider UI need not be
Vue. Vue can both *author* custom elements (`defineCustomElement`) and *consume* third-party ones.

- Runtime-loadable: the element definition is a script fetched at runtime; the tag name is only
  meaningful once that script has run. Still fundamentally URL-driven (you need the script URL).
- Limits: styling/theming across the Shadow DOM boundary, and passing rich data (attributes are
  strings; use properties/events).

Sources:
- MDN — Using custom elements: https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_custom_elements
- Vue.js — Vue and Web Components: https://vuejs.org/guide/extras/web-components

### 2d. Module Federation (`@originjs/vite-plugin-federation`) — VIABLE, URL-based

Webpack/Vite Module Federation lets a **host** load **remote** modules from a remote's `remoteEntry`
at runtime, with shared dependencies (one Vue instance across host + remote). The remote entry is a
URL. Federation supports **dynamic remotes** — the remote URL can be provided at runtime rather than
hard-coded in the host's build config — which is precisely the "jar hands back a URL" shape.

- Strongest integration (shared Vue, proper module boundaries) but the heaviest to operate: the
  remote must be built as a federation remote, versions of shared deps must be compatible, and the
  Vite plugin has known constraints (build-mode only for some features, `build.target`/`minify`
  requirements). It is the most machinery for what is, contractually, still just "load a URL."
- Even the *static* form needs only a URL at build; the *dynamic* form needs only a URL at runtime.
  Neither is an opaque key resolved against baked components.

Sources:
- `@originjs/vite-plugin-federation` (README: remotes, dynamic remotes, shared, constraints):
  https://github.com/originjs/vite-plugin-federation
- Module Federation concept: https://module-federation.io/guide/start/index.html

### 2e. iframe embedding — VIABLE, URL-based

The provider UI runs at its **own URL** (its origin, or a jar's `META-INF/resources` path) inside an
`<iframe src="…">`. Maximum isolation (separate document, CSS, JS), so the provider can ship any
stack. Communication is `postMessage`; styling/layout integration and deep-linking are the costs.

Source: MDN — `<iframe>` and `Window.postMessage()`:
https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage

### Not viable for a third-party jar

- **Contributing to the host's Vite build** (as a jar-shipped Vue SFC/route): impossible without the
  jar's sources being present on the FE build machine and referenced in the build — that is not
  "drop a jar on the classpath," that is rebuilding the SPA. This is the mechanism a **baked-in**
  key would require, and it is exactly what a third-party jar cannot do.

---

## 3. What each mechanism implies for the `/start` descriptor

| Mechanism | Needs code baked into SPA build? | Descriptor value the provider hands back |
|---|---|---|
| Component baked into the Vite graph (status quo) | **Yes** | identifier/route/key (dead unless FE already ships that country) |
| Static assets from jar (`META-INF/resources`) | No | **URL** |
| Dynamic ES import (`@vite-ignore`) | No | **URL** (module) |
| Web Component script | No | **URL** (script) + tag name |
| Module Federation (dynamic remote) | No | **URL** (remoteEntry) |
| iframe | No | **URL** |

**Every runtime-pluggable mechanism is URL-driven.** The *only* shape that works with an
**identifier/key** is the one that requires the country's code to already be inside the SPA build —
which by construction a future third-party jar cannot achieve. So an identifier descriptor
structurally forecloses the pluggable future; a URL descriptor preserves it.

---

## 4. As-built state in THIS project (why this is a live fork in the road)

- Backend SPI `OnboardingProvider.start()` **already returns a String** documented as *"frontend
  route of the provider's wizard entry page, **relative to the frontend's base URL**"*
  (`OnboardingProvider.java`), surfaced as `OnboardingStartResp(String wizardUrl)` with OpenAPI
  example `"wizardUrl": "join-nl.html"` (`OnboardingStartResource.java`). Today's providers
  (`CtnCountryOnboardingProvider` for NL/DE/BE) just return a constant relative route.
- The Vue frontend **bakes NL/DE/BE in**: `router/index.ts` hard-codes the routes and even the
  country set — `path: '/register/:country(nl|de|be)'` — with **statically imported** view
  components (`ApplicationWizardView`, etc.). This is the "identifier resolves against baked-in
  components" pattern in the flesh: it works only because `nl|de|be` are compiled into the bundle.
- TDR-CORE-0109 ("Evolving from package plugins to Quarkus extensions") is the stated look-ahead: SPI
  implementations become **drop-in classpath jars** discovered by Quarkus scanning, with the SPI
  interface held stable. The backend is being designed for exactly the future this ticket asks about.

The mismatch: the *backend* is on a path to drop-in jars, but a relative-route descriptor can only
ever point at UI **the SPA already contains**. A France jar dropped on the classpath could register
its `OnboardingProvider` and even serve its own UI from `META-INF/resources` — but a relative route
like `join-fr.html` interpreted against the SPA's own base URL would 404 (the SPA router has no such
route and the SPA never bundled that code).

---

## 5. Recommendation for COMP-285: return a URL, not an identifier

**Shape the `/start` (and per-stage) descriptor field as a URL.** Concretely: the descriptor's
navigable field should be an absolute-or-root-relative **URL/href** that the frontend simply
navigates to (or embeds), rather than a bare route name / country key that only the baked SPA can
resolve.

Why this is the shape that preserves the pluggable future without over-building now:

1. **It is the only shape every runtime mechanism can satisfy.** `META-INF/resources` assets,
   dynamic ES import, Web Components, Module Federation and iframes are *all* URL-driven. An
   identifier only works for baked-in code — the one thing a third-party jar can never deliver.
   Choosing "identifier" would quietly make COMP-285 a decision to *never* support third-party FE.
2. **It costs nothing today.** For the baked NL/DE/BE wizards, the URL is just a **root-relative
   path** the SPA already owns (e.g. `/my-requests/{id}/apply` or the current `join-nl.html`). The
   FE navigates to it exactly as it would resolve a route — no extra machinery, no federation, no
   runtime imports built now. We are not building the plugin loader; we are only *not foreclosing* it.
3. **It keeps the backend honest about origin.** The SPI comment already notes "the service does not
   know the frontend's origin," which is precisely why a URL (root-relative today, absolute/cross-
   origin later for a jar shipping at its own origin) is the right abstraction — an identifier
   pretends the FE topology is fixed and known.
4. **The upgrade path is monotonic.** Baked country → root-relative URL into the SPA. Future jar →
   URL into `META-INF/resources` (same origin) or an absolute URL (own origin). The field's *type*
   never changes; only what it points at changes. An identifier field would require a breaking
   contract change the day the first third-party jar arrives.

**Guardrails to note for COMP-285 (so "URL" is not over-read):**
- Treat the value as an **opaque navigable href the FE does not parse**, not a template the FE
  pattern-matches — parsing reintroduces the baked-in coupling by the back door.
- Keep it **root-relative for the in-SPA cases** now; allow absolute later. Validate/allow-list
  origins server-side when cross-origin jars become real (open-redirect / trust surface).
- This decision is about the **descriptor field shape only**. It does not commit us to Module
  Federation or any runtime loader — those remain future choices the URL shape leaves open.

**Verdict: URL.** It is free for the NL/DE/BE-baked present, and it is the single shape under which a
future third-party onboarder jar could contribute its own intake UI at all.

---

## Sources (primary)

- Quarkus Quinoa extension guide: https://docs.quarkiverse.io/quarkus-quinoa/dev/
- Quarkus HTTP reference — serving static resources (`META-INF/resources`):
  https://quarkus.io/guides/http-reference#serving-static-resources
- Vite — build: https://vite.dev/guide/build
- Vite — features / dynamic import & `@vite-ignore`: https://vite.dev/guide/features#dynamic-import
- Rollup — dynamic import handling: https://rollupjs.org/configuration-options/
- MDN — Using custom elements: https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_custom_elements
- MDN — `Window.postMessage()`: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
- Vue.js — Vue and Web Components: https://vuejs.org/guide/extras/web-components
- `@originjs/vite-plugin-federation`: https://github.com/originjs/vite-plugin-federation
- Module Federation: https://module-federation.io/guide/start/index.html
- In-repo: TDR-CORE-0109 (bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0109-evolving-to-quarkus-extensions.md)
