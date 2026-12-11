package org.bdinetwork.asr.onboarding.dto;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.dto.EvidenceResp;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.IdentifierRanking;
import org.bdinetwork.asr.participant.OrganizationAliasSchemes;
import org.bdinetwork.asr.participant.OrganizationAliasSchemesStub;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Verifies primary identifier precedence and deterministic wire sorting (TDR-CORE-0055).
class IdentifierRespTest {

    private final OrganizationAliasSchemes schemes = OrganizationAliasSchemesStub.asShipped();

    private static final LegalEntityIdentifier KVK = identifier("urn:iso6523:0106:68750110");
    private static final LegalEntityIdentifier EUID_NL = identifier("urn:bdi:legal-id:euid:NLNHR.68750110");
    private static final LegalEntityIdentifier VAT_NL = identifier("urn:iso6523:9944:NL123456789B01");

    private static final LegalEntityIdentifier KBO = identifier("urn:iso6523:0208:0123456789");
    private static final LegalEntityIdentifier EUID_BE = identifier("urn:bdi:legal-id:euid:BEEPR.0123456789");

    private static final LegalEntityIdentifier EUID_DE = identifier("urn:bdi:legal-id:euid:DED2601V.HRB12345");

    @Test
    void nl_ranksKvkAsPrimaryAheadOfEuidAndVat() {
        var sorted = IdentifierResp.ranked(List.of(VAT_NL, EUID_NL, KVK), e -> EvidenceResp.from(e, Map.of()),
                IdentifierRanking.forCountry(schemes, "NL"));

        assertThat(sorted).hasSize(3);
        assertThat(sorted.get(0).identifierUri().uri()).isEqualTo("urn:iso6523:0106:68750110");
        assertThat(sorted.get(0).primary()).isTrue();
        assertThat(sorted.get(1).primary()).isFalse();
        assertThat(sorted.get(2).primary()).isFalse();
        // Secondary alphabetical sort
        assertThat(sorted.get(1).identifierUri().uri()).isEqualTo("urn:bdi:legal-id:euid:NLNHR.68750110");
        assertThat(sorted.get(2).identifierUri().uri()).isEqualTo("urn:iso6523:9944:NL123456789B01");
    }

    @Test
    void be_ranksKboAsPrimaryAheadOfEuid() {
        var sorted = IdentifierResp.ranked(List.of(EUID_BE, KBO), e -> EvidenceResp.from(e, Map.of()),
                IdentifierRanking.forCountry(schemes, "BE"));

        assertThat(sorted).hasSize(2);
        assertThat(sorted.get(0).identifierUri().uri()).isEqualTo("urn:iso6523:0208:0123456789");
        assertThat(sorted.get(0).primary()).isTrue();
        assertThat(sorted.get(1).identifierUri().uri()).isEqualTo("urn:bdi:legal-id:euid:BEEPR.0123456789");
        assertThat(sorted.get(1).primary()).isFalse();
    }

    @Test
    void de_ranksEuidAsPrimary() {
        var sorted = IdentifierResp.ranked(List.of(EUID_DE), e -> EvidenceResp.from(e, Map.of()),
                IdentifierRanking.forCountry(schemes, "DE"));

        assertThat(sorted).hasSize(1);
        assertThat(sorted.get(0).identifierUri().uri()).isEqualTo("urn:bdi:legal-id:euid:DED2601V.HRB12345");
        assertThat(sorted.get(0).primary()).isTrue();
    }

    @Test
    void unknownCountry_leavesAllPrimaryFalseAndSortsAlphabetically() {
        var sorted = IdentifierResp.ranked(List.of(VAT_NL, KVK), e -> EvidenceResp.from(e, Map.of()),
                IdentifierRanking.forCountry(schemes, "FR"));

        assertThat(sorted).hasSize(2);
        assertThat(sorted).extracting(IdentifierResp::primary).containsOnly(false);
        assertThat(sorted.get(0).identifierUri().uri()).isEqualTo("urn:iso6523:0106:68750110");
        assertThat(sorted.get(1).identifierUri().uri()).isEqualTo("urn:iso6523:9944:NL123456789B01");
    }

    /// Pins the lookup to [OrganizationAliasSchemes#schemeFor], whose `@implSpec` promises a lowercased configuration
    /// key still resolves: a raw `aliasScheme().get(country.toUpperCase())` ranks nothing first.
    @Test
    void lowercasedConfigurationKey_stillRanksItsSchemeFirst() {
        OrganizationAliasSchemes lowercased = () -> Map.of("nl", new SchemeUri("urn:iso6523:0106"));

        var sorted = IdentifierResp.ranked(List.of(EUID_NL, KVK), e -> EvidenceResp.from(e, Map.of()),
                IdentifierRanking.forCountry(lowercased, "NL"));

        assertThat(sorted.get(0).identifierUri().uri()).isEqualTo("urn:iso6523:0106:68750110");
        assertThat(sorted.get(0).primary()).isTrue();
    }

    @Test
    void adminOnboardingReqResp_ranksPrimaryIdentifierFirst() {
        var req = new OnboardingRequest();
        req.intakeCountry = "NL";
        req.addIdentifier(EUID_NL);
        req.addIdentifier(KVK);

        var resp = AdminOnboardingReqResp.forAdminList(req, null, null, schemes);

        assertThat(resp.identifiers()).hasSize(2);
        assertThat(resp.identifiers().get(0).identifierUri().uri()).isEqualTo("urn:iso6523:0106:68750110");
        assertThat(resp.identifiers().get(0).primary()).isTrue();
        assertThat(resp.identifiers().get(1).identifierUri().uri()).isEqualTo("urn:bdi:legal-id:euid:NLNHR.68750110");
        assertThat(resp.identifiers().get(1).primary()).isFalse();
    }

    @Test
    void onboardingReqResp_ranksPrimaryIdentifierFirst() {
        var req = new OnboardingRequest();
        req.intakeCountry = "BE";
        req.addIdentifier(EUID_BE);
        req.addIdentifier(KBO);

        var resp = OnboardingReqResp.forMine(req, null, schemes);

        assertThat(resp.identifiers()).hasSize(2);
        assertThat(resp.identifiers().get(0).identifierUri().uri()).isEqualTo("urn:iso6523:0208:0123456789");
        assertThat(resp.identifiers().get(0).primary()).isTrue();
        assertThat(resp.identifiers().get(1).identifierUri().uri()).isEqualTo("urn:bdi:legal-id:euid:BEEPR.0123456789");
        assertThat(resp.identifiers().get(1).primary()).isFalse();
    }

    private static LegalEntityIdentifier identifier(String uri) {
        var id = new LegalEntityIdentifier();
        id.id = UUID.randomUUID();
        id.identifierUri = IdentifierUri.of(uri);
        id.validationStatus = AttributeWithEvidence.Status.Pending;
        return id;
    }
}
