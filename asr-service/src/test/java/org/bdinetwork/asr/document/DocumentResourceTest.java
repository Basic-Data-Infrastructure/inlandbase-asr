package org.bdinetwork.asr.document;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.config.Roles;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;

@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class DocumentResourceTest {

    private static final String DOCUMENTS_PATH = "/v1/documents";
    private static final String TC_PATH = "/v1/terms-and-conditions";
    private static final String NOSNIFF = "nosniff";

    @Inject
    DocumentService documents;

    @Test
    @TestSecurity(user = "applicant", roles = Roles.REQUESTOR)
    void download_asRequestor_publicTc_returns200_ok() {
        // 1. Get current T&C to find its document ID
        var currentTc = given().when().get(TC_PATH + "/current").then().statusCode(200).extract()
                .as(org.bdinetwork.asr.governance.dto.TermsAndConditionsResp.class);

        var docId = currentTc.documentId();

        // 2. Download the document
        given().when().get(DOCUMENTS_PATH + "/" + docId).then().statusCode(200).contentType("application/pdf");
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void download_asAdmin_returns200_ok() {
        var currentTc = given().when().get(TC_PATH + "/current").then().statusCode(200).extract()
                .as(org.bdinetwork.asr.governance.dto.TermsAndConditionsResp.class);

        given().when().get(DOCUMENTS_PATH + "/" + currentTc.documentId()).then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "stranger", roles = "other")
    void download_asStranger_returns403_forbidden() {
        given().when().get(DOCUMENTS_PATH + "/" + UUID.randomUUID()).then().statusCode(403);
    }

    /// A hostile stored name still downloads inline, under one RFC 6266 header built from the stored name, with the
    /// sniffing guard on the download response.
    @Test
    @TestSecurity(user = "applicant", roles = Roles.REQUESTOR)
    void download_hostileStoredName_staysInlineWithAnEncodedDispositionAndNosniff() {
        var hostile = "rapport \"Q1\"\\; überprüfung\r\nX-Injected: yes.pdf";
        var stored = documents.store(new CallerContext(UUID.randomUUID(), Set.of()),
                new NewDocument(DocumentTypes.TERMS_AND_CONDITIONS, "application/pdf", hostile, null),
                new ByteArrayInputStream("%PDF-1.7 hostile".getBytes(StandardCharsets.UTF_8)));

        var response = given().when().get(DOCUMENTS_PATH + "/" + stored.id()).then().statusCode(200)
                .header("X-Content-Type-Options", equalTo(NOSNIFF)).extract();

        assertThat(response.header("Content-Disposition")).isEqualTo(
                "inline; filename=\"rapport _Q1___ _berpr_fungX-Injected: yes.pdf\"; "
                        + "filename*=UTF-8''rapport%20%22Q1%22%5C%3B%20%C3%BCberpr%C3%BCfungX-Injected%3A%20yes.pdf");
        assertThat(response.header("X-Injected")).isNull();
    }

    /// The sniffing guard is a response header on every asr-service response, not just downloads.
    @Test
    @TestSecurity(user = "applicant", roles = Roles.REQUESTOR)
    void jsonResponse_carriesNosniff() {
        given().when().get(TC_PATH + "/current").then().statusCode(200).header("X-Content-Type-Options",
                equalTo(NOSNIFF));
    }

    @Test
    @TestSecurity(user = "stranger", roles = "other")
    void errorResponse_carriesNosniff() {
        given().when().get(DOCUMENTS_PATH + "/" + UUID.randomUUID()).then().statusCode(403)
                .header("X-Content-Type-Options", equalTo(NOSNIFF));
    }

    @Test
    void unauthenticatedResponse_carriesNosniff() {
        given().when().get(DOCUMENTS_PATH + "/" + UUID.randomUUID()).then().statusCode(401)
                .header("X-Content-Type-Options", equalTo(NOSNIFF));
    }
}
