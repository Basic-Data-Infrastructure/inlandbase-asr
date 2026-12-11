package nl.ctn.asr.onboarding.be;

import java.util.Map;
import java.util.Set;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.attribute.AttestationTarget;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;

/// The Belgian [EvidenceTypeCatalogue] (ADR-00032 §7, TDR-CORE-0067): BE reads its Register Extract against the KBO
/// scheme, and admits an applicant-uploaded register extract as the KBO entry being present. Every other evidence type
/// BE admits is declared once by [org.bdinetwork.asr.attribute.internal.DefaultEvidenceTypeCatalogue], which the
/// resolver unions in alongside this one.
@Singleton
public class CtnBeEvidenceTypeCatalogue implements EvidenceTypeCatalogue {

    private static final String BE = "BE";

    private static final SchemeUri KBO_SCHEME = new SchemeUri("urn:iso6523:0208");

    private static final Map<String, Set<AttestationDeclaration>> DECLARATIONS = Map.of(EvidenceTypes.REGISTER_EXTRACT,
            Set.of(new AttestationDeclaration(AttestationTarget.identifierScheme(KBO_SCHEME), AttestationType.PRESENT),
                    new AttestationDeclaration(AttestationTarget.identifierScheme(KBO_SCHEME),
                            AttestationType.ACTIVE)),
            DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT,
            Set.of(new AttestationDeclaration(AttestationTarget.identifierScheme(KBO_SCHEME),
                    AttestationType.PRESENT)));

    @Override
    public boolean supports(String intakeCountry) {
        return BE.equals(intakeCountry);
    }

    @Override
    public Set<AttestationDeclaration> declarationsFor(String evidenceType) {
        return DECLARATIONS.getOrDefault(evidenceType, Set.of());
    }
}
