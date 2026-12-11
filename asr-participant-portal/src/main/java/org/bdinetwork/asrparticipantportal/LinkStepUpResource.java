package org.bdinetwork.asrparticipantportal;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Arrays;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import jakarta.annotation.PreDestroy;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.NewCookie;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.jwt.JsonWebToken;
import org.jboss.logging.Logger;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;

import io.quarkus.oidc.Tenant;
import io.quarkus.security.Authenticated;

/**
 * The BFF's eHerkenning one-shot step-up (D4, COMP-247/COMP-261; ADR-00014).
 * Relocates the demo frontend's browser {@code keycloak-js} {@code idp_link}
 * redirect into the BFF as an isolated OIDC step-up on a dedicated
 * {@code @Tenant("link")} tenant, so the browser never runs the OIDC dance nor
 * ever holds a token (ADR-00027): Quarkus itself performs the authorize-redirect
 * (carrying {@code kc_action=idp_link:eherkenning-sim}) and the code exchange,
 * this handler forwards the fresh realm-signed token to asr-service server-side,
 * and only an outcome flag ever reaches the SPA.
 * <p>
 * The flow, all same-origin against the BFF:
 * <ol>
 * <li>the SPA full-page-navigates to {@code GET /link/{requestId}}; that start
 * endpoint stashes the request id in a {@code /link}-scoped cookie, expires the
 * previous round's outcome and link-tenant session, and 302s to
 * {@code /link/callback};</li>
 * <li>{@code /link/callback} is {@code @Authenticated} on the {@code link}
 * tenant, so — under {@code quarkus.http.auth.proactive=false} — Quarkus
 * challenges with the link tenant: it redirects to Keycloak with the
 * {@code kc_action} idp_link action, the requestor completes the eherkenning-sim
 * broker round, Keycloak redirects back to the tenant's {@code redirect-path}
 * ({@code /link/callback}), and Quarkus exchanges the code into a {@code /link}-
 * scoped session cookie;</li>
 * <li>the callback then runs authenticated: it reads the fresh realm-signed
 * access token (aud=asr-service, with the brokered kvk/loa/acting_subject/
 * represents session-note claims), forwards it to
 * {@code POST /v1/onboarding-requests/{id}/eherkenning/token} with no change to
 * asr-service, reads the {@code StepUpResultResp}, and 302s the browser back to
 * the SPA wizard Step 2 carrying the outcome.</li>
 * </ol>
 * Keeping the link session cookie scoped to {@code /link} means the brokered
 * eHerkenning claims never contaminate the main portal session (ADR-00014: the
 * step-up is a transient one-shot, not a lifecycle login).
 * <p>
 * Every hop above answers a redirect, so none of them leaves a history entry. The
 * entry behind the outcome page is Keycloak's broker authorize URL, and pressing
 * Back replays it with a consumed authorization code. The request id therefore
 * OUTLIVES the round, and a settled round records its outcome beside it: a
 * replayed callback is answered from that record, returning the applicant to the
 * step they were on rather than forwarding a second token. Expiring the request
 * id here instead strands them on the request list.
 */
@Path("/link")
public class LinkStepUpResource {

    private static final Logger LOG = Logger.getLogger(LinkStepUpResource.class);

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(30);

    /**
     * Carries the target request id across the OIDC redirect dance: the start
     * endpoint runs before the challenge, the callback after it, and the path
     * param is lost across the round-trip — so the id rides a {@code /link}-scoped
     * cookie instead of the token or the main session.
     */
    static final String REQUEST_ID_COOKIE = "asr-link-request-id";

    /**
     * Records the outcome of a round that has already settled, so a callback replayed
     * out of browser history is answered from it instead of forwarding a second token.
     * Cleared by {@link #start} so each new round decides its own outcome.
     */
    static final String OUTCOME_COOKIE = "asr-link-outcome";

    private static final String COOKIE_PATH = "/link";

    /**
     * Quarkus's session cookie for the {@code link} tenant, chunked as {@code _chunk_N}
     * when the encrypted session outgrows one cookie.
     */
    static final String SESSION_COOKIE_BASE = "q_session_link";

    /**
     * How many {@code q_session_link} chunks to expire blind. A one-shot step-up token
     * fits well within this range, and expiring a name the browser does not hold is a
     * harmless no-op.
     */
    static final int MAX_SESSION_CHUNKS = 5;

    /** Keycloak names a refused authorize round here, and the link action's own result in {@link #ACTION_STATUS_PARAM}. */
    private static final String ERROR_PARAM = "error";
    private static final String ACTION_STATUS_PARAM = "kc_action_status";
    private static final String ACTION_STATUS_ERROR = "error";

    /** The SPA wizard route the callback returns to, with {@code step=2} and the outcome. */
    static final String STEP_UP_RESULT_PARAM = "stepup";

    /** The problem type asr-service answers when the eHerkenning assurance level is below substantial. */
    private static final String INSUFFICIENT_ASSURANCE_PROBLEM_TYPE = "urn:asr:problem:insufficient-assurance";

