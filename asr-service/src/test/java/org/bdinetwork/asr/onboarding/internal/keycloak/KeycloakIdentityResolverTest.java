package org.bdinetwork.asr.onboarding.internal.keycloak;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.ResolvedName;
import org.bdinetwork.asr.config.AdminRealmIssuerTestProfile;
import org.bdinetwork.asr.config.AdminRealmUsers;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.OAuth2Constants;
import org.keycloak.admin.client.CreatedResponseUtil;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.admin.client.KeycloakBuilder;
import org.keycloak.admin.client.resource.UsersResource;
import org.keycloak.representations.idm.UserRepresentation;

import com.sun.net.httpserver.HttpServer;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Proves [KeycloakIdentityResolver] against the dev-services Keycloak with both realms imported: an actor's name is
/// found whichever realm holds their account (ADR-00033), a removed account is told apart from a Keycloak that failed to
/// answer, and a cached name expires.
///
/// @implNote The resolver is built by hand because `FakeIdentityResolver` replaces it as the injected bean in every
///           `@QuarkusTest`. Each test creates its own account: the seeded users are shared with tests that rewrite
///           them, which can leave them without a name.
@QuarkusTest
@Tag("requires-database")
@TestProfile(AdminRealmIssuerTestProfile.class)
class KeycloakIdentityResolverTest {

    private static final Duration TTL = Duration.ofMinutes(10);
    private static final Duration NEGATIVE_TTL = Duration.ofSeconds(30);

    @Inject
    Keycloak keycloak;

    @Inject
    AdminRealmUsers adminRealm;

    @Inject
    OnboardingRequestRepository requests;

    private final MutableClock clock = new MutableClock(Instant.parse("2026-10-21T09:00:00Z"));

    @Test
    void resolve_ofAParticipantRealmActor_returnsTheirName() {
        var sub = createUser(keycloak.realm("asr-participant").users(), "Arda", "Yilmaz");

        assertThat(resolver().resolve(sub)).isEqualTo(ResolvedName.known("Arda Yilmaz"));
    }

    /// A participant account need not have a first name; the name is then the last name alone.
    @Test
    void resolve_ofAnActorWithoutAFirstName_returnsTheLastNameAlone() {
        var sub = createUser(keycloak.realm("asr-participant").users(), null, "Dam");

        assertThat(resolver().resolve(sub)).isEqualTo(ResolvedName.known("Dam"));
    }

    /// Administrators live in the Admin Realm (ADR-00033), so a resolver that looks only in the Participant Realm shows
    /// an administrator's decisions and notes under their raw id.
    @Test
    void resolve_ofAnAdminRealmActor_returnsTheirName() {
        var sub = createUser(adminRealm.users(), "Anneke", "Boekeloo-van der Smit");

        assertThat(resolver().resolve(sub)).isEqualTo(ResolvedName.known("Anneke Boekeloo-van der Smit"));
    }

    /// An applicant whose account neither realm holds still signed their request, so the evidence pop-up names them
    /// from that request rather than showing the raw id.
    @Test
    void resolve_ofAnApplicantNeitherRealmKnows_returnsTheirRequestsApplicantName() {
        var applicant = UUID.randomUUID();
        insertRequestOf(applicant, "Femke Storing");

        assertThat(resolver().resolve(applicant)).isEqualTo(ResolvedName.known("Femke Storing"));
    }

    @Test
    @DisplayName("unknown in both realms: former user")
    void resolve_ofAnIdNeitherRealmKnows_isAFormerUser() {
        var unknown = UUID.fromString("0f0f0f0f-0000-4000-8000-000000000002");

        assertThat(resolver().resolve(unknown)).isEqualTo(ResolvedName.formerUser());
    }

    /// A Keycloak that fails to answer says nothing about whether the user still exists, so the user must not be called
    /// a former user — and the failure is cached only for the short negative window, so the user is named again once
    /// Keycloak answers.
    @Test
    @DisplayName("Keycloak down: unavailable")
    void resolve_whileKeycloakFails_isUnavailable() {
        try (var unreachable = unreachableKeycloak()) {
            var resolver = new KeycloakIdentityResolver(unreachable, "asr-participant", adminRealm, requests, TTL,
                    NEGATIVE_TTL,
                    clock);

            assertThat(resolver.resolve(UUID.randomUUID())).isEqualTo(ResolvedName.unavailable());
        }
    }

    /// The onboarding request still names its applicant while Keycloak is down.
    @Test
    @DisplayName("Keycloak down: applicant name still known")
    void resolve_whileKeycloakFails_stillNamesTheApplicantOfARequest() {
        var applicant = UUID.randomUUID();
        insertRequestOf(applicant, "Femke Storing");
        try (var unreachable = unreachableKeycloak()) {
            var resolver = new KeycloakIdentityResolver(unreachable, "asr-participant", adminRealm, requests, TTL,
                    NEGATIVE_TTL,
                    clock);

            assertThat(resolver.resolve(applicant)).isEqualTo(ResolvedName.known("Femke Storing"));
        }
    }

    /// A cached name is served until its time to live runs out, so a renamed account shows within that time.
    @Test
    @DisplayName("cache expired: ask Keycloak again")
    void resolve_afterTheCacheTimeToLive_asksKeycloakAgain() {
        var users = keycloak.realm("asr-participant").users();
        var sub = createUser(users, "Arda", "Yilmaz");
        var resolver = resolver();
        resolver.resolve(sub);

        var account = users.get(sub.toString());
        var renamed = account.toRepresentation();
        renamed.setLastName("Yılmaz-Demir");
        account.update(renamed);

        clock.advance(TTL.minusSeconds(1));
        assertThat(resolver.resolve(sub)).as("still cached").isEqualTo(ResolvedName.known("Arda Yilmaz"));
        clock.advance(Duration.ofSeconds(1));
        assertThat(resolver.resolve(sub)).as("expired, so asked again")
                .isEqualTo(ResolvedName.known("Arda Yılmaz-Demir"));
    }

