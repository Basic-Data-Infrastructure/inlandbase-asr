package org.bdinetwork.marketplace.asr.eherkenning.internal;

import org.bdinetwork.asr.attribute.EvidenceOutcome;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.IdentifierUri;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain-JUnit (no Quarkus) proof of the eHerkenning interactive provider's pure classification logic: the
/// frontend-relative start route, and the match / mismatch / abandoned outcomes of mapping a stubbed eHerkenning claim
/// set against the request's identifier (ADR-00014).
class EHerkenningClaimVerificationProviderTest {

    private static final IdentifierUri KVK_68750110 = IdentifierUri.of("urn:iso6523:0106:68750110");

    private final EHerkenningClaimVerificationProvider provider = new EHerkenningClaimVerificationProvider();

    private LegalEntityIdentifier identifier(IdentifierUri uri) {
        var id = new LegalEntityIdentifier();
        id.identifierUri = uri;
        return id;
    }

    @Test
    @DisplayName("validation source is eherkenning")
    void validationSource_isEherkenning() {
        assertThat(provider.validationSource()).isEqualTo("eherkenning");
    }

    @Test
    @DisplayName("start returns frontend-relative redirect route")
    void start_returnsFrontendRelativeRoute() {
        var route = provider.start(identifier(KVK_68750110));

        assertThat(route).startsWith("/");
        assertThat(route).doesNotStartWith("http");
    }

    @Test
    @DisplayName("match: KvK equals identifier")
    void complete_kvkMatchesIdentifier_isMatched() {
        var claims = new EHerkenningClaims("68750110", "loa3", "as-pseudo-1", true);

        var outcome = provider.complete(identifier(KVK_68750110), claims);

        assertThat(outcome).isInstanceOf(EvidenceOutcome.Matched.class);
    }

    @Test
    @DisplayName("mismatch: proven KvK differs -> Mismatched")
    void complete_kvkDiffersFromIdentifier_isMismatched() {
        var claims = new EHerkenningClaims("99999999", "loa3", "as-pseudo-1", true);

        var outcome = provider.complete(identifier(KVK_68750110), claims);

        assertThat(outcome).isInstanceOf(EvidenceOutcome.Mismatched.class);
    }

    @Test
    @DisplayName("abandoned: no usable claims (blank KvK) -> Abandoned")
    void complete_noUsableClaims_isAbandoned() {
        var claims = new EHerkenningClaims("", "loa3", "as-pseudo-1", true);

        var outcome = provider.complete(identifier(KVK_68750110), claims);

        assertThat(outcome).isInstanceOf(EvidenceOutcome.Abandoned.class);
    }

    @Test
    @DisplayName("abandoned: a subject that is not a LegalEntityIdentifier -> Abandoned")
    void complete_nonLegalEntityIdentifierSubject_isAbandoned() {
        var claims = new EHerkenningClaims("68750110", "loa3", "as-pseudo-1", true);

        var outcome = provider.complete(new OnboardingDecisionAttribute(), claims);

        assertThat(outcome).isInstanceOf(EvidenceOutcome.Abandoned.class);
    }
}
