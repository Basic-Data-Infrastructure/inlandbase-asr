package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditFixtures;
import org.bdinetwork.asr.config.Roles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// The request's activity feed groups document reads per reader, document and Europe/Amsterdam calendar day, and only
/// an admin may see them.
@QuarkusTest
@Tag("requires-database")
class DocumentViewedActivityIT {

    private static final String ADMIN = "document-viewed-feed-admin";
    private static final UUID APPLICANT_SUB = UUID.nameUUIDFromBytes("document-viewed-feed-applicant".getBytes());
    private static final UUID READER_A = UUID.nameUUIDFromBytes("document-viewed-reader-a".getBytes());
    private static final UUID READER_B = UUID.nameUUIDFromBytes("document-viewed-reader-b".getBytes());

    // 2026-01-15 23:30 and 2026-01-16 00:30 in Amsterdam (UTC+1) are 22:30Z and 23:30Z: one UTC day, two local days.
    private static final Instant AMSTERDAM_LATE = Instant.parse("2026-01-15T22:30:00Z");
    private static final Instant AMSTERDAM_EARLY_NEXT_DAY = Instant.parse("2026-01-15T23:30:00Z");

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    FakeIdentityResolver identities;

    @Test
    @DisplayName("reads group per reader and day: three reads by one reader on one day make one entry with a count of 3")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void sameReaderSameDay_isOneEntryWithTheCount() {
        identities.set(READER_A, "Reader A");
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "mandate.pdf", "x");
        var day = Instant.parse("2026-02-10T09:00:00Z");
        view(seed.documentId(), READER_A, day, "mandate.pdf");
        view(seed.documentId(), READER_A, day.plusSeconds(600), "mandate.pdf");
        view(seed.documentId(), READER_A, day.plusSeconds(1200), "mandate.pdf");

        var views = viewedEntries(seed.requestId());

