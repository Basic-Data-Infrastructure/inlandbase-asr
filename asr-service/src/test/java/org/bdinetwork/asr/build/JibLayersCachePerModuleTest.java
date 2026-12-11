package org.bdinetwork.asr.build;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;

import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathExpressionException;
import javax.xml.xpath.XPathFactory;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.w3c.dom.Document;
import org.xml.sax.SAXException;

import static org.assertj.core.api.Assertions.assertThat;

/// A test that every module building a Jib image keeps its own Jib application-layers cache. Without the property, Jib
/// uses one cache directory shared by every module, and the laptop build (`./mvnw -T 4 -Pimages package`) builds those
/// modules at the same time.
///
/// @implNote The property cannot be inherited: asr-service and the portals declare no `<parent>`, so each module's
///           `images` profile sets it, and this class finds a module that forgets it. `${project.build.directory}`
///           resolves to the module's own `target/`, so a module that sets exactly [#EXPECTED_CACHE] has a cache no
///           other module shares. The rules are also exercised on inline poms, so each red is pinned by this class and
///           not only by the committed poms.
class JibLayersCachePerModuleTest {

    private static final Path REPOSITORY_ROOT = ModuleFiles.at("..");

    private static final String JIB_EXTENSION = "quarkus-container-image-jib";

    private static final String CACHE_PROPERTY = "quarkus.jib.application-layers-cache";

    private static final String EXPECTED_CACHE = "${project.build.directory}/jib-application-layers-cache";

    @Test
    @DisplayName("every committed module with the Jib extension has its own layers cache under its target/")
    void committedJibModules_eachHaveTheirOwnCache() throws Exception {
        List<Path> jibModules = jibModulePoms();

        assertThat(jibModules).as("the modules building a Jib image").extracting(pom -> pom.getParent().getFileName()
                .toString()).contains("asr-service", "asr-participant-portal", "asr-admin-portal");
        for (Path pom : jibModules) {
            assertThat(violation(Files.readString(pom))).as(pom.toString()).isEmpty();
        }
    }

    @Test
    @DisplayName("a Jib module whose images profile sets its own cache is valid")
    void ownCache_isValid() throws Exception {
        assertThat(violation(pom(true, EXPECTED_CACHE))).isEmpty();
    }

    @Test
    @DisplayName("a Jib module without the cache property is a violation")
    void missingCache_isRejected() throws Exception {
        assertThat(violation(pom(true, ""))).get().asString().contains(CACHE_PROPERTY);
    }

    @Test
    @DisplayName("a Jib module whose cache is outside its own target/ is a violation")
    void sharedCache_isRejected() throws Exception {
        assertThat(violation(pom(true, "/tmp/jib-cache"))).get().asString().contains("/tmp/jib-cache");
    }

    @Test
    @DisplayName("a module without the Jib extension needs no cache property")
    void nonJibModule_isValid() throws Exception {
        assertThat(violation(pom(false, ""))).isEmpty();
    }

    @Test
    @DisplayName("a module declaring the Jib extension in a profile without the cache property is a violation")
    void profileDeclaredJibWithoutCache_isRejected() throws Exception {
        var pom = """
                <project>
                  <profiles>
                    <profile>
                      <id>native</id>
                      <dependencies>
                        <dependency><groupId>io.quarkus</groupId><artifactId>%s</artifactId></dependency>
                      </dependencies>
                    </profile>
                  </profiles>
                </project>
                """.formatted(JIB_EXTENSION);

        assertThat(violation(pom)).get().asString().contains(CACHE_PROPERTY);
    }

    private static List<Path> jibModulePoms() throws IOException {
        try (Stream<Path> children = Files.list(REPOSITORY_ROOT)) {
            return children.map(directory -> directory.resolve("pom.xml")).filter(Files::isRegularFile)
                    .filter(pom -> readUnchecked(pom).contains(JIB_EXTENSION)).sorted().toList();
        }
    }

    private static String readUnchecked(Path file) {
        try {
            return Files.readString(file);
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read " + file, e);
        }
    }

    private static Optional<String> violation(String pomXml)
            throws ParserConfigurationException, SAXException, IOException, XPathExpressionException {
        Document pom = DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(new ByteArrayInputStream(pomXml.getBytes(StandardCharsets.UTF_8)));
        var xpath = XPathFactory.newInstance().newXPath();
        var jibDependency = "dependencies/dependency[artifactId='" + JIB_EXTENSION + "']";
        var usesJib = (Boolean) xpath.evaluate("boolean(/project/" + jibDependency + " | /project/profiles/profile/"
                + jibDependency + ")", pom, XPathConstants.BOOLEAN);
        if (!usesJib) {
            return Optional.empty();
        }
        var cache = xpath.evaluate("/project/profiles/profile[id='images']/properties/" + CACHE_PROPERTY, pom).strip();
        if (!EXPECTED_CACHE.equals(cache)) {
            return Optional.of("the images profile sets " + CACHE_PROPERTY + " to '" + cache + "', not '"
                    + EXPECTED_CACHE + "'; without its own cache a Jib module shares one with the others under -T");
        }
        return Optional.empty();
    }

    private static String pom(boolean usesJib, String cache) {
        var dependency = usesJib ? """
                <dependency><groupId>io.quarkus</groupId><artifactId>%s</artifactId></dependency>"""
                .formatted(JIB_EXTENSION) : "";
        var property = cache.isEmpty() ? "" : "<%1$s>%2$s</%1$s>".formatted(CACHE_PROPERTY, cache);
        return """
                <project>
                  <dependencies>%s</dependencies>
                  <profiles>
                    <profile>
                      <id>images</id>
                      <properties>
                        <quarkus.container-image.build>true</quarkus.container-image.build>%s
                      </properties>
                    </profile>
                  </profiles>
                </project>
                """.formatted(dependency, property);
    }
}
