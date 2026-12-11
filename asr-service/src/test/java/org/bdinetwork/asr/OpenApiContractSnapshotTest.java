package org.bdinetwork.asr;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.CoreUiPackage;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Pins the provenance of the OpenAPI snapshots the portals generate their types from: the Core part (the installed
/// `@basic-data-infrastructure/core-ui` package's snapshot) and the committed CTN part are exact slices of what this
/// service publishes that together cover all of it, and what it publishes offers only endpoints this service serves.
///
/// @apiNote Under [ADR-00023]'s four tiers the frontend is proven against a stub, which leaves the generated types as
///          the only thing between that stub and backend drift — so a snapshot that is stale, or hand-edited to look
///          right, disarms the tier without failing anything.
/// @implNote A `@QuarkusTest` because Quarkus augmentation writes the spec
///           (`quarkus.smallrye-openapi.store-schema-directory`); a plain unit test can run before the file exists and
///           pass by reading nothing.
@QuarkusTest
class OpenApiContractSnapshotTest {

    /// Written by augmentation into the module build directory, resolved through [ModuleFiles] so it does not depend on
    /// the directory the JVM was started in.
    private static final Path GENERATED = ModuleFiles.at("target/generated/openapi/openapi.json");

    /// The frontend's committed type sources, read and never written here — TDR-INLANDBASE-0004 keeps the frontend
    /// build independent of an asr-service build, so only this direction is allowed. Each CTN portal types the CTN
    /// endpoints from its own copy of the CTN part, read from its sibling module. The Core part is the
    /// `openapi/openapi.json` of the installed `@basic-data-infrastructure/core-ui` package ([CoreUiPackage]); Core's
    /// own snapshot is kept in step by the Core repository, not from here.

    private static final List<Path> COMMITTED_ASSOCIATION = List.of(
            ModuleFiles.at("../asr-participant-portal/src/main/webui/openapi/ctn-openapi.json"),
            ModuleFiles.at("../asr-admin-portal/src/main/webui/openapi/ctn-openapi.json"));

    /// The CTN association's own endpoints: the paths with a `ctn-<country>` segment, the rule `splitContract.mjs`
    /// splits by.
    private static final Pattern ASSOCIATION_PATH = Pattern.compile("/ctn-[a-z]{2}(/|$)");

    private static final String SCHEMA_REF = "#/components/schemas/";

    private static final String REFRESH_HINT = """
            Refresh the snapshots instead of editing them by hand: build asr-service, then run `npm run sync-api` from \
            asr-participant-portal/src/main/webui and commit the result.""";

    /// Outbound `@RegisterRestClient` interfaces that smallrye-openapi scans as if this service served them.
    private static final List<String> OUTBOUND_PATHS = List.of("/basisprofielen/{kvkNummer}", "/check-vat-number",
            "/lei-records");

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Test
    @DisplayName("published contract offers no outbound third-party client path")
    void publishedContract_offersOnlyEndpointsWeServe() {
        assertThat(publishedPaths())
                .as("`mp.openapi.scan.exclude.packages` keeps the KVK, VIES and GLEIF clients out of the contract")
                .doesNotContainAnyElementsOf(OUTBOUND_PATHS);
    }

    /// Untagged: schema names depend on neither the database nor the OIDC profile, so the guard runs in every tier,
    /// including Docker-less runs.
    @Test
    @DisplayName("published contract has no generator-numbered schema name")
    void publishedContract_hasNoNumberedSchemaNames() {
        JsonNode schemas = read(GENERATED).path("components").path("schemas");
        assertThat(schemas.isObject()).as("the generated spec declares component schemas").isTrue();

        Set<String> names = new TreeSet<>();
        schemas.fieldNames().forEachRemaining(names::add);

        Set<String> declared = DeclaredSchemaNames.ofProductionCode().names();
        assertThat(NumberedSchemaNames.in(names, declared))
                .as("Two types share a simple name and the generator numbered the second. Pin an explicit "
                        + "`@Schema(name = ...)` on each of them so the published name does not depend on scan order.")
                .isEmpty();
    }

    /// `@Tag("requires-database")`: not a DB dependency, but the no-docker profile that tag also gates disables OIDC
    /// (`quarkus.oidc.enabled=false`), which changes the generated `SecurityScheme` from `openIdConnect` to a plain
    /// bearer scheme — an unavoidable mismatch against the committed snapshots in that profile.
    @Test
    @Tag("requires-database")
    @DisplayName("committed Core and CTN snapshots are exact slices of what this service generates")
    void committedSnapshots_areExactSlicesOfTheGeneratedContract() {
        JsonNode generated = contractOf(GENERATED);
        for (Path snapshot : committedSnapshots()) {
            assertThat(snapshot).as("a committed OpenAPI snapshot").exists();
            JsonNode part = contractOf(snapshot);
            assertThat(driftBetween(part, sliceOf(generated, part)))
                    .as("The snapshot %s has drifted from what asr-service generates, at the locations below. %s",
                            snapshot.getFileName(), REFRESH_HINT)
                    .isEmpty();
            assertThat(unresolvedSchemaRefs(part))
                    .as("%s refers to schemas it does not declare, so its types cannot be generated on their own",
                            snapshot.getFileName())
                    .isEmpty();
        }
    }

    @Test
    @Tag("requires-database")
    @DisplayName("committed snapshots split the contract into Core and CTN and lose nothing")
    void committedSnapshots_splitTheContractWithoutLoss() {
        JsonNode generated = contractOf(GENERATED);
        JsonNode core = contractOf(CoreUiPackage.openApi());
        JsonNode association = contractOf(COMMITTED_ASSOCIATION.getFirst());

        assertThat(names(core.get("paths"))).as("Core paths").noneMatch(path -> ASSOCIATION_PATH.matcher(path).find());
        assertThat(names(association.get("paths"))).as("CTN paths")
                .allMatch(path -> ASSOCIATION_PATH.matcher(path).find());
        assertThat(union(core.get("paths"), association.get("paths"))).as("paths of the two parts. %s", REFRESH_HINT)
                .isEqualTo(names(generated.get("paths")));
        assertThat(union(schemasOf(core), schemasOf(association))).as("schemas of the two parts. %s", REFRESH_HINT)
                .isEqualTo(names(schemasOf(generated)));
        for (Path copy : COMMITTED_ASSOCIATION) {
            assertThat(driftBetween(contractOf(copy), association)).as("%s is the same CTN part in every portal", copy)
                    .isEmpty();
        }
    }

    private static List<Path> committedSnapshots() {
        List<Path> snapshots = new ArrayList<>(List.of(CoreUiPackage.openApi()));
        snapshots.addAll(COMMITTED_ASSOCIATION);
        return snapshots;
    }

    /// The generated contract cut down to the paths, schemas and tags `part` names, so a slice compares equal to it
    /// exactly when every entry it keeps is the generated one.
    private static JsonNode sliceOf(JsonNode generated, JsonNode part) {
        ObjectNode slice = generated.deepCopy();
        slice.set("paths", only(generated.get("paths"), names(part.get("paths"))));
        ((ObjectNode) slice.get("components")).set("schemas", only(schemasOf(generated), names(schemasOf(part))));
        if (generated.has("tags")) {
            Set<String> kept = new TreeSet<>();
            part.path("tags").forEach(tag -> kept.add(tag.path("name").asText()));
            ArrayNode tags = MAPPER.createArrayNode();
            generated.get("tags").forEach(tag -> {
                if (kept.contains(tag.path("name").asText())) {
                    tags.add(tag);
                }
            });
            slice.set("tags", tags);
        }
        return slice;
    }

    private static ObjectNode only(JsonNode entries, Set<String> kept) {
        ObjectNode result = MAPPER.createObjectNode();
        entries.properties().forEach(entry -> {
            if (kept.contains(entry.getKey())) {
                result.set(entry.getKey(), entry.getValue());
            }
        });
        return result;
    }

    private static Set<String> unresolvedSchemaRefs(JsonNode part) {
        Set<String> declared = names(schemasOf(part));
        Set<String> unresolved = new TreeSet<>();
        part.findValuesAsText("$ref").stream().filter(ref -> ref.startsWith(SCHEMA_REF))
                .map(ref -> ref.substring(SCHEMA_REF.length())).filter(name -> !declared.contains(name))
                .forEach(unresolved::add);
        return unresolved;
    }

    private static JsonNode schemasOf(JsonNode contract) {
        return contract.path("components").path("schemas");
    }

    private static Set<String> names(JsonNode node) {
        Set<String> names = new TreeSet<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    /// Where the two specs disagree, as slash-separated locations. Reporting locations rather than asserting the trees
    /// are equal keeps a failure readable: these documents are ~98 kB, so a plain `isEqualTo` prints both in full and
    /// buries the one line that changed.
    private static List<String> driftBetween(JsonNode committed, JsonNode generated) {
        List<String> drift = new ArrayList<>();
        collectDrift("", committed, generated, drift);
        return drift;
    }

    private static void collectDrift(String location, JsonNode committed, JsonNode generated, List<String> drift) {
        if (committed.equals(generated)) {
            return;
        }
        if (!committed.isObject() || !generated.isObject()) {
            drift.add(location);
            return;
        }
        for (String name : union(committed, generated)) {
            String child = location + "/" + name;
            if (!committed.has(name)) {
                drift.add(child + " (only in the generated spec)");
            } else if (!generated.has(name)) {
                drift.add(child + " (only in the committed snapshot)");
            } else {
                collectDrift(child, committed.get(name), generated.get(name), drift);
            }
        }
    }

    private static Set<String> union(JsonNode first, JsonNode second) {
        Set<String> names = new TreeSet<>();
        first.fieldNames().forEachRemaining(names::add);
        second.fieldNames().forEachRemaining(names::add);
        return names;
    }

    private static List<String> publishedPaths() {
        JsonNode paths = read(GENERATED).get("paths");
        assertThat(paths).as("the generated spec declares paths").isNotNull();

        List<String> published = new ArrayList<>();
        paths.fieldNames().forEachRemaining(published::add);
        return published;
    }

    /// The spec minus `servers`, which the build environment decides — the HTTP port, and whether the management
    /// interface contributed entries — rather than the contract. `openapi-typescript` reads `paths` and `components`
    /// only, so comparing `servers` would gain nothing and turn a port override into a red build.
    private static JsonNode contractOf(Path spec) {
        ObjectNode contract = (ObjectNode) read(spec);
        contract.remove("servers");
        return contract;
    }

    private static JsonNode read(Path spec) {
        try {
            return MAPPER.readTree(Files.readString(spec));
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read the OpenAPI spec at " + spec.toAbsolutePath(), e);
        }
    }
}
