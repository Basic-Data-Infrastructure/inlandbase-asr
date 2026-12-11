package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.EditOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.OnboardingActivityResp;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// An admin's identifier verify or reject writes a "LegalEntityIdentifier" audit record, and the request's Activity
/// feed shows it as `identifier-verified` / `identifier-rejected`, naming the admin and the identifier's scheme
/// and value.
@QuarkusTest
@Tag("requires-database")
class IdentifierVerdictActivityIT {

    private static final String ADMIN = "identifier-verdict-activity-admin";
    private static final UUID ADMIN_SUB = UUID.nameUUIDFromBytes(ADMIN.getBytes(StandardCharsets.UTF_8));
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final String REASON = "Checked by the admin";

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger(
            ThreadLocalRandom.current().nextInt(0, 900_000));

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingActivity activity;

    @Inject
    OnboardingEditor editor;

    @Inject
    FakeIdentityResolver identities;

    @Test
    @DisplayName("a verify and a reject appear in the feed, newest first, by the admin, labelled with scheme and value")
    @TestSecurity(user = ADMIN, roles = { Roles.ASSOCIATION_ADMIN })
    void verifyAndReject_appearInTheFeed() {
        identities.set(ADMIN_SUB, "Ada Admin");
        var first = uniqueKboNumber();
        var second = uniqueKboNumber();
        var request = fixtures.aRequest().legalName("Identifier Verdict Probe NV").country("BE")
                .identifier(KBO, first, AttributeWithEvidence.Status.Pending)
                .identifier(KBO, second, AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(OnboardingRequest.Status.NeedsReview);

        verdict(request, first, "verify");
        verdict(request, second, "reject");

        var feed = activity.listActivity(request.id).stream().filter(e -> e.kind().startsWith("identifier-"))
                .toList();
        assertThat(feed).extracting(OnboardingActivityResp::kind).containsExactly("identifier-rejected",
                "identifier-verified");
        assertThat(feed).extracting(OnboardingActivityResp::reason).containsExactly("KBO " + second, "KBO " + first);
        assertThat(feed).as("each verdict appears once").hasSize(2);
        assertThat(feed).allSatisfy(event -> {
            assertThat(event.actor()).isEqualTo(ADMIN_SUB);
            assertThat(event.actorName()).isEqualTo("Ada Admin");
            assertThat(event.occurredAt()).isNotNull();
        });
    }

    @Test
    @DisplayName("a verify stays in the feed, labelled with the old scheme and value, after the identifier is replaced")
    @TestSecurity(user = ADMIN, roles = { Roles.ASSOCIATION_ADMIN })
    void verify_survivesIdentifierReplacement() {
        assertVerdictSurvivesReplacement("verify", "identifier-verified");
    }

    @Test
    @DisplayName("a reject stays in the feed, labelled with the old scheme and value, after the identifier is replaced")
    @TestSecurity(user = ADMIN, roles = { Roles.ASSOCIATION_ADMIN })
    void reject_survivesIdentifierReplacement() {
        assertVerdictSurvivesReplacement("reject", "identifier-rejected");
    }

    private void assertVerdictSurvivesReplacement(String action, String expectedKind) {
        identities.set(ADMIN_SUB, "Ada Admin");
        var owner = new Actor(UUID.randomUUID());
        var oldNumber = uniqueKboNumber();
        var newNumber = uniqueKboNumber();
        var request = fixtures.aRequest().legalName("Identifier Verdict Replaced NV").country("BE")
                .ownedBy(owner.sub()).identifier(KBO, oldNumber, AttributeWithEvidence.Status.Pending)
                .withoutRegisterExtract().in(OnboardingRequest.Status.InProgress);

        verdict(request, oldNumber, action);
        editor.edit(request.id, owner, new EditOnboardingReq("Identifier Verdict Replaced NV", "Applicant", "Kade",
                "5", null, "1011AB", "Amsterdam", "BE", false, List.of(new IdentifierUri(KBO, newNumber)), null,
                null, null));

        var held = fixtures.reload(request.id).legalEntityIdentifiersViaJoin();
        assertThat(held).extracting(i -> i.identifierUri.value()).containsExactly(newNumber);
        var feed = activity.listActivity(request.id).stream().filter(e -> e.kind().startsWith("identifier-"))
                .toList();
        assertThat(feed).hasSize(1);
        assertThat(feed.get(0).kind()).isEqualTo(expectedKind);
        assertThat(feed.get(0).reason()).isEqualTo("KBO " + oldNumber);
        assertThat(feed.get(0).actor()).isEqualTo(ADMIN_SUB);
        assertThat(feed.get(0).actorName()).isEqualTo("Ada Admin");
    }

    @Test
    @DisplayName("the activity endpoint carries the identifier events with kind, actor, time and label")
    @TestSecurity(user = ADMIN, roles = { Roles.ASSOCIATION_ADMIN })
    void endpoint_carriesTheIdentifierEvents() {
        var number = uniqueKboNumber();
        var request = fixtures.aRequest().legalName("Identifier Verdict Wire NV").country("BE")
                .identifier(KBO, number, AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(OnboardingRequest.Status.NeedsReview);

        verdict(request, number, "verify");

        given().when().get("/v1/onboarding-requests/{id}/activity", request.id).then().statusCode(200)
                .body("find { it.kind == 'identifier-verified' }.reason", equalTo("KBO " + number))
                .body("find { it.kind == 'identifier-verified' }.actor", equalTo(ADMIN_SUB.toString()))
                .body("find { it.kind == 'identifier-verified' }.occurredAt", notNullValue());
    }

    /// Characterization of current behaviour, not a proof of the implementation: the cross-request feed never reads the
    /// identifier entity type, so this passes on the base too and only pins the decision that it stays that way.
    @Test
    @DisplayName("the dashboard's cross-request feed carries no identifier events, as it carries no evidence verdicts")
    @TestSecurity(user = ADMIN, roles = { Roles.ASSOCIATION_ADMIN })
    void recentActivity_omitsIdentifierEvents() {
        var number = uniqueKboNumber();
        var request = fixtures.aRequest().legalName("Identifier Verdict Recent NV").country("BE")
                .identifier(KBO, number, AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(OnboardingRequest.Status.NeedsReview);

        verdict(request, number, "verify");

        assertThat(activity.listRecentActivity(200)).extracting(r -> r.kind())
                .noneMatch(kind -> kind.startsWith("identifier-") || kind.startsWith("evidence-"));
    }

    private static void verdict(OnboardingRequest request, String number, String action) {
        var id = request.legalEntityIdentifiersViaJoin().stream().filter(i -> i.identifierUri.value().equals(number))
                .findFirst().orElseThrow().id;
        given().contentType(ContentType.JSON).body(Map.of("reason", REASON)).when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/" + action, request.id, id)
                .then().statusCode(204);
    }

    private static String uniqueKboNumber() {
        var body = String.format("06%06d", NUMBER_SEQUENCE.incrementAndGet() % 1_000_000);
        var checkDigits = 97 - (Integer.parseInt(body) % 97);
        return body + String.format("%02d", checkDigits);
    }
}