        assertThat(views).hasSize(1);
        var entry = views.getFirst();
        assertThat(entry).containsEntry("actorName", "Reader A").containsEntry("fileName", "mandate.pdf")
                .containsEntry("readCount", 3);
        assertThat(Instant.parse((String) entry.get("occurredAt"))).isEqualTo(day.plusSeconds(1200));
    }

    @Test
    @DisplayName("two readers of one document make two entries")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void twoReaders_makeTwoEntries() {
        identities.set(READER_A, "Reader A");
        identities.set(READER_B, "Reader B");
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "two-readers.pdf", "x");
        var day = Instant.parse("2026-02-10T09:00:00Z");
        view(seed.documentId(), READER_A, day, "two-readers.pdf");
        view(seed.documentId(), READER_B, day.plusSeconds(60), "two-readers.pdf");

        var views = viewedEntries(seed.requestId());

        assertThat(views).extracting(entry -> entry.get("actorName")).containsExactlyInAnyOrder("Reader A", "Reader B");
    }

    @Test
    @DisplayName("a read at 23:30 and one at 00:30 Amsterdam time fall on different days")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void readsAcrossAmsterdamMidnight_makeTwoEntries() {
        identities.set(READER_A, "Reader A");
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "midnight.pdf", "x");
        view(seed.documentId(), READER_A, AMSTERDAM_LATE, "midnight.pdf");
        view(seed.documentId(), READER_A, AMSTERDAM_EARLY_NEXT_DAY, "midnight.pdf");

        var views = viewedEntries(seed.requestId());

        assertThat(views).hasSize(2);
        assertThat(views).extracting(entry -> entry.get("readCount")).containsExactly(1, 1);
    }

    @Test
    @DisplayName("a read of a document not attached to the request's evidence is absent from its feed")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void readOfAnUnattachedDocument_isAbsent() {
        var mine = fixtures.aRequestWithDocument(APPLICANT_SUB, "mine.pdf", "x");
        var other = fixtures.aRequestWithDocument(UUID.randomUUID(), "other.pdf", "x");
        view(other.documentId(), READER_A, Instant.parse("2026-02-10T09:00:00Z"), "other.pdf");

        assertThat(viewedEntries(mine.requestId())).isEmpty();
    }

    @Test
    @DisplayName("shared document, read through another request's evidence: absent from mine, present in theirs")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void sharedDocumentReadThroughAnotherRequest_appearsOnlyInThatRequest() {
        identities.set(READER_A, "Reader A");
        var mine = fixtures.aRequestWithDocument(APPLICANT_SUB, "shared-terms.pdf", "x");
        var theirs = fixtures.aRequestLinkingDocument(UUID.randomUUID(), mine.documentId());
        viewThrough(theirs, READER_A, Instant.parse("2026-02-10T09:00:00Z"), "shared-terms.pdf");

        assertThat(viewedEntries(mine.requestId())).isEmpty();
        assertThat(viewedEntries(theirs.requestId())).extracting(entry -> entry.get("actorName"))
                .containsExactly("Reader A");
    }

    @Test
    @DisplayName("shared document, read with no evidence named: absent from every request sharing it")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void sharedDocumentReadWithoutEvidence_appearsInNoRequest() {
        var mine = fixtures.aRequestWithDocument(APPLICANT_SUB, "shared-direct.pdf", "x");
        var theirs = fixtures.aRequestLinkingDocument(UUID.randomUUID(), mine.documentId());
        view(mine.documentId(), READER_A, Instant.parse("2026-02-10T09:00:00Z"), "shared-direct.pdf");

        assertThat(viewedEntries(mine.requestId())).isEmpty();
        assertThat(viewedEntries(theirs.requestId())).isEmpty();
    }

    @Test
    @DisplayName("shared document, read through my own evidence: present in mine")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void sharedDocumentReadThroughMyEvidence_appearsInMine() {
        identities.set(READER_A, "Reader A");
        var mine = fixtures.aRequestWithDocument(APPLICANT_SUB, "shared-mine.pdf", "x");
        var theirs = fixtures.aRequestLinkingDocument(UUID.randomUUID(), mine.documentId());
        viewThrough(mine, READER_A, Instant.parse("2026-02-10T09:00:00Z"), "shared-mine.pdf");

        assertThat(viewedEntries(mine.requestId())).hasSize(1);
        assertThat(viewedEntries(theirs.requestId())).isEmpty();
    }

    @Test
    @DisplayName("a document correction on an attached document is not a read and does not appear")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void documentCorrection_isNotAView() {
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "corrected.pdf", "x");
        AuditFixtures.recordAt("Document", seed.documentId().toString(), Action.Modified, READER_A.toString(),
                Map.of("note", "correction"), Instant.parse("2026-02-10T09:00:00Z"));

        assertThat(viewedEntries(seed.requestId())).isEmpty();
    }

    @Test
    @DisplayName("an applicant gets 403 on the activity feed and on the audit trail")
    @TestSecurity(user = "document-viewed-feed-applicant", roles = Roles.REQUESTOR)
    void applicant_isForbidden() {
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "private.pdf", "x");

        given().when().get("/v1/onboarding-requests/{id}/activity", seed.requestId()).then().statusCode(403);
        given().when().get("/v1/audit-records").then().statusCode(403);
    }

    private List<Map<String, Object>> viewedEntries(UUID requestId) {
        return given().when().get("/v1/onboarding-requests/{id}/activity", requestId).then().statusCode(200).extract()
                .jsonPath().getList("findAll { it.kind == 'document-viewed' }");
    }

    private void viewThrough(OnboardingFixtures.DocumentSeed seed, UUID reader, Instant at, String fileName) {
        AuditFixtures.recordAt("Document", seed.documentId().toString(), Action.Viewed, reader.toString(),
                Map.of("fileName", fileName, "evidenceId", seed.evidenceId().toString()), at);
    }

    private void view(UUID documentId, UUID reader, Instant at, String fileName) {
        AuditFixtures.recordAt("Document", documentId.toString(), Action.Viewed, reader.toString(),
                Map.of("fileName", fileName), at);
    }
}
