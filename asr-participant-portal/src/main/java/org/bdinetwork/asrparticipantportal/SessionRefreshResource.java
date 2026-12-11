package org.bdinetwork.asrparticipantportal;

import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.portal.bff.SessionTokenRefresher;

import io.quarkus.security.Authenticated;
import io.quarkus.security.identity.SecurityIdentity;
import io.vertx.ext.web.RoutingContext;

/// Re-issues the session's tokens on request, so a fact Keycloak learned after login reaches the token without a new
/// login. The SPA asks for it when an approved request names an organisation the token does not.
///
/// @implNote Keycloak re-evaluates the `organization` claim on a refresh grant: a single-organisation member added after
///           login is named in the refreshed token. A caller in several organisations is not, because the bare
///           `organization` scope names none until one is selected at login.
@Path("/api/session/refresh")
public class SessionRefreshResource {

    private final SecurityIdentity identity;
    private final SessionTokenRefresher refresher;

    SessionRefreshResource(SecurityIdentity identity, SessionTokenRefresher refresher) {
        this.identity = identity;
        this.refresher = refresher;
    }

    /// Refreshes the session and answers 204 with the re-issued session cookie. A failed refresh keeps the current
    /// session and still answers 204: the caller judges the outcome by what it can read next, not by this status.
    @POST
    @Authenticated
    public Response refresh(@Context RoutingContext routingContext) {
        refresher.refreshSession(identity, routingContext);
        return Response.noContent().build();
    }
}
