package org.bdinetwork.asr.build;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// A test that `bdi-core/` and `bdi-marketplace/` each build as the root of their own repository: what their poms read
/// lies inside them, each carries its own formatter and Maven wrapper, and Marketplace names the Core version it builds
/// against apart from its own.
///
/// The copies of the formatter and the wrapper match their monorepo originals byte for byte while all live here, so
/// formatting and the Maven version cannot drift before the split (TDR-INLANDBASE-0100, repository extraction).
///
/// @implNote A plain surefire test in `asr-service`, the module that already reads repository-root files.
class LibraryBuildRootsTest {

    private static final Pattern BASEDIR_PATH = Pattern.compile("\\$\\{project\\.basedir}/([^<\"\\s]+)");

    private static final Pattern MODULE = Pattern.compile("<module>([^<]+)</module>");

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "bdi-core", "bdi-marketplace" })
    @DisplayName("library poms read only files inside their own tree")
    void libraryPoms_readOnlyFilesInsideTheirOwnTree(String library) throws IOException {
        Path root = libraryRoot(library);
        List<String> escapes = new ArrayList<>();
        for (Path pom : poms(root)) {
            String text = Files.readString(pom);
            if (text.contains("asr-service/") || text.contains("maven.multiModuleProjectDirectory")) {
                escapes.add(root.relativize(pom) + " reads from asr-service or the multi-module root");
            }
            Matcher path = BASEDIR_PATH.matcher(text);
            while (path.find()) {
                for (Path basedir : basedirsOf(pom, text)) {
                    Path target = basedir.resolve(path.group(1)).normalize();
                    if (!target.startsWith(root) || !Files.exists(target)) {
                        escapes.add(root.relativize(pom) + " reads " + path.group(0) + " from "
                                + root.relativize(basedir) + ", which is not a file inside " + library);
                    }
                }
            }
        }
        assertThat(escapes).isEmpty();
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "bdi-core", "bdi-marketplace" })
    @DisplayName("library formatter is the application's, byte for byte, until the split")
    void libraryFormatter_matchesTheApplicationsFormatter(String library) {
        assertThat(libraryRoot(library).resolve("config/eclipse-formatter.xml"))
                .hasSameBinaryContentAs(ModuleFiles.at("config/eclipse-formatter.xml"));
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "bdi-core", "bdi-marketplace" })
    @DisplayName("library maven wrapper is the repository root's, byte for byte, until the split")
    void libraryWrapper_matchesTheRootWrapper(String library) {
        Path root = libraryRoot(library);
        assertThat(root.resolve("mvnw")).hasSameBinaryContentAs(ModuleFiles.at("../mvnw"));
        assertThat(root.resolve("mvnw")).isExecutable();
        assertThat(root.resolve(".mvn/wrapper/maven-wrapper.properties"))
                .hasSameBinaryContentAs(ModuleFiles.at("../.mvn/wrapper/maven-wrapper.properties"));
    }

    @Test
    @DisplayName("core aggregator builds every core java library")
    void coreAggregator_buildsEveryCoreJavaLibrary() throws IOException {
        String aggregator = Files.readString(libraryRoot("bdi-core").resolve("pom.xml"));
        assertThat(MODULE.matcher(aggregator).results().map(module -> module.group(1)))
                .containsExactly("bdi-core-spi", "bdi-core-runtime", "bdi-portal-bff");
    }

    @Test
    @DisplayName("marketplace pins core through its own property, defaulting to the reactor version")
    void marketplace_pinsCoreThroughItsOwnProperty() throws IOException {
        String parent = Files.readString(libraryRoot("bdi-marketplace").resolve("pom.xml"));
        assertThat(parent)
                .contains("<bdi-core.version>${revision}</bdi-core.version>")
                .containsPattern(
                        "<artifactId>bdi-core-runtime</artifactId>\\s*<version>\\$\\{bdi-core\\.version}</version>");
    }

    private static Path libraryRoot(String library) {
        return ModuleFiles.at("../" + library);
    }

    /// The directories `${project.basedir}` stands for in a pom: an aggregator's settings are inherited by its modules,
    /// so there it is each module's directory; elsewhere it is the pom's own.
    private static List<Path> basedirsOf(Path pom, String text) {
        List<Path> modules = MODULE.matcher(text).results()
                .map(module -> pom.getParent().resolve(module.group(1)).normalize())
                .toList();
        return modules.isEmpty() ? List.of(pom.getParent()) : modules;
    }

    private static List<Path> poms(Path root) throws IOException {
        try (Stream<Path> files = Files.walk(root)) {
            return files.filter(file -> file.getFileName().toString().equals("pom.xml"))
                    .filter(file -> !root.relativize(file).toString().contains("node_modules"))
                    .filter(file -> !root.relativize(file).toString().contains("target"))
                    .sorted()
                    .toList();
        }
    }
}
