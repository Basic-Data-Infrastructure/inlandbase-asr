package org.bdinetwork.asr.participant.internal.keycloak;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.AccessDeniedException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Every committed copy of the `asr-participant` realm export defines its own `profile` client scope, and an explicit
/// scope in a realm import replaces Keycloak's built-in one. Without a `locale` mapper there, a user's stored locale
/// never becomes a claim, so the portal cannot open in the language the account carries.
///
/// The copies are found by walking the repository for `asr-participant-realm.json`, so a copy added later is held to the
/// same rule without anyone editing a list here.
///
/// @implNote The walk runs in `./mvnw -T 4 -Pimages package` beside the portal builds, which create and delete entries
///           under `.quinoa/`, webui `dist/` and the like while it runs. An entry that vanishes between being listed and
///           being visited is passed over, since there is nothing left to check; every other failure still fails
///           the test.
class ParticipantRealmLocaleMapperTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static final Path REPOSITORY_ROOT = ModuleFiles.at("..");

    private static final List<String> NOT_SOURCE_DIRECTORIES = List.of("target", "node_modules", ".git", ".claude");

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void theRepositoryHoldsMoreThanOneRealmCopy() {
        assertThat(realmCopies()).as("dev-services copy plus the infrastructure copies").hasSizeGreaterThan(1);
    }

    @Test
    void everyRealmCopy_mapsTheLocaleAttributeIntoAccessTokenIdTokenAndUserinfo() {
        for (var copy : realmCopies()) {
            var mapper = localeMapperOfProfileScope(copy);

            assertThat(mapper).as("the profile scope of %s carries a locale mapper", copy).isNotNull();
            var config = Objects.requireNonNull(mapper).path("config");
            assertThat(config.path("user.attribute").asText()).as("%s: source attribute", copy).isEqualTo("locale");
            assertThat(config.path("claim.name").asText()).as("%s: claim name", copy).isEqualTo("locale");
            assertThat(config.path("access.token.claim").asText()).as("%s: access token", copy).isEqualTo("true");
            assertThat(config.path("id.token.claim").asText()).as("%s: ID token", copy).isEqualTo("true");
            assertThat(config.path("userinfo.token.claim").asText()).as("%s: userinfo", copy).isEqualTo("true");
        }
    }

    @Test
    void anEntryThatVanishesMidWalk_isPassedOver() throws IOException {
        var collector = new RealmCopyCollector();

        assertThat(collector.visitFileFailed(Path.of("gone"), new NoSuchFileException("gone")))
                .isEqualTo(FileVisitResult.CONTINUE);
        assertThat(collector.postVisitDirectory(Path.of("gone"), new NoSuchFileException("gone")))
                .isEqualTo(FileVisitResult.CONTINUE);
    }

    @Test
    void anyOtherWalkFailure_failsTheWalk() {
        var collector = new RealmCopyCollector();
        var denied = new AccessDeniedException("locked");

        assertThatThrownBy(() -> collector.visitFileFailed(Path.of("locked"), denied)).isSameAs(denied);
        assertThatThrownBy(() -> collector.postVisitDirectory(Path.of("locked"), denied)).isSameAs(denied);
    }

    private static @Nullable JsonNode localeMapperOfProfileScope(Path realmCopy) {
        for (var scope : readJson(realmCopy).path("clientScopes")) {
            if ("profile".equals(scope.path("name").asText())) {
                for (var mapper : scope.path("protocolMappers")) {
                    if ("oidc-usermodel-attribute-mapper".equals(mapper.path("protocolMapper").asText())
                            && "locale".equals(mapper.path("config").path("user.attribute").asText())) {
                        return mapper;
                    }
                }
            }
        }
        return null;
    }

    private static List<Path> realmCopies() {
        var collector = new RealmCopyCollector();
        try {
            Files.walkFileTree(REPOSITORY_ROOT, collector);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot walk " + REPOSITORY_ROOT, e);
        }
        return collector.found;
    }

    /// Collects every `asr-participant-realm.json` outside the build-output and tooling directories.
    private static final class RealmCopyCollector extends SimpleFileVisitor<Path> {

        private final List<Path> found = new ArrayList<>();

        @Override
        public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) {
            return NOT_SOURCE_DIRECTORIES.contains(String.valueOf(dir.getFileName())) ? FileVisitResult.SKIP_SUBTREE
                    : FileVisitResult.CONTINUE;
        }

        @Override
        public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) {
            if (file.getFileName().toString().equals("asr-participant-realm.json")) {
                found.add(file);
            }
            return FileVisitResult.CONTINUE;
        }

        @Override
        public FileVisitResult visitFileFailed(Path file, IOException exc) throws IOException {
            return passOverVanished(exc);
        }

        @Override
        public FileVisitResult postVisitDirectory(Path dir, @Nullable IOException exc) throws IOException {
            return exc == null ? FileVisitResult.CONTINUE : passOverVanished(exc);
        }

        private static FileVisitResult passOverVanished(IOException exc) throws IOException {
            if (exc instanceof NoSuchFileException) {
                return FileVisitResult.CONTINUE;
            }
            throw exc;
        }
    }

    private static JsonNode readJson(Path path) {
        try {
            return MAPPER.readTree(Files.readString(path));
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read " + path, e);
        }
    }
}
