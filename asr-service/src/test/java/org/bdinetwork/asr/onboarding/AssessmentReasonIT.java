package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Stream;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.equalTo;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;

/// Every admin assessment names its reason: a call without a body, without a `reason` or with a blank one is refused
/// with `400` and the problem type `urn:asr:problem:reason-required`, and changes neither the assessed row nor the audit
/// trail; a call with a reason is accepted, and the reason comes back on that assessment's Activity event.
///
/// The eight assessments are an identifier verify and reject, an evidence approve, reject and expire, a judgement
/// expire, and a decision verify and reject.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "8f1a0b2c-3d4e-5f60-8712-93a4b5c6d7e8", roles = Roles.ASSOCIATION_ADMIN)
class AssessmentReasonIT {

    private static final String PATH = "/v1/onboarding-requests";
    private static final String REASON = "Checked against the extract";
    private static final String JUDGEMENT_CHECK = "register.manual-judgement";
    private static final String DECISION = "terms-and-conditions-accepted";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingActivity activity;

    @Inject
    AttributeTransitions attributes;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    /// One assessment: the endpoint it is posted to, the feed kind it leaves, and the state and audit trail it moves.
    private record Target(
            UUID requestId,
            String path,
            String kind,
            String auditEntityType,
            String auditEntityKey,
            Supplier<String> state) {

        int auditCount(OnboardingFixtures fixtures) {
            return fixtures.auditRecordsFor(auditEntityType, auditEntityKey).size();
        }
    }

    private enum Verb {
        IDENTIFIER_VERIFY, IDENTIFIER_REJECT, EVIDENCE_APPROVE, EVIDENCE_REJECT, EVIDENCE_EXPIRE, JUDGEMENT_EXPIRE,
        DECISION_VERIFY, DECISION_REJECT
    }

    static Stream<Arguments> refusedBodies() {
        var bodies = List.of("{}", "{\"reason\":\"   \"}", "{\"reason\":null}");
        return Stream.of(Verb.values()).flatMap(verb -> bodies.stream().map(body -> Arguments.of(verb, body)));
    }

    @ParameterizedTest(name = "{0} with body [{1}] is refused and changes nothing")
    @MethodSource("refusedBodies")
    void withoutAUsableReason_isRefused_andChangesNothing(Verb verb, String body) {
        var target = seed(verb);
        var stateBefore = target.state().get();
        var auditBefore = target.auditCount(fixtures);

        given().contentType(ContentType.JSON).body(body).when().post(target.path()).then().statusCode(400)
                .body("type", endsWith("reason-required"))
                .body("errors[0].field", equalTo("reason"));

        assertThat(target.state().get()).isEqualTo(stateBefore);
        assertThat(target.auditCount(fixtures)).isEqualTo(auditBefore);
    }

    @ParameterizedTest(name = "{0} with no body and no content type is refused and changes nothing")
    @EnumSource(Verb.class)
    void withNoBodyAtAll_isRefused_andChangesNothing(Verb verb) {
        var target = seed(verb);
        var stateBefore = target.state().get();
        var auditBefore = target.auditCount(fixtures);

        given().when().post(target.path()).then().statusCode(400).body("type", endsWith("reason-required"));

        assertThat(target.state().get()).isEqualTo(stateBefore);
        assertThat(target.auditCount(fixtures)).isEqualTo(auditBefore);
    }

    @ParameterizedTest(name = "{0} with a reason is accepted and shows the reason on its Activity event")
    @EnumSource(Verb.class)
    void withAReason_isAccepted_andTheReasonIsOnTheActivityEvent(Verb verb) {
        var target = seed(verb);

        post(target, REASON).statusCode(204);

        var event = activity.listActivity(target.requestId()).stream()
                .filter(candidate -> candidate.kind().equals(target.kind())).findFirst().orElseThrow();
        assertThat(event.verdictReason()).isEqualTo(REASON);
    }

    @Test
    void theReasonIsStoredTrimmed() {
        var target = seed(Verb.IDENTIFIER_REJECT);

        post(target, "  " + REASON + "  ").statusCode(204);

        assertThat(fixtures.auditRecordsFor(target.auditEntityType(), target.auditEntityKey())).singleElement()
                .satisfies(entry -> assertThat(Objects.requireNonNull(entry.payload()).get("reason").asText())
                        .isEqualTo(REASON));
    }

