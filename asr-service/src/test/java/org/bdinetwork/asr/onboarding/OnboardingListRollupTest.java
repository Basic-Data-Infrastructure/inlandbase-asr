package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// The admin onboarding list carries a server-derived four-value [org.bdinetwork.asr.common.Rollup] per row (ADR-00024,
/// COMP-173). Seeds representative requests spanning all four values against the **real** evaluator beans, then asserts
/// each row's rollup on `GET /v1/onboarding-requests` and that it is consistent with the same request's `/evaluation`
/// checklist:
/// - GREEN — NL, verified identifier, address present: nothing above ADVISORY is not-good;
/// - ATTENTION — ZZ (no evaluator of its own): the Default floor's `register.manual-judgement` is AWAITING_JUDGEMENT at
///   `acceptObs=BLOCKS`;
/// - WAITING — DE with a Rejected identifier: `identifier.euid.verified` is FAILED at `acceptObs=BLOCKS` (a decided
///   negative);
/// - RED — no identifier: `identifier.present` is MISSING at `submitObs=BLOCKS` (submit itself is blocked).
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingListRollupTest {

    private static final String PATH = "/v1/onboarding-requests";

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingFixtures fixtures;

    @Test
    void list_greenRow_nlVerifiedWithAddress() {
        var requestId = seed("76145678", "NL", "Kade 5", AttributeWithEvidence.Status.Verified);
        assertRowRollup(requestId, "GREEN");
    }

    @Test
    void list_attentionRow_countryWithoutOwnEvaluatorRegisterJudgementAwaited() {
        var requestId = seed("76245678", "ZZ", "Kade 5", AttributeWithEvidence.Status.Verified);
        assertRowRollup(requestId, "ATTENTION");
    }

    @Test
    void list_waitingRow_deRejectedIdentifier() {
        var requestId = seed(SCHEME_EUID, "DED2601V.HRB76345", "DE", "Kade 5", AttributeWithEvidence.Status.Rejected);
        assertRowRollup(requestId, "WAITING");
    }

    /// The COMP-173 gap this split closes: an in-flight (`Pending`) identifier verification is a machine's to resolve,
    /// so the row reads WAITING — not ATTENTION as the pre-split `PENDING` mapping had it.
    @Test
    void list_waitingRow_deIdentifierVerificationInFlight() {
        var requestId = seed(SCHEME_EUID, "DED2601V.HRB76445", "DE", "Kade 5", AttributeWithEvidence.Status.Pending);
        assertRowRollup(requestId, "WAITING");
    }

    @Test
    void list_redRow_noIdentifierBlocksSubmit() {
        var requestId = seedWithoutIdentifier("NL", "Kade 5");
        assertRowRollup(requestId, "RED");
    }

    /// A rollup answers "who acts next / can I pick this up now" — meaningless once the request is terminal (COMP-182).
    /// An Approved NL request whose data would otherwise render a stoplight carries no rollup in the admin list; the
    /// demo FE renders the absent value as an em dash.
    @Test
    void list_terminalApprovedRow_rollupOmitted() {
        var requestId = seedAt("76545678", "NL", "Kade 5", AttributeWithEvidence.Status.Verified, Status.Approved);
        assertRowRollupOmitted(requestId);
    }

    @Test
    void list_terminalRejectedRow_rollupOmitted() {
        var requestId = seedAt("76645678", "NL", "Kade 5", AttributeWithEvidence.Status.Verified, Status.Declined);
        assertRowRollupOmitted(requestId);
    }

    private static final String MINE_PATH = PATH + "/mine";

    /// The requestor's own sub, derived exactly as
    /// [org.bdinetwork.asr.onboarding.rest.OnboardingRequestResource#actor] synthesises it from the non-UUID
    /// `@TestSecurity` principal name, so a seeded row with this `applicantUserId` is owned by the calling requestor.
    private static final UUID ROB_SUB = UUID.nameUUIDFromBytes("rob".getBytes(StandardCharsets.UTF_8));

    /// COMP-182 for the requestor "my requests" list: an **open** owned row must now carry a rollup, exactly as the
    /// admin list does — the requestor's stoplight tells them who acts next. Before the fix `#mine` mapped every row
    /// with a hardcoded rollup-null factory, so this asserted GREEN would read null.
    @Test
    @TestSecurity(user = "rob", roles = Roles.REQUESTOR)
    void mine_openOwnedRow_carriesRollup() {
        var requestId = seedOwned("77145678", AttributeWithEvidence.Status.Verified, Status.NeedsReview, ROB_SUB);
        given().when().get(MINE_PATH).then().statusCode(200).body("find { it.id == '" + requestId + "' }.rollup",
                is("GREEN"));
    }

    /// The terminal-gate half of the same fix: an Approved owned row omits the rollup (null), matching `#list`, because
    /// a stoplight is meaningless once the request is terminal (COMP-182).
    @Test
    @TestSecurity(user = "rob", roles = Roles.REQUESTOR)
    void mine_terminalOwnedRow_rollupOmitted() {
        var requestId = seedOwned("77245678", AttributeWithEvidence.Status.Verified, Status.Approved, ROB_SUB);
        given().when().get(MINE_PATH).then().statusCode(200).body("find { it.id == '" + requestId + "' }.rollup",
                nullValue());
    }

    /// Seeds an NL request owned by `owner` (its `applicantUserId`) at `status`, with one identifier at the given
    /// validation status. Owner-scoped so it surfaces on that requestor's `/mine` list.
    private UUID seedOwned(String kvkNumber, AttributeWithEvidence.Status validationStatus, Status status, UUID owner) {
        return fixtures.aRequest().ownedBy(owner).identifier(SCHEME_0106, kvkNumber, validationStatus).in(status).id;
    }

    /// Asserts the request's row in the admin list carries the expected rollup, and that the standalone `/evaluation`
    /// endpoint derives the same value for the same request (one judgement, two projections).
    private void assertRowRollup(UUID requestId, String expected) {
        given().when().get(PATH).then().statusCode(200).body("find { it.id == '" + requestId + "' }.rollup",
                is(expected));

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).body("rollup", is(expected));
    }

    /// Asserts the terminal request's admin-list row omits the rollup (null), while `/evaluation` is unaffected and
    /// still computes one — reading the full checklist for a terminal request stays legitimate (COMP-182).
    private void assertRowRollupOmitted(UUID requestId) {
        given().when().get(PATH).then().statusCode(200).body("find { it.id == '" + requestId + "' }.rollup",
                nullValue());

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).body("rollup",
                notNullValue());
    }

    private UUID seed(
            SchemeUri scheme,
            String identifierValue,
            String intakeCountry,
            String addressLine1,
            AttributeWithEvidence.Status validationStatus) {
        return seedAt(scheme, identifierValue, intakeCountry, addressLine1, validationStatus, Status.NeedsReview);
    }

    private UUID seed(
            String kvkNumber,
            String intakeCountry,
            String addressLine1,
            AttributeWithEvidence.Status validationStatus) {
        return seed(SCHEME_0106, kvkNumber, intakeCountry, addressLine1, validationStatus);
    }

    private UUID seedAt(
            SchemeUri scheme,
            String identifierValue,
            String intakeCountry,
            String addressLine1,
            AttributeWithEvidence.Status validationStatus,
            Status status) {
        return fixtures.aRequest().country(intakeCountry).address(addressLine1)
                .identifier(scheme, identifierValue, validationStatus).in(status).id;
    }

    private UUID seedAt(
            String kvkNumber,
            String intakeCountry,
            String addressLine1,
            AttributeWithEvidence.Status validationStatus,
            Status status) {
        return seedAt(SCHEME_0106, kvkNumber, intakeCountry, addressLine1, validationStatus, status);
    }

    private UUID seedWithoutIdentifier(String intakeCountry, String addressLine1) {
        return fixtures.aRequest().country(intakeCountry).address(addressLine1).withoutIdentifier()
                .in(Status.NeedsReview).id;
    }
}
