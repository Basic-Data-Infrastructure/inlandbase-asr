package org.bdinetwork.asr.governance.rest;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.UUID;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.governance.TermsAndConditionsService;
import org.bdinetwork.asr.governance.dto.TermsAndConditionsResp;
import org.bdinetwork.asr.onboarding.DevSeedFixture;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasItems;
import static org.hamcrest.Matchers.is;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import io.restassured.RestAssured;
import io.restassured.config.EncoderConfig;
import io.restassured.http.ContentType;

@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class TermsAndConditionsResourceTest {

    private static final String PATH = "/v1/terms-and-conditions";
    private static final String ADMIN_UUID = "2d3e4f50-6172-4c8d-8e9f-1a2b3c4d5e6f";

    @Inject
    TermsAndConditionsService service;

    @Inject
    Instance<EntityManager> entityManager;

    @SuppressWarnings("NullAway.Init") // JUnit injects @TempDir before each test
    @TempDir
    File tempDir;

    @AfterEach
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void restoreDevSeed() {
        // Restore dev seed current versions for standard locales, since this test flips the "current" singleton.
        given().when().post(PATH + "/" + DevSeedFixture.SEED_TC_V2_EN_ID + "/current").then();
        given().when().post(PATH + "/" + DevSeedFixture.SEED_TC_V2_NL_ID + "/current").then();
        given().when().post(PATH + "/" + DevSeedFixture.SEED_TC_V2_DE_ID + "/current").then();
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void list_asAdmin_returns200_ok() {
        // Asserts only presence of the seeded versions. "current" is a global singleton that any other test may flip
        // (see setCurrent_switchesActiveVersion), so this test must not assume which version is current.
        given().when().get(PATH).then().statusCode(200).body("version", hasItems("1.0.0", "2.0.0"));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_asAdmin_returns200_ok() throws IOException {
        var pdf = new File(tempDir, "test.pdf");
        Files.write(pdf.toPath(), "%PDF-1.5 test content".getBytes());

        var resp = given().multiPart("version", "3.0.0-create-test")
                .multiPart("file", "test.pdf", Files.readAllBytes(pdf.toPath()), "application/pdf").when().post(PATH)
                .then().statusCode(200).extract().as(TermsAndConditionsResp.class);

        assertThat(resp.version()).isEqualTo("3.0.0-create-test");
        assertThat(resp.isCurrent()).isFalse();
        assertThat(resp.fileName()).isEqualTo("test.pdf");

        var tc = findById(resp.id());
        assertThat(tc.version()).isEqualTo("3.0.0-create-test");
        assertThat(tc.id()).isNotNull();
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_declaredMimeTypeNotPdf_returns415_unsupportedMediaType() {
        var countBefore = service.findAll().size();

        given().multiPart("version", "reject-mime-1").multiPart("locale", "test-en")
                .multiPart("file", "test.txt", "not a pdf".getBytes(), "text/plain").when().post(PATH).then()
                .statusCode(415);

        assertThat(service.findAll().size()).isEqualTo(countBefore);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_pdfFileNameButDeclaredTextPlain_returns415_unsupportedMediaType() {
        var countBefore = service.findAll().size();

        given().multiPart("version", "reject-mime-2").multiPart("locale", "test-en")
                .multiPart("file", "test.pdf", "%PDF-1.5 test content".getBytes(), "text/plain").when().post(PATH)
                .then().statusCode(415);

        assertThat(service.findAll().size()).isEqualTo(countBefore);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_declaredPdfButContentNotPdf_returns415_unsupportedMediaType() {
        var countBefore = service.findAll().size();

        given().multiPart("version", "reject-sniff-1").multiPart("locale", "test-en")
                .multiPart("file", "test.pdf", "not actually a pdf".getBytes(), "application/pdf").when().post(PATH)
                .then().statusCode(415);

        assertThat(service.findAll().size()).isEqualTo(countBefore);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_missingFilePart_returns400_badRequest() {
        var countBefore = service.findAll().size();

        given().multiPart("version", "reject-missing-file").multiPart("locale", "test-en").when().post(PATH).then()
                .statusCode(400);

        assertThat(service.findAll().size()).isEqualTo(countBefore);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_malformedMultipartBoundary_returns400_badRequest() {
        var countBefore = service.findAll().size();

        given().config(RestAssured.config().encoderConfig(
                EncoderConfig.encoderConfig().encodeContentTypeAs("multipart/form-data", ContentType.TEXT)))
                .header("Content-Type", "multipart/form-data; boundary=this-boundary-does-not-match-the-body")
                .body("--actual-boundary\r\nContent-Disposition: form-data; name=\"version\"\r\n\r\nbroken\r\n"
                        + "--actual-boundary--\r\n")
                .when().post(PATH).then().statusCode(400);

        assertThat(service.findAll().size()).isEqualTo(countBefore);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_duplicateVersionAndLocale_returns409_conflict() {
        var version = "reject-duplicate-1";
        createVersion(version, "test-dup");
        var countBefore = service.findAll().size();

        given().multiPart("version", version).multiPart("locale", "test-dup")
                .multiPart("file", version + "-again.pdf", "%PDF-1.5 test content".getBytes(), "application/pdf")
                .when().post(PATH).then().statusCode(409);

        assertThat(service.findAll().size()).isEqualTo(countBefore);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_sameVersionDifferentLocale_returns200_ok() {
        var version = "reuse-version-diff-locale";
        createVersion(version, "test-locale-a");

        given().multiPart("version", version).multiPart("locale", "test-locale-b")
                .multiPart("file", version + ".pdf", "%PDF-1.5 test content".getBytes(), "application/pdf").when()
                .post(PATH).then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void update_asAdmin_returns200_ok() {
        var id = createVersion("update-src");

        given().multiPart("version", "update-dst").when().put(PATH + "/" + id).then().statusCode(200).body("version",
                is("update-dst"));

        assertThat(findById(id).version()).isEqualTo("update-dst");
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void update_renameOntoAnotherVersionsLocalePair_returns409_conflict() {
        var source = createVersion("rename-src-1", "test-rename");
        var existingVersion = "rename-dst-1";
        createVersion(existingVersion, "test-rename");

        given().multiPart("version", existingVersion).when().put(PATH + "/" + source).then().statusCode(409);

        assertThat(findById(source).version()).isEqualTo("rename-src-1");
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void setCurrent_asAdmin_returns204_ok() {
        // Operate on this test's own versions so the assertions never depend on the seed's current version, which is a
        // global singleton other tests mutate. Use a separate locale to avoid affecting standard dev seed locales.
        var a = createVersion("pollution-a", "test-switch");
        var b = createVersion("pollution-b", "test-switch");

        given().when().post(PATH + "/" + a + "/current").then().statusCode(204);
        assertThat(findById(a).isCurrent()).isTrue();

        // Switching to b must demote a: at most one version is current (partial unique index).
        given().when().post(PATH + "/" + b + "/current").then().statusCode(204);
        assertThat(findById(a).isCurrent()).isFalse();
        assertThat(findById(b).isCurrent()).isTrue();
    }

    @Test
    @TestSecurity(user = "bob", roles = Roles.REQUESTOR)
    void getCurrent_withLocale_returnsCorrectVersion() {
        // NL version
        given().queryParam("lang", "nl").when().get(PATH + "/current").then().statusCode(200).body("locale", is("nl"));

        // DE version
        given().queryParam("lang", "de").when().get(PATH + "/current").then().statusCode(200).body("locale", is("de"));
    }

    @Test
    @TestSecurity(user = "bob", roles = Roles.REQUESTOR)
    void getCurrent_withMissingLocale_fallsBackToEnglish() {
        // FR is missing, should fall back to EN
        given().queryParam("lang", "fr").when().get(PATH + "/current").then().statusCode(200).body("locale", is("en"));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void setCurrent_asAdmin_perLocale_returns204_ok() {
        var en = createVersion("switch-en", "test-en");
        var nl = createVersion("switch-nl", "test-nl");

        given().when().post(PATH + "/" + en + "/current").then().statusCode(204);
        given().when().post(PATH + "/" + nl + "/current").then().statusCode(204);

        assertThat(findById(en).isCurrent()).isTrue();
        assertThat(findById(nl).isCurrent()).isTrue();

        // Demote EN version
        var en2 = createVersion("switch-en-2", "test-en");
        given().when().post(PATH + "/" + en2 + "/current").then().statusCode(204);

        assertThat(findById(en).isCurrent()).isFalse();
        assertThat(findById(en2).isCurrent()).isTrue();
        assertThat(findById(nl).isCurrent()).isTrue(); // NL remains unaffected
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void list_asRegularUser_returns403_forbidden() {
        given().when().get(PATH).then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void getCurrent_asAdmin_returns200_ok() {
        given().when().get(PATH + "/current").then().statusCode(200);
    }

    @Test
    void getCurrent_withoutToken_returns401_unauthorized() {
        given().when().get(PATH + "/current").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void create_asRegularUser_returns403_forbidden() {
        given().multiPart("version", "3.0.0").when().post(PATH).then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void update_asRegularUser_returns403_forbidden() {
        given().multiPart("version", "3.0.0").when().put(PATH + "/" + UUID.randomUUID()).then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void setCurrent_asRegularUser_returns403_forbidden() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/current").then().statusCode(403);
    }

    /// Creates a fresh, non-current T&C version via the API and returns its id.
    private UUID createVersion(String version) {
        return createVersion(version, "test-en");
    }

    private UUID createVersion(String version, String locale) {
        return given().multiPart("version", version).multiPart("locale", locale)
                .multiPart("file", version + ".pdf", "%PDF-1.5 test content".getBytes(), "application/pdf").when()
                .post(PATH).then().statusCode(200).extract().as(TermsAndConditionsResp.class).id();
    }

    /// Reads a version back through the [TermsAndConditionsService] seam rather than the repository, since this test
    /// lives outside the governance module's internal zone.
    private TermsAndConditionsResp findById(UUID id) {
        return service.findAll().stream().filter(tc -> tc.id().equals(id)).findFirst()
                .orElseThrow(() -> new AssertionError("No Terms and Conditions version found with id " + id));
    }

    /// The uploading admin is derived through `RequestorActor`: a UUID principal is that UUID, recorded as `createdBy`.
    @Test
    @TestSecurity(user = ADMIN_UUID, roles = Roles.ASSOCIATION_ADMIN)
    void create_uuidPrincipal_stampsThatUuidAsCreatedBy() {
        var id = createVersion("actor-uuid-1.0.0");

        assertThat(createdByOf(id)).isEqualTo(UUID.fromString(ADMIN_UUID));
    }

    /// A principal that is not a UUID (a test identity) is recorded as the UUID hashed from its name.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_nonUuidPrincipal_stampsNameBasedUuidAsCreatedBy() {
        var id = createVersion("actor-name-1.0.0");

        assertThat(createdByOf(id)).isEqualTo(UUID.nameUUIDFromBytes("anneke".getBytes(StandardCharsets.UTF_8)));
    }

    private UUID createdByOf(UUID id) {
        return QuarkusTransaction.requiringNew().call(() -> (UUID) entityManager.get()
                .createNativeQuery("select created_by from terms_and_conditions where terms_and_conditions_id = ?1")
                .setParameter(1, id).getSingleResult());
    }
}
