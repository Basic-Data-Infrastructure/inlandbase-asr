package org.bdinetwork.asr.onboarding;

import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.config.Roles;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Tests the resource-layer coarse authorization of the admin lifecycle verb endpoints (prior art
/// [OnboardingRequestResourceTest] / HttpSecurityDefaultsTest): only the association-admin role may call them; a
/// requestor ('user') is 403, an unauthenticated caller is 401. The transition behaviour itself is covered at the bean
/// in [OnboardingTransitionsTest].
@QuarkusTest
class OnboardingTransitionsResourceTest {

    private static final String PATH = "/v1/onboarding-requests";

    /// COMP-410 retired the route outright — no resource answers it, for anyone, authenticated or not.
    @Test
    void startReview_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/start-review").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void startReview_removedRoute_returns404EvenForAnAuthenticatedCaller() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/start-review").then().statusCode(404);
    }

    /// Approve now consumes a JSON body (the reason + overrides, ADR-00024 COMP-176); a requestor is still refused at
    /// the resource with 403, exactly like the other admin verbs.
    @Test
    @TestSecurity(user = "anneke", roles = "user")
    void approve_asRequestor_returns403() {
        given().contentType(ContentType.JSON).body(Map.of("reason", "looks good")).when()
                .post(PATH + "/" + UUID.randomUUID() + "/approve").then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "anneke", roles = "user")
    void reject_asRequestor_returns403() {
        given().contentType(ContentType.JSON).body(Map.of("note", "needs work")).when()
                .post(PATH + "/" + UUID.randomUUID() + "/reject").then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "bob", roles = Roles.REQUESTOR)
    void sendBack_asRequestor_returns403() {
        given().contentType(ContentType.JSON).body(Map.of("note", "needs work")).when()
                .post(PATH + "/" + UUID.randomUUID() + "/send-back").then().statusCode(403);
    }

    @Test
    void submit_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/submit").then().statusCode(401);
    }

    /// Submit is the requestor's verb (COMP-252): an admin-only caller is refused at the resource, mirroring resubmit.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void submit_asAdminOnlyCaller_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/submit").then().statusCode(403);
    }

    @Test
    void resubmit_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/resubmit").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void resubmit_asAdminOnlyCaller_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/resubmit").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void startReview_removedRoute_returns404EvenForAnAdmin() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/start-review").then().statusCode(404);
    }

    @Test
    void cancel_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/cancel").then().statusCode(401);
    }

    /// Cancel is deliberately requestor-only (COMP-411): no admin route reaches Cancelled, mirroring submit/resubmit.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void cancel_asAdminOnlyCaller_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/cancel").then().statusCode(403);
    }

    /// COMP-412: archive and delete are admin-only, mirroring approve/reject/send-back — the applicant's own withdrawal
    /// verb is cancel (COMP-411), never these.
    @Test
    void archive_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/archive").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = "user")
    void archive_asRequestor_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/archive").then().statusCode(403);
    }

    /// COMP-572 removed the verb outright, so the path resolves to nothing at all. Asserted from an authenticated admin
    /// — the one caller a surviving endpoint would have served — so a 404 here means the route is gone rather than
    /// merely refused.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void unarchive_asAdmin_returns404BecauseTheVerbNoLongerExists() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/unarchive").then().statusCode(404);
    }

    /// COMP-413: flag and unflag are admin-only, mirroring archive.
    @Test
    void flag_withoutToken_returns401() {
        given().contentType(ContentType.JSON).body(Map.of("reason", "needs a second look")).when()
                .post(PATH + "/" + UUID.randomUUID() + "/flag").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = "user")
    void flag_asRequestor_returns403() {
        given().contentType(ContentType.JSON).body(Map.of("reason", "needs a second look")).when()
                .post(PATH + "/" + UUID.randomUUID() + "/flag").then().statusCode(403);
    }

    @Test
    void unflag_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/unflag").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = "user")
    void unflag_asRequestor_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/unflag").then().statusCode(403);
    }

    /// COMP-415: sendReminder is admin-only, mirroring flag/unflag.
    @Test
    void sendReminder_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/remind").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = "user")
    void sendReminder_asRequestor_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/remind").then().statusCode(403);
    }

    @Test
    void delete_withoutToken_returns401() {
        given().when().delete(PATH + "/" + UUID.randomUUID()).then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = "user")
    void delete_asRequestor_returns403() {
        given().when().delete(PATH + "/" + UUID.randomUUID()).then().statusCode(403);
    }
}
