package org.bdinetwork.asrparticipantportal;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Set;

import jakarta.annotation.PreDestroy;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;

import org.bdinetwork.portal.bff.ApiProxyResource;
import org.bdinetwork.portal.bff.UpstreamFailure;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

/**
 * The BFF's anonymous intake proxy (D1, COMP-244 decision 2). A SEPARATE,
 * explicitly {@code @PermitAll} reverse proxy for the four public onboarding
 * intake endpoints only — {@code POST /v1/onboarding/ctn-{nl,de,be}} and
 * {@code GET /v1/onboarding/intake} (the country-keyed intake-route lookup,
 * renamed from {@code /start} by D1/COMP-285), which asr-service itself
 * {@code permit}s. It forwards to asr-service with <strong>no bearer, ever</strong>
 * and never reads {@link io.quarkus.security.identity.SecurityIdentity}: the
 * anonymous surface stays a tiny, auditable allow-list.
 * <p>
 * The sibling {@code GET /v1/onboarding/edit} lookup is AUTHENTICATED (requestor
 * role) and is deliberately NOT relayed here: the no-token allow-list stays
 * intake-only. Wiring the frontend edit lookup through the token-bearing proxy is
 * COMP-289; note for that ticket the {@code /api/v1/onboarding/*} path-shadowing
 * hazard below — a new authenticated onboarding path must not be caught by this
 * longer-literal resource.
 * <p>
 * The token-bearing {@link ApiProxyResource} ({@code /api/v1/*}, always
 * authenticated) is left invariant on purpose. A single proxy branching its
 * auth by path or token-presence was rejected as a footgun (COMP-244): a
 * permit-list drift or a token-presence bug could attach a session token to a
 * public path. Keeping a dedicated no-token resource makes that class of bug
 * structurally impossible here — there is no token code on this path at all.
 * <p>
 * JAX-RS routes {@code /api/v1/onboarding/*} here because this class's
 * {@code @Path} is a longer literal than {@code ApiProxyResource}'s
 * {@code /api/v1}; nothing authenticated is shadowed TODAY, as asr-service's only
 * anonymous paths under {@code /v1/onboarding/} are these permitted intake ones
 * (admin verbs live under the different {@code /v1/onboarding-requests} segment,
 * and the authenticated edit lookup/PUTs are not relayed here — see above).
 * <p>
 * The byte relay below deliberately mirrors {@code ApiProxyResource}'s minus
 * the token attach; it is <em>not</em> shared to keep that resource's behaviour
 * literally untouched (the invariant guarding the authenticated surface).
 */
@Path("/api/v1/onboarding")
@PermitAll
public class AnonymousIntakeProxyResource {

    private static final Logger LOG = Logger.getLogger(AnonymousIntakeProxyResource.class);

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);

    /** Content negotiation travels with the request; everything else (cookies!) stays behind. */
    private static final Set<String> FORWARDED_REQUEST_HEADERS = Set.of("Content-Type", "Accept", "Accept-Language");
    /** Body metadata travels back; connection/cookie headers of asr-service do not. */
    private static final Set<String> RELAYED_RESPONSE_HEADERS = Set.of("Content-Type", "Content-Disposition",
            "Cache-Control", "ETag");

    private final URI serviceBaseUri;
    private final Duration requestTimeout;
    private final HttpClient client;

    AnonymousIntakeProxyResource(
            @ConfigProperty(name = "asr-service.api.url") URI serviceBaseUri,
            @ConfigProperty(name = "asr-service.api.request-timeout") Duration requestTimeout) {
        this.serviceBaseUri = serviceBaseUri;
        this.requestTimeout = requestTimeout;
        this.client = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();
    }

    @PreDestroy
    void close() {
        client.close();
    }

    @POST
    @PermitAll
    @Path("ctn-nl")
    public Response intakeCtnNl(@Context UriInfo uriInfo, @Context HttpHeaders headers, byte[] body) {
        return relay("POST", uriInfo, headers, body);
    }

    @POST
    @PermitAll
    @Path("ctn-de")
    public Response intakeCtnDe(@Context UriInfo uriInfo, @Context HttpHeaders headers, byte[] body) {
        return relay("POST", uriInfo, headers, body);
    }

    @POST
    @PermitAll
    @Path("ctn-be")
    public Response intakeCtnBe(@Context UriInfo uriInfo, @Context HttpHeaders headers, byte[] body) {
        return relay("POST", uriInfo, headers, body);
    }

    @GET
    @PermitAll
    @Path("intake")
    public Response intake(@Context UriInfo uriInfo, @Context HttpHeaders headers) {
        return relay("GET", uriInfo, headers, null);
    }

    /**
     * Relays the request to asr-service verbatim except for the stripped
     * {@code /api} prefix — and crucially without an {@code Authorization}
     * header. There is intentionally no {@code SecurityIdentity} access on this
     * path, so no token can be attached even by accident.
     */
    private Response relay(String method, UriInfo uriInfo, HttpHeaders headers, byte[] body) {
        URI target = ApiProxyResource.targetUri(serviceBaseUri,
                uriInfo.getRequestUri().getRawPath(), uriInfo.getRequestUri().getRawQuery());
        HttpRequest.Builder request = HttpRequest.newBuilder(target)
                .method(method, body == null ? BodyPublishers.noBody() : BodyPublishers.ofByteArray(body))
                .timeout(requestTimeout);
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
}
