package nl.ctn.asr.onboarding.nl;

import java.util.Map;
import java.util.Set;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.attribute.AttestationTarget;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.SchemeUri;

/// The Dutch [EvidenceTypeCatalogue] (ADR-00032 §7, TDR-CORE-0067): NL reads its Register Extract against the KvK
/// scheme. Every other evidence type NL admits is declared once by
/// [org.bdinetwork.asr.attribute.internal.DefaultEvidenceTypeCatalogue], which the resolver unions in alongside
/// this one.
@Singleton
public class CtnNlEvidenceTypeCatalogue implements EvidenceTypeCatalogue {

    private static final String NL = "NL";

    private static final SchemeUri KVK_SCHEME = new SchemeUri("urn:iso6523:0106");

    private static final Map<String, Set<AttestationDeclaration>> DECLARATIONS = Map.of(EvidenceTypes.REGISTER_EXTRACT,
            Set.of(new AttestationDeclaration(AttestationTarget.identifierScheme(KVK_SCHEME), AttestationType.PRESENT),
                    new AttestationDeclaration(AttestationTarget.identifierScheme(KVK_SCHEME), AttestationType.ACTIVE),
                    new AttestationDeclaration(
                            AttestationTarget
                                    .decisionAttribute(OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED),
                            AttestationType.SIGNATORY)));

    @Override
    public boolean supports(String intakeCountry) {
        return NL.equals(intakeCountry);
    }

    @Override
    public Set<AttestationDeclaration> declarationsFor(String evidenceType) {
        return DECLARATIONS.getOrDefault(evidenceType, Set.of());
    }
}
