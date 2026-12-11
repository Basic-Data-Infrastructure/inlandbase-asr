package org.bdinetwork.asr.participant;

import java.util.Map;

import org.bdinetwork.asr.common.SchemeUri;

/// Test stub of [OrganizationAliasSchemes] holding the alias schemes `application.properties` configures, so a POJO
/// evaluator test composes the `identifier.alias-scheme` check against the shipped policy rather than a private guess.
public final class OrganizationAliasSchemesStub {

    private OrganizationAliasSchemesStub() {
    }

    /// The shipped policy: NL mints from KvK, BE from KBO/BCE, DE from the EUID scheme.
    public static OrganizationAliasSchemes asShipped() {
        return () -> Map.of("NL", new SchemeUri("urn:iso6523:0106"), "BE", new SchemeUri("urn:iso6523:0208"), "DE",
                new SchemeUri("urn:bdi:legal-id:euid"));
    }
}