    /** The problem type asr-service answers when the verified token carries no (or a blank) KvK number. */
    private static final String MISSING_KVK_PROBLEM_TYPE = "urn:asr:problem:missing-kvk-number";

    private final URI serviceBaseUri;
    private final JsonWebToken token;
    private final ObjectMapper mapper;
    private final HttpClient client;

    LinkStepUpResource(
            @ConfigProperty(name = "asr-service.api.url") URI serviceBaseUri,
            JsonWebToken token,
            ObjectMapper mapper) {
        this.serviceBaseUri = serviceBaseUri;
        this.token = token;
        this.mapper = mapper;
        this.client = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();
    }

    @PreDestroy
    void close() {
        client.close();
    }

    /**
     * Start of the step-up: no authentication of its own (the challenge belongs to
     * {@code /link/callback}). Stashes the request id in a {@code /link}-scoped cookie and
     * clears what the previous round left behind, so the callback always drives a fresh
     * OIDC idp_link round via the {@code link} tenant.
     */
    @GET
    @Path("/{requestId}")
    @PermitAll
    public Response start(@PathParam("requestId") UUID requestId) {
        var cookies = Stream.concat(
                Stream.of(linkCookie(REQUEST_ID_COOKIE, requestId.toString()), expiredCookie(OUTCOME_COOKIE)),
                expiredSessionCookies())
                .toArray(NewCookie[]::new);
        return Response.seeOther(URI.create("/link/callback")).cookie(cookies).build();
    }

    /**
     * The link tenant's session cookie and its chunk siblings, expired. A session surviving
     * from an earlier round satisfies {@link #callback}'s {@code @Authenticated}, so Quarkus
     * issues no authorize request and the round never reaches the broker at all.
     */
    private static Stream<NewCookie> expiredSessionCookies() {
        return Stream.concat(
                Stream.of(SESSION_COOKIE_BASE),
                IntStream.rangeClosed(1, MAX_SESSION_CHUNKS)
                        .mapToObj(chunk -> SESSION_COOKIE_BASE + "_chunk_" + chunk))
                .map(LinkStepUpResource::expiredCookie);
    }

    /**
     * Return leg of the step-up: reached only once Quarkus has completed the
     * idp_link authorize-redirect + code exchange for the {@code link} tenant, so
     * the injected token is the fresh realm-signed access token carrying the
     * brokered claims. Forwards it server-side to asr-service, maps the outcome,
     * and 302s the SPA to wizard Step 2.
     */
    @GET
    @Path("/callback")
    @Tenant("link")
    @Authenticated
    public Response callback(@Context HttpHeaders headers, @Context UriInfo uriInfo) {
        var idCookie = headers.getCookies().get(REQUEST_ID_COOKIE);
        if (idCookie == null) {
            LOG.warn("Reached /link/callback with no request-id cookie, so the onboarding request this step-up "
                    + "belongs to is unknown; returning the applicant to their request list");
            return Response.seeOther(URI.create("/my-requests")).build();
        }
        var requestId = UUID.fromString(idCookie.getValue());

        var settled = settledOutcome(headers);
        if (settled.isPresent()) {
            LOG.debugf("Replayed /link/callback for request %s; answering from the recorded %s outcome without "
                    + "forwarding again", requestId, settled.get());
            return Response.seeOther(stepTwoRoute(requestId, settled.get())).build();
        }

        var outcome = keycloakRefused(uriInfo) ? StepUpOutcome.ABANDONED : forwardToken(requestId);
        return Response.seeOther(stepTwoRoute(requestId, outcome))
                .cookie(linkCookie(OUTCOME_COOKIE, outcome.paramValue()))
                .build();
    }

    /**
     * The outcome this browser already recorded for the round in flight, empty while it
     * is still running. A present value means the callback is being replayed.
     */
    private static Optional<StepUpOutcome> settledOutcome(HttpHeaders headers) {
        var cookie = headers.getCookies().get(OUTCOME_COOKIE);
        if (cookie == null || cookie.getValue().isBlank()) {
            return Optional.empty();
        }
        return StepUpOutcome.fromParamValue(cookie.getValue());
    }

    /**
     * Whether Keycloak answered this callback with a refusal rather than a usable round.
     * The token in hand is then the previous one, so forwarding it would record a
     * step-up that never happened.
     */
    private static boolean keycloakRefused(UriInfo uriInfo) {
        var parameters = uriInfo.getQueryParameters();
        var error = parameters.getFirst(ERROR_PARAM);
        if (error != null) {
            LOG.warnf("Keycloak refused the step-up authorize round with '%s', so no brokered claims were minted; "
                    + "reporting the step-up as abandoned", error);
            return true;
        }
        if (ACTION_STATUS_ERROR.equals(parameters.getFirst(ACTION_STATUS_PARAM))) {
            LOG.warn("Keycloak reported the idp_link action failed, so no brokered claims were minted; reporting "
                    + "the step-up as abandoned");
            return true;
        }
        return false;
    }

