package org.bdinetwork.asrparticipantportal;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.UUID;

import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;

import org.bdinetwork.portal.bff.RealmEndpoints;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/**
 * The BFF's redirect into Keycloak's own reset-credentials/email-OTP flow. A
 * just-registered applicant has no session yet, so this hands off to
 * Keycloak's public {@code login-actions/reset-credentials} action rather
 * than an OIDC challenge — no token exchange, no {@code @Tenant}. The target
 * is built from the default tenant's own OIDC config (ADR-00027: the SPA
 * never learns Keycloak's host itself, it only full-page-navigates here).
 */
@Path("/reset-credentials")
public class ResetCredentialsResource {

    /** The applicant's edit page, where a claimed account lands; asr-service builds the same route in OnboardingRoutes.editPageUrl. */
    private static final String EDIT_PAGE_PATH = "/my-requests/apply";

    /** Where Keycloak returns the applicant; see {@link #returnToWizard}. */
    private static final String RETURN_PATH = "/reset-credentials/return";

    private static final String RESET_CREDENTIALS_PATH = "/login-actions/reset-credentials";

    /** Empty when the BFF has no OIDC tenant configured. */
    private final Optional<String> resetCredentialsUrl;
    private final String clientId;

    ResetCredentialsResource(
            // Absent when the BFF has no OIDC tenant configured.
            @ConfigProperty(name = "quarkus.oidc.auth-server-url") //
            Optional<String> authServerUrl,
            @ConfigProperty(name = "quarkus.oidc.client-id") String clientId) {
        this.resetCredentialsUrl = authServerUrl.flatMap(url -> RealmEndpoints.append(url, RESET_CREDENTIALS_PATH));
        this.clientId = clientId;
    }

    @GET
    @PermitAll
    public Response redirectToResetCredentials(
            @QueryParam("request-id") String requestId,
            @QueryParam("sub") String sub,
            @Context UriInfo uriInfo) {
        if (resetCredentialsUrl.isEmpty()) {
            return Response.status(Response.Status.SERVICE_UNAVAILABLE).build();
        }
        String target = resetCredentialsUrl.get() + "?client_id=" + clientId;
        if (sub != null && !sub.isBlank()) {
            // A Keycloak user id is a UUID; anything else never came from the intake confirmation.
            Optional<UUID> userId = parseUuid(sub);
            if (userId.isEmpty()) {
                return Response.status(Response.Status.BAD_REQUEST).build();
            }
            target += "&sub=" + userId.get();
        }
        if (requestId != null && !requestId.isBlank()) {
            // The return route only accepts a UUID; failing here spares the applicant a full Keycloak round trip ending on a 400.
            Optional<UUID> id = parseUuid(requestId);
            if (id.isEmpty()) {
                return Response.status(Response.Status.BAD_REQUEST).build();
            }
            String redirectUri = uriInfo.getBaseUri().resolve(RETURN_PATH + "?requestId=" + id.get()).toString();
            target += "&redirect_uri=" + URLEncoder.encode(redirectUri, StandardCharsets.UTF_8);
        }
        return Response.seeOther(URI.create(target)).build();
    }

    /**
     * Keycloak appends {@code code}, {@code session_state} and {@code iss} to its
     * {@code redirect_uri}; the portal never redeems them (the reset-credentials flow
     * was not started by its sign-in). Routing the return through this public route
     * drops them, so the applicant lands on the clean wizard URL carrying only the
     * request id, then signs in as usual.
     */
    @GET
    @Path("/return")
    @PermitAll
    public Response returnToWizard(@QueryParam("requestId") String requestId, @Context UriInfo uriInfo) {
        if (requestId == null || requestId.isBlank()) {
            return Response.seeOther(uriInfo.getBaseUri().resolve("/")).build();
        }
        return parseUuid(requestId)
                .map(id -> Response.seeOther(uriInfo.getBaseUri().resolve(EDIT_PAGE_PATH + "?requestId=" + id)).build())
                .orElseGet(() -> Response.status(Response.Status.BAD_REQUEST).build());
    }

    private static Optional<UUID> parseUuid(String value) {
        try {
            return Optional.of(UUID.fromString(value.trim()));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }
}
