package org.bdinetwork.asr.participant.internal.keycloak;

import java.util.List;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The value rewrite the live adapter applies to an organization's `legal_identifiers` attribute when a scheme is
/// retired: only values under the retired scheme change, and the order of the attribute is kept.
class KeycloakParticipantOrganizationsRewritePrefixTest {

    private static final String OLD = "urn:bdi:legal-id:lei:";
    private static final String NEW = "urn:iso6523:0199:";

    @Test
    void rewritesOnlyTheValuesUnderTheRetiredScheme_keepingTheirOrder() {
        var rewritten = KeycloakParticipantOrganizations.rewritePrefix(
                List.of("urn:iso6523:0106:12345678", OLD + "529900T8BM49AURSDO55"), OLD, NEW);

        assertThat(rewritten).containsExactly("urn:iso6523:0106:12345678", NEW + "529900T8BM49AURSDO55");
    }

    @Test
    void bothFormsOfOneIdentifier_endUpOnce() {
        var rewritten = KeycloakParticipantOrganizations.rewritePrefix(
                List.of(OLD + "529900T8BM49AURSDO55", NEW + "529900T8BM49AURSDO55"), OLD, NEW);

        assertThat(rewritten).containsExactly(NEW + "529900T8BM49AURSDO55");
    }

    /// Repeats that have nothing to do with the retired scheme are not this rewrite's business: left as they are, the
    /// attribute counts as unchanged and Keycloak is not written.
    @Test
    void anAttributeWithoutTheRetiredScheme_keepsItsOwnRepeats() {
        var current = List.of("urn:iso6523:0106:12345678", "urn:iso6523:0106:12345678");

        assertThat(KeycloakParticipantOrganizations.rewritePrefix(current, OLD, NEW)).isEqualTo(current);
    }

    @Test
    void anAlreadyRewrittenAttribute_isLeftAsItIs() {
        var current = List.of(NEW + "529900T8BM49AURSDO55");

        assertThat(KeycloakParticipantOrganizations.rewritePrefix(current, OLD, NEW)).isEqualTo(current);
    }
}
