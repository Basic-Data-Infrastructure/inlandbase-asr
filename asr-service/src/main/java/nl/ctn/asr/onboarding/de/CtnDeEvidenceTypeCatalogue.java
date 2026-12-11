package nl.ctn.asr.onboarding.de;

import java.util.Map;
import java.util.Set;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.attribute.AttestationTarget;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.common.SchemeUri;

/// The German [EvidenceTypeCatalogue] (ADR-00032 §7, TDR-CORE-0067): Germany adds no country-local enricher, so its
/// Register Extract is read straight off the EUID scheme it registers against. Every other evidence type DE admits is
/// declared once by [org.bdinetwork.asr.attribute.internal.DefaultEvidenceTypeCatalogue], which the resolver unions in
/// alongside this one.
@Singleton
public class CtnDeEvidenceTypeCatalogue implements EvidenceTypeCatalogue {

    private static final String DE = "DE";

    private static final SchemeUri EUID_SCHEME = new SchemeUri("urn:bdi:legal-id:euid");

    private static final Map<String, Set<AttestationDeclaration>> DECLARATIONS = Map.of(EvidenceTypes.REGISTER_EXTRACT,
            Set.of(new AttestationDeclaration(AttestationTarget.identifierScheme(EUID_SCHEME), AttestationType.PRESENT),
                    new AttestationDeclaration(AttestationTarget.identifierScheme(EUID_SCHEME),
                            AttestationType.ACTIVE)));

    @Override
    public boolean supports(String intakeCountry) {
        return DE.equals(intakeCountry);
    }

    @Override
    public Set<AttestationDeclaration> declarationsFor(String evidenceType) {
        return DECLARATIONS.getOrDefault(evidenceType, Set.of());
    }
}
