package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.OnboardingActivityResp;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// A completed eHerkenning step-up writes one Evidence/Added audit record in the evidence's own transaction, and the
/// request's Activity feed shows it as `eherkenning-verified` or `eherkenning-mismatch`, never as an evidence verdict.
@QuarkusTest
@Tag("requires-database")
class EHerkenningStepUpActivityIT {

    private static final String APPLICANT = "eherkenning-step-up-activity-applicant";
    private static final UUID APPLICANT_SUB = UUID.nameUUIDFromBytes(APPLICANT.getBytes(StandardCharsets.UTF_8));
    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final String KVK_NUMBER = "12345678";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingActivity activity;

    @Inject
    AuditRecords auditRecords;

    @Inject
    AuditRecorder auditRecorder;

    @Test
    @DisplayName("a matching step-up adds one eherkenning-verified entry by the applicant and no evidence verdict")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void match_addsOneVerifiedEntry() {
        var request = seed();

        complete(request, KVK_NUMBER);

        assertOneEntry(request, "eherkenning-verified", "verified");
    }

    @Test
    @DisplayName("a KvK mismatch adds one eherkenning-mismatch entry by the applicant and no evidence verdict")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void mismatch_addsOneMismatchEntry() {
        var request = seed();

        complete(request, "99999999");

        assertOneEntry(request, "eherkenning-mismatch", "mismatch");
    }

    @Test
    @DisplayName("an evidence Added record from another source, or with an unknown outcome, is no eHerkenning entry")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void foreignSourceOrUnknownOutcome_addsNoEHerkenningEntry() {
        var request = seed();
        complete(request, KVK_NUMBER);
        var evidenceKey = evidenceIdOf(request).toString();

        QuarkusTransaction.requiringNew().run(() -> {
            auditRecorder.record("Evidence", evidenceKey, Action.Added, APPLICANT_SUB.toString(), null,
                    new ForeignPayload("other-provider", "verified"));
            auditRecorder.record("Evidence", evidenceKey, Action.Added, APPLICANT_SUB.toString(), null,
                    new ForeignPayload("eherkenning", "pending"));
        });

        assertThat(activity.listActivity(request.id)).extracting(OnboardingActivityResp::kind)
                .filteredOn(kind -> kind.startsWith("eherkenning-"))
                .containsExactly("eherkenning-verified");
    }

    /// An audit payload shaped like the step-up's, written by something other than a completed step-up.
    private record ForeignPayload(String source, String outcome) {
    }

    private void assertOneEntry(OnboardingRequest request, String kind, String outcome) {
        List<OnboardingActivityResp> feed = activity.listActivity(request.id);

        assertThat(feed).filteredOn(e -> e.kind().startsWith("eherkenning-")).singleElement().satisfies(e -> {
            assertThat(e.kind()).isEqualTo(kind);
            assertThat(e.actor()).isEqualTo(APPLICANT_SUB);
        });
        assertThat(feed).extracting(OnboardingActivityResp::kind)
                .doesNotContain("evidence-approved", "evidence-rejected");

        var records = auditRecords.listForEntity("Evidence", evidenceIdOf(request).toString());
        assertThat(records).singleElement().satisfies(record -> {
            assertThat(record.action()).isEqualTo(Action.Added);
            assertThat(record.performedBy()).isEqualTo(APPLICANT_SUB.toString());
            var payload = Objects.requireNonNull(record.payload(), "audit record carries a payload");
            assertThat(payload.get("outcome").asText()).isEqualTo(outcome);
            assertThat(payload.get("source").asText()).isEqualTo("eherkenning");
        });
    }

    /// The step-up's own evidence, picked by type: an NL request also carries the Mandate evidence its fixture seeds.
    private UUID evidenceIdOf(OnboardingRequest request) {
        return fixtures.withRequest(request.id, managed -> managed.legalEntityIdentifiersViaJoin().iterator()
                .next().getEvidences().stream()
                .filter(evidence -> EHerkenningEvidenceTypes.EVIDENCE_TYPE.equals(evidence.type))
                .findFirst().orElseThrow().id);
    }

    private static void complete(OnboardingRequest request, String kvkNumber) {
        given().contentType("application/json")
                .body("{\"kvkNumber\":\"" + kvkNumber
                        + "\",\"loa\":\"loa3\",\"actingSubjectPseudonym\":\"ps\",\"represents\":true}")
                .when().post("/v1/onboarding-requests/{id}/eherkenning/complete", request.id).then().statusCode(200);
    }

    private OnboardingRequest seed() {
        return fixtures.aRequest().legalName("EHerkenning Activity Probe B.V.").country("NL").ownedBy(APPLICANT_SUB)
                .identifier(KVK, KVK_NUMBER, AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(OnboardingRequest.Status.Created);
    }
}
