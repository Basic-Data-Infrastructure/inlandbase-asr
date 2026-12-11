package org.bdinetwork.asrparticipantportal;

import java.util.ArrayList;
import java.util.List;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.core.NewCookie;

import org.bdinetwork.portal.bff.LogoutCookies;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/// The eHerkenning step-up's cookies, which sign-out has to expire although it never sees them.
///
/// The step-up's dedicated `link` tenant session (`q_session_link`) and its own two round cookies are all scoped to
/// `/link`, so the browser never sends them to `/logout` and they are expired blind:
/// - the session, base name plus a bounded chunk range. Left behind, it survives logout and bleeds into the next user's
///   step-up (the ownership guard still refuses it, so this is a broken demo, not a security hole);
/// - the request-id and outcome cookies. They outlive their round on purpose, so that a callback replayed out of browser
///   history still knows which request it belonged to and how that round ended. Nothing else ends them, so left behind
///   they would answer the NEXT user's arrival at `/link/callback` from the previous user's round — naming a request
///   that is not theirs.
@ApplicationScoped
class LinkStepUpLogoutCookies implements LogoutCookies {

    private final String linkCookiePath;

    LinkStepUpLogoutCookies(
            // Kept in sync with the link tenant's cookie scope so we expire it at the right path.
            @ConfigProperty(name = "quarkus.oidc.link.authentication.cookie-path", defaultValue = "/link") //
            String linkCookiePath) {
        this.linkCookiePath = linkCookiePath;
    }

    @Override
    public List<NewCookie> expired() {
        var expired = new ArrayList<NewCookie>();
        expired.add(LogoutCookies.expire(LinkStepUpResource.SESSION_COOKIE_BASE, linkCookiePath));
        for (int chunk = 1; chunk <= LinkStepUpResource.MAX_SESSION_CHUNKS; chunk++) {
            expired.add(
                    LogoutCookies.expire(LinkStepUpResource.SESSION_COOKIE_BASE + "_chunk_" + chunk, linkCookiePath));
        }
        expired.add(LogoutCookies.expire(LinkStepUpResource.REQUEST_ID_COOKIE, linkCookiePath));
        expired.add(LogoutCookies.expire(LinkStepUpResource.OUTCOME_COOKIE, linkCookiePath));
        return expired;
    }
}