    private static ValidatableResponse post(Target target, String reason) {
        return given().contentType(ContentType.JSON).body(Map.of("reason", reason)).when()
                .post(target.path()).then();
    }

    private Target seed(Verb verb) {
        return switch (verb) {
        case IDENTIFIER_VERIFY -> identifier("verify", "identifier-verified");
        case IDENTIFIER_REJECT -> identifier("reject", "identifier-rejected");
        case EVIDENCE_APPROVE -> evidence("approve", Evidence.Status.Pending, "evidence-approved");
        case EVIDENCE_REJECT -> evidence("reject", Evidence.Status.Pending, "evidence-rejected");
        case EVIDENCE_EXPIRE -> evidence("expire", Evidence.Status.Approved, "evidence-expired");
        case JUDGEMENT_EXPIRE -> judgement();
        case DECISION_VERIFY -> decision("verify", "decision-verified");
        case DECISION_REJECT -> decision("reject", "decision-rejected");
        };
    }

    private OnboardingRequest nlRequest() {
        return fixtures.aRequest().withoutSigningAuthority().in(OnboardingRequest.Status.NeedsReview);
    }

    private Target identifier(String action, String kind) {
        var request = fixtures.aRequest().withoutSigningAuthority()
                .identifier(new SchemeUri("urn:iso6523:0106"), OnboardingFixtures.uniqueKvkNumber(),
                        AttributeWithEvidence.Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var identifierId = request.legalEntityIdentifiersViaJoin().stream()
                .filter(i -> i.validationStatus == AttributeWithEvidence.Status.Pending).findFirst().orElseThrow().id;
        return new Target(request.id, PATH + "/" + request.id + "/identifiers/" + identifierId + "/" + action, kind,
                "LegalEntityIdentifier", identifierId.toString(),
                () -> fixtures.reloadIdentifier(identifierId).validationStatus.name());
    }

    private Target evidence(String action, Evidence.Status from, String kind) {
        var request = fixtures.aRequest().withoutSigningAuthority()
                .withEvidence(EvidenceTypes.REGISTER_EXTRACT, Evidence.Source.Automatic, from)
                .in(OnboardingRequest.Status.NeedsReview);
        var evidenceId = fixtures.withRequest(request.id,
                r -> r.legalEntityIdentifiersViaJoin().iterator().next().getEvidences().stream()
                        .filter(e -> EvidenceTypes.REGISTER_EXTRACT.equals(e.type)).findFirst().orElseThrow().id);
        return new Target(request.id, PATH + "/" + request.id + "/evidence/" + evidenceId + "/" + action, kind,
                "Evidence", evidenceId.toString(), () -> fixtures.reloadEvidence(evidenceId).validationStatus.name());
    }

    private Target judgement() {
        var request = fixtures.aRequest().country("ZZ").in(OnboardingRequest.Status.NeedsReview);
        var evidenceId = given().contentType(ContentType.JSON)
                .body("{\"verdict\":\"Approved\",\"rationale\":\"Verified by phone.\"}").when()
                .post(PATH + "/" + request.id + "/checks/" + JUDGEMENT_CHECK + "/judgement").then().statusCode(200)
                .extract().body().jsonPath().getUUID("evidenceId");
        return new Target(request.id, PATH + "/" + request.id + "/checks/" + JUDGEMENT_CHECK + "/judgement/expire",
                "evidence-expired", "Evidence", evidenceId.toString(),
                () -> fixtures.reloadEvidence(evidenceId).validationStatus.name());
    }

    private Target decision(String action, String kind) {
        var request = nlRequest();
        return new Target(request.id, PATH + "/" + request.id + "/decisions/" + DECISION + "/" + action, kind,
                AttributeTransitions.DECISION_AUDIT_ENTITY_TYPE, request.id.toString(),
                () -> answerOf(request.id));
    }

    private String answerOf(UUID requestId) {
        return String.valueOf(attributes.decisionAnswers(requestId).get(DECISION));
    }
}