    /// An outage costs one failed call per actor per window, not one per read: a page naming the same admin on many
    /// rows would otherwise wait out a Keycloak timeout for each.
    @Test
    @DisplayName("Keycloak down: many reads of one actor ask Keycloak once per window")
    void resolve_whileKeycloakFails_asksKeycloakOncePerWindow() throws IOException {
        var actor = UUID.randomUUID();
        var calls = new AtomicInteger();
        var recovered = new AtomicBoolean();
        var server = fakeKeycloak(calls, recovered);
        try (var fake = keycloakAt(server)) {
            var resolver = new KeycloakIdentityResolver(fake, "asr-participant", adminRealm, requests, TTL,
                    NEGATIVE_TTL,
                    clock);

            for (int i = 0; i < 20; i++) {
                assertThat(resolver.resolve(actor)).isEqualTo(ResolvedName.unavailable());
            }
            assertThat(calls).as("one failed call for twenty reads").hasValue(1);

            clock.advance(NEGATIVE_TTL.minusSeconds(1));
            resolver.resolve(actor);
            assertThat(calls).as("still inside the window").hasValue(1);

            clock.advance(Duration.ofSeconds(1));
            resolver.resolve(actor);
            assertThat(calls).as("window over, asked again").hasValue(2);
        } finally {
            server.stop(0);
        }
    }

    /// A failed answer is retried after the short window, so a recovered Keycloak names the actor again.
    @Test
    @DisplayName("Keycloak recovers: the actor is named after the window")
    void resolve_afterTheNegativeWindow_namesTheActorOnceKeycloakRecovers() throws IOException {
        var actor = UUID.randomUUID();
        var recovered = new AtomicBoolean();
        var server = fakeKeycloak(new AtomicInteger(), recovered);
        try (var fake = keycloakAt(server)) {
            var resolver = new KeycloakIdentityResolver(fake, "asr-participant", adminRealm, requests, TTL,
                    NEGATIVE_TTL,
                    clock);
            assertThat(resolver.resolve(actor)).isEqualTo(ResolvedName.unavailable());

            recovered.set(true);
            assertThat(resolver.resolve(actor)).as("inside the window").isEqualTo(ResolvedName.unavailable());
            clock.advance(NEGATIVE_TTL);
            assertThat(resolver.resolve(actor)).isEqualTo(ResolvedName.known("Arda Yilmaz"));
        } finally {
            server.stop(0);
        }
    }

    /// A stand-in Keycloak that counts the calls it gets: answering 503 until `recovered`, then a token and a user.
    private static HttpServer fakeKeycloak(AtomicInteger calls, AtomicBoolean recovered) throws IOException {
        var server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            calls.incrementAndGet();
            exchange.getRequestBody().readAllBytes();
            String body;
            int status = 200;
            if (!recovered.get()) {
                status = 503;
                body = "{}";
            } else if (exchange.getRequestURI().getPath().endsWith("/token")) {
                body = "{\"access_token\":\"t\",\"expires_in\":300,\"token_type\":\"Bearer\"}";
            } else {
                body = "{\"firstName\":\"Arda\",\"lastName\":\"Yilmaz\"}";
            }
            var bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, bytes.length);
            try (var out = exchange.getResponseBody()) {
                out.write(bytes);
            }
        });
        server.start();
        return server;
    }

    private static Keycloak keycloakAt(HttpServer server) {
        return KeycloakBuilder.builder().serverUrl("http://127.0.0.1:" + server.getAddress().getPort())
                .realm("master").clientId("asr-service-admin").clientSecret("secret")
                .grantType(OAuth2Constants.CLIENT_CREDENTIALS).build();
    }

    private void insertRequestOf(UUID applicant, String applicantName) {
        QuarkusTransaction.requiringNew().run(() -> requests.getEntityManager().createNativeQuery("""
                insert into onboarding_request
                    (request_id, applicant_user_id, applicant_name, status, created_at, is_deleted)
                values (?1, ?2, ?3, 'NeedsReview', now(), false)
                """).setParameter(1, UUID.randomUUID()).setParameter(2, applicant).setParameter(3, applicantName)
                .executeUpdate());
    }

    private static UUID createUser(UsersResource users, @Nullable String firstName, String lastName) {
        var user = new UserRepresentation();
        user.setEmail("resolver-" + UUID.randomUUID() + "@applicant.example");
        user.setFirstName(firstName);
        user.setLastName(lastName);
        user.setEnabled(true);
        try (var created = users.create(user)) {
            return UUID.fromString(CreatedResponseUtil.getCreatedId(created));
        }
    }

    /// An admin client pointed at a port nothing listens on, so every call fails the way a Keycloak outage does.
    private static Keycloak unreachableKeycloak() {
        return KeycloakBuilder.builder().serverUrl("http://127.0.0.1:1").realm("master").clientId("asr-service-admin")
                .clientSecret("secret").grantType(OAuth2Constants.CLIENT_CREDENTIALS).build();
    }

    private KeycloakIdentityResolver resolver() {
        return new KeycloakIdentityResolver(keycloak, "asr-participant", adminRealm, requests, TTL, NEGATIVE_TTL,
                clock);
    }

    private static final class MutableClock extends Clock {

        private Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        void advance(Duration by) {
            now = now.plus(by);
        }

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }
    }
}
