package org.bdinetwork.asr.onboarding.internal;

import java.util.Set;

import org.bdinetwork.asr.attribute.AttestationTarget;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttestationTypeResolver;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue.AttestationDeclaration;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.SchemeUri;
import org.jspecify.annotations.Nullable;

import nl.ctn.asr.onboarding.nl.CtnNlEvidenceTypeCatalogue;

/// The Dutch catalogue plus the VIES declaration the core default contributes; the attribute module's own resolver is
/// internal to it.
final class DutchAttestationTypes implements AttestationTypeResolver {

    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private final CtnNlEvidenceTypeCatalogue dutch = new CtnNlEvidenceTypeCatalogue();

    @Override
    public Set<AttestationDeclaration> declarationsFor(String evidenceType, @Nullable String intakeCountry) {
        if (EvidenceTypes.VAT_VALIDATION.equals(evidenceType)) {
            return Set.of(new AttestationDeclaration(AttestationTarget.identifierScheme(VAT),
                    AttestationType.ACTIVE));
        }
        return "NL".equals(intakeCountry) ? dutch.declarationsFor(evidenceType) : Set.of();
    }

    @Override
    public Set<String> attestationTypes(
            String evidenceType,
            @Nullable String intakeCountry,
            LegalEntityIdentifier identifier) {
        throw new UnsupportedOperationException("not read by the resolver");
    }

    @Override
    public Set<String> attestationTypes(
            String evidenceType,
            @Nullable String intakeCountry,
            OnboardingDecisionAttribute attribute) {
        throw new UnsupportedOperationException("not read by the resolver");
    }
}
