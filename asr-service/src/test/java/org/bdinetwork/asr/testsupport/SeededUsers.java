package org.bdinetwork.asr.testsupport;

/// The address rule of the seeded Keycloak users: every seeded person is `<username>@inlandbase.com`, or the username
/// itself when it already is an `@inlandbase.com` address (ADR-00039).
public final class SeededUsers {

    /// The domain of every seeded person's address.
    public static final String EMAIL_DOMAIN = "inlandbase.com";

    private static final String EMAIL_SUFFIX = "@" + EMAIL_DOMAIN;

    private SeededUsers() {
    }

    /// Returns the address of the seeded user with this username: the username itself when it already is an address in
    /// [#EMAIL_DOMAIN], otherwise the short username in that domain.
    public static String emailOf(String username) {
        return username.endsWith(EMAIL_SUFFIX) ? username : username + EMAIL_SUFFIX;
    }
}
