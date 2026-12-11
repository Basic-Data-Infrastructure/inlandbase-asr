# Contributing to `asr-service`

## Java code formatting

Formatting is **build-enforced** via [Spotless](https://github.com/diffplug/spotless) driving an
Eclipse JDT formatter profile (ADR-00018). `./mvnw verify` fails on any unformatted file, so CI is the
authoritative gate — configure your IDE to format from the same profile and you will rarely hit it.

### The two commands

```sh
./mvnw spotless:apply    # format every Java file in this module
./mvnw spotless:check    # report violations without changing files (also runs during `verify`)
```

When a build fails on formatting, run `./mvnw spotless:apply` and commit the result.

### The single source of truth

`asr-service/config/eclipse-formatter.xml` — profile name **`asr-style`**. 120-column width, 4-space
indent (no tabs), K&R braces. All three IDEs below consume this one file. Pinned engine: Eclipse JDT
**4.40** (`spotless-eclipse-jdt.version` in `pom.xml`; 4.37 throws on Java 23+ `///` Markdown Javadoc).

Spotless also enforces, on top of the Eclipse profile:

- **Import order** `java, javax, jakarta, org, com, <others>`, static imports last — normalised, not preserved.
- **No wildcard imports** (`forbidWildcardImports`). Spotless cannot auto-expand these — replace
  `import x.y.*;` with explicit class imports yourself.
- Unused-import removal, trailing-whitespace trim, final newline.

### IDE setup

**IntelliJ IDEA** (primary) — install the **Adapter for Eclipse Code Formatter** plugin. IntelliJ's
native formatter only *approximates* the Eclipse JDT engine; the Adapter delegates to the real engine
for true parity with the build.
1. *Settings → Adapter for Eclipse Code Formatter*: enable it, choose *Use Eclipse's Code Formatter*,
   set the config file to `asr-service/config/eclipse-formatter.xml`, profile `asr-style`.
2. Select the bundled **Eclipse 4.40** engine (or supply matching JDT jars) so the plugin and the
   build agree; bump it in lock-step whenever `spotless-eclipse-jdt.version` changes.
3. *Settings → Tools → Actions on Save*: enable **Reformat code** and **Optimize imports**.

The shared scheme in `.idea/codeStyles/` (committed) sets the 120 margin, 4-space indent and import
order / wildcard thresholds (999) as a fallback for contributors without the Adapter plugin.

**Eclipse** — *Preferences → Java → Code Style → Formatter → Import…* `config/eclipse-formatter.xml`,
select the `asr-style` profile. Enable *Java → Editor → Save Actions → Format source code*. Set the
Organize Imports order to match the import order above.

**VS Code** — the [Language Support for Java](https://marketplace.visualstudio.com/items?itemName=redhat.java)
extension reads the profile via `java.format.settings.url`, preset in the repo's `.vscode/settings.json`
(with `editor.formatOnSave` on). No extra steps.
