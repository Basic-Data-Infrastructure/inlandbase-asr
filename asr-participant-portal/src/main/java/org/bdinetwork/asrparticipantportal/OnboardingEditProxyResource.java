package org.bdinetwork.asrparticipantportal;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.Set;

import jakarta.annotation.PreDestroy;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;

import org.bdinetwork.portal.bff.ApiProxyResource;
import org.bdinetwork.portal.bff.UpstreamFailure;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import io.quarkus.oidc.AccessTokenCredential;
import io.quarkus.security.Authenticated;
import io.quarkus.security.identity.SecurityIdentity;

/**
 * The BFF's authenticated onboarding-edit proxy (COMP-289). The requestor-scoped
 * descriptor edit lookup ({@code GET /v1/onboarding/edit}) and the per-country
 * applicant edit ({@code PUT /v1/onboarding/ctn-{nl,de,be}/{requestId}}, D3/
 * COMP-287) must relay to asr-service <strong>with the session bearer</strong>,
 * exactly like {@link ApiProxyResource}.
 * <p>
 * They cannot ride {@link ApiProxyResource}'s {@code /api/v1/{path:.*}} catch-all
 * because the {@code @PermitAll} {@link AnonymousIntakeProxyResource} owns the
 * longer class-path literal {@code /api/v1/onboarding} and shadows every
 * sub-path there: without this resource these edit paths resolve to a 404 inside
 * the anonymous resource instead of the token-bearing relay (proven by
 * {@code OnboardingEditProxyResourceTest}). So this is a same-prefix,
 * {@code @Authenticated} sibling declaring exactly the edit methods — RESTEasy
 * Reactive matches per-method paths across the same-prefix classes, and the
 * more specific method here wins over the wildcard.
 * <p>
 * No new HTTP permission block is needed: these paths stay under the existing
 * {@code /api/*} {@code authenticated} policy, and the anonymous allow-list stays
 * intake-only. The byte relay deliberately mirrors {@link ApiProxyResource}'s
 * (with the bearer attach) rather than sharing it, keeping that resource's
 * behaviour literally untouched — the same invariant the anonymous proxy keeps.
 */
@Path("/api/v1/onboarding")
@Authenticated
public class OnboardingEditProxyResource {

    private static final Logger LOG = Logger.getLogger(OnboardingEditProxyResource.class);

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);

    /** Content negotiation travels with the request; everything else (cookies!) stays behind. */
    private static final Set<String> FORWARDED_REQUEST_HEADERS = Set.of("Content-Type", "Accept", "Accept-Language");
    /** Body metadata travels back; connection/cookie headers of asr-service do not. */
    private static final Set<String> RELAYED_RESPONSE_HEADERS = Set.of("Content-Type", "Content-Disposition",
            "Cache-Control", "ETag");

    private final SecurityIdentity identity;
    private final URI serviceBaseUri;
    private final Duration requestTimeout;
    private final HttpClient client;

    OnboardingEditProxyResource(
            SecurityIdentity identity,
            @ConfigProperty(name = "asr-service.api.url") URI serviceBaseUri,
            @ConfigProperty(name = "asr-service.api.request-timeout") Duration requestTimeout) {
        this.identity = identity;
        this.serviceBaseUri = serviceBaseUri;
        this.requestTimeout = requestTimeout;
        this.client = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();
    }

    @PreDestroy
    void close() {
        client.close();
    }

    @GET
    @Authenticated
    @Path("edit")
    public Response editLookup(@Context UriInfo uriInfo, @Context HttpHeaders headers) {
        return relay("GET", uriInfo, headers, null);
    }

    @PUT
    @Authenticated
    @Path("ctn-nl/{requestId}")
    public Response editCtnNl(@Context UriInfo uriInfo, @Context HttpHeaders headers, byte[] body) {
        return relay("PUT", uriInfo, headers, body);
    }

    @PUT
    @Authenticated
    @Path("ctn-de/{requestId}")
    public Response editCtnDe(@Context UriInfo uriInfo, @Context HttpHeaders headers, byte[] body) {
        return relay("PUT", uriInfo, headers, body);
    }

    @PUT
    @Authenticated
    @Path("ctn-be/{requestId}")
    public Response editCtnBe(@Context UriInfo uriInfo, @Context HttpHeaders headers, byte[] body) {
        return relay("PUT", uriInfo, headers, body);
    }

    /**
     * Relays the request to asr-service verbatim except for the stripped
     * {@code /api} prefix, re-attaching the session's access token as a bearer —
     * the same load-bearing hop as {@link ApiProxyResource}.
     */
    private Response relay(String method, UriInfo uriInfo, HttpHeaders headers, byte[] body) {
        AccessTokenCredential accessToken = identity.getCredential(AccessTokenCredential.class);
        if (accessToken == null || accessToken.getToken() == null) {
            // The web-app flow always carries one; only a synthetic (test) identity may not.
            return problem(Response.Status.UNAUTHORIZED, "No access token in the session");
        }

        URI target = ApiProxyResource.targetUri(serviceBaseUri,
                uriInfo.getRequestUri().getRawPath(), uriInfo.getRequestUri().getRawQuery());
        HttpRequest.Builder request = HttpRequest.newBuilder(target)
                .method(method, body == null ? BodyPublishers.noBody() : BodyPublishers.ofByteArray(body))
                .timeout(requestTimeout)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken.getToken());
        for (String name : FORWARDED_REQUEST_HEADERS) {
            String value = headers.getHeaderString(name);
            if (value != null) {
                request.header(name, value);
            }
        }

        try {
            HttpResponse<byte[]> upstream = client.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
            Response.ResponseBuilder response = Response.status(upstream.statusCode()).entity(upstream.body());
            for (String name : RELAYED_RESPONSE_HEADERS) {
                upstream.headers().firstValue(name).ifPresent(value -> response.header(name, value));
            }
            return response.build();
        } catch (IOException e) {
            UpstreamFailure.log(LOG, e, target, requestTimeout);
            return UpstreamFailure.of(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return UpstreamFailure.unreachable();
        }
    }

    /** Minimal RFC 9457 problem body — the BFF has no error vocabulary of its own. */
    private static Response problem(Response.Status status, String detail) {
        return Response.status(status)
                .type("application/problem+json")
                .entity(Map.of(
                        "type", "about:blank",
                        "title", status.getReasonPhrase(),
                        "status", status.getStatusCode(),
                        "detail", detail))
                .build();
    }
}
