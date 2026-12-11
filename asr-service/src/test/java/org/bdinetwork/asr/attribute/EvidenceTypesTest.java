package org.bdinetwork.asr.attribute;

import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.bdinetwork.marketplace.asr.onboarding.BeEuidEnricher;
import org.bdinetwork.marketplace.asr.onboarding.BeVatEnricher;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the exact spellings of the evidence type constants surviving the closed-enum-to-String widening: a typo in a
/// rename silently orphans every already-persisted row of that type, so the spellings themselves — not merely that the
/// constants exist — must be asserted. Core's live in [EvidenceTypes]; each marketplace check owns the one it writes.
class EvidenceTypesTest {

    @Test
    void coreConstants_haveTheirOriginalEnumSpellings() {
        assertThat(EvidenceTypes.KVK_CHECK).isEqualTo("KvkCheck");
        assertThat(EvidenceTypes.VAT_CHECK).isEqualTo("VatCheck");
        assertThat(EvidenceTypes.DNS_VERIFICATION).isEqualTo("DnsVerification");
        assertThat(EvidenceTypes.EMAIL_VERIFICATION).isEqualTo("EmailVerification");
        assertThat(EvidenceTypes.ONBOARDING_APPROVAL).isEqualTo("OnboardingApproval");
        assertThat(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE).isEqualTo("TermsAndConditionsSignature");
        assertThat(EvidenceTypes.REGISTER_EXTRACT).isEqualTo("RegisterExtract");
        assertThat(EvidenceTypes.VAT_VALIDATION).isEqualTo("VatValidation");
        assertThat(EvidenceTypes.ADMIN_JUDGEMENT).isEqualTo("AdminJudgement");
    }

    @Test
    void marketplaceChecks_haveTheirOriginalEnumSpellings() {
        assertThat(GleifEnricher.EVIDENCE_TYPE).isEqualTo("LeiCheck");
        assertThat(EHerkenningEvidenceTypes.EVIDENCE_TYPE).isEqualTo("EHerkenning");
        assertThat(DocumentEvidenceTypes.EVIDENCE_TYPE).isEqualTo("Mandate");
        assertThat(DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT).isEqualTo("RegisterExtractDocument");
        assertThat(NlEuidEnricher.EVIDENCE_TYPE).isEqualTo("EuidDerivation");
        assertThat(BeVatEnricher.EVIDENCE_TYPE).isEqualTo("VatDerivation");
    }

    /// The NL and BE EUID derivations declare the spelling independently, so that neither country plugin has to depend
    /// on the other. Nothing but this assertion stops the two drifting apart on what is one column's vocabulary.
    @Test
    void bothEuidEnrichers_writeTheSameSpelling() {
        assertThat(BeEuidEnricher.EVIDENCE_TYPE).isEqualTo(NlEuidEnricher.EVIDENCE_TYPE).isEqualTo("EuidDerivation");
    }
}