    /**
     * Forwards the fresh realm-signed access token to asr-service's unchanged
     * {@code /eherkenning/token} endpoint — the token is both the bearer (the
     * endpoint is requestor-only) and the verified payload — and classifies the
     * {@code StepUpResultResp} into a step-up outcome.
     */
    private StepUpOutcome forwardToken(UUID requestId) {
        var raw = token.getRawToken();
        var target = serviceBaseUri.resolve("/v1/onboarding-requests/" + requestId + "/eherkenning/token");
        try {
            var body = mapper.writeValueAsBytes(Map.of("token", raw));
            var request = HttpRequest.newBuilder(target)
                    .timeout(REQUEST_TIMEOUT)
                    .header(HttpHeaders.CONTENT_TYPE, "application/json")
                    .header(HttpHeaders.ACCEPT, "application/json")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + raw)
                    .POST(BodyPublishers.ofByteArray(body))
                    .build();
            HttpResponse<byte[]> upstream = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (upstream.statusCode() != 200) {
                var refusal = problemType(upstream);
                if (INSUFFICIENT_ASSURANCE_PROBLEM_TYPE.equals(refusal)) {
                    LOG.infof("asr-service refused the step-up for request %s: assurance level too low", requestId);
                    return StepUpOutcome.INSUFFICIENT_ASSURANCE;
                }
                if (MISSING_KVK_PROBLEM_TYPE.equals(refusal)) {
                    LOG.infof("asr-service refused the step-up for request %s: the round proved no KvK number",
                            requestId);
                    return StepUpOutcome.MISSING_KVK;
                }
                LOG.warnf("asr-service answered %d to the step-up token forward for request %s; treating as abandoned",
                        upstream.statusCode(), requestId);
                return StepUpOutcome.ABANDONED;
            }
            var result = mapper.readValue(upstream.body(), StepUpResult.class);
            return result.toOutcome();
        } catch (IOException e) {
            LOG.errorf(e, "asr-service unreachable at %s while forwarding the step-up token; treating as abandoned",
                    target);
            return StepUpOutcome.ABANDONED;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return StepUpOutcome.ABANDONED;
        }
    }

    /**
     * The RFC 7807 problem {@code type} of a refused forward, empty when the refusal is not a 400 with a readable
     * problem body. Reads the type only, never the title or detail.
     */
    private String problemType(HttpResponse<byte[]> upstream) {
        if (upstream.statusCode() != 400) {
            return "";
        }
        try {
            return mapper.readTree(upstream.body()).path("type").asText("");
        } catch (IOException e) {
            return "";
        }
    }

    /**
     * The SPA wizard Step-2 route the callback returns to: the wizard reads
     * {@code step} to land on Step 2 and {@code stepup} to render the
     * matched/mismatch/abandoned/insufficient-assurance/missing-kvk state.
     */
    static URI stepTwoRoute(UUID requestId, StepUpOutcome outcome) {
        // The wizard route is the provider descriptor's editUrl (COMP-289), which carries the request id as a
        // `requestId` query param rather than a path segment, so the step-up return URL follows suit.
        return URI.create("/my-requests/apply?requestId=" + requestId + "&step=2&" + STEP_UP_RESULT_PARAM + "="
                + outcome.paramValue());
    }

    private static NewCookie linkCookie(String name, String value) {
        return new NewCookie.Builder(name)
                .value(value)
                .path(COOKIE_PATH)
                .httpOnly(true)
                .sameSite(NewCookie.SameSite.LAX)
                .build();
    }

    private static NewCookie expiredCookie(String name) {
        return new NewCookie.Builder(name).value("").path(COOKIE_PATH).maxAge(0).build();
    }

    /** The five step-up outcomes signalled to the SPA (ADR-00014). */
    enum StepUpOutcome {
        MATCHED,
        MISMATCH,
        ABANDONED,
        INSUFFICIENT_ASSURANCE,
        MISSING_KVK;

        String paramValue() {
            return name().toLowerCase(java.util.Locale.ROOT).replace('_', '-');
        }

        /**
         * The outcome a {@link #paramValue()} names, empty for any other text. A cookie
         * carries whatever the browser was given last, so an unrecognised value is read
         * as no recorded outcome rather than trusted.
         */
        static Optional<StepUpOutcome> fromParamValue(String paramValue) {
            return Arrays.stream(values())
                    .filter(candidate -> candidate.paramValue().equals(paramValue))
                    .findFirst();
        }
    }

    /**
     * The shape of asr-service's {@code StepUpResultResp} the BFF needs to
     * classify the outcome; the authoritative record lives in asr-service and is
     * not on the BFF classpath, so this mirrors only the two flags it reads.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record StepUpResult(boolean matched, boolean flagged) {

        /**
         * Maps the flags to an outcome: matched is {@code MATCHED}, flagged is
         * {@code MISMATCH}. asr-service answers neither flag only for a body that is not
         * a real round result, so that malformed 200 is ABANDONED rather than read as
         * success.
         */
        StepUpOutcome toOutcome() {
            if (matched) {
                return StepUpOutcome.MATCHED;
            }
            return flagged ? StepUpOutcome.MISMATCH : StepUpOutcome.ABANDONED;
        }
    }
}
