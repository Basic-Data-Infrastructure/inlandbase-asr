package org.bdinetwork.marketplace.asr.checks;

import java.lang.reflect.Proxy;
import java.time.Instant;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;

/// Test fixture: an in-memory request whose KvK identifier carries the signing-authority evidence the way the writers
/// record it — an `EHerkenning` and a `Mandate` attesting [AttestationType#SIGNATORY] — plus the admin judgement
/// attribute a path or the composition reads. Its [#evidenceService()] reports each eHerkenning evidence's `represents`
/// detail the way the details provider does.
public final class SignatoryAttestationFixture {

    private final Map<Evidence, Boolean> represents = new IdentityHashMap<>();

    public final OnboardingRequest request;

    /// Creates a fixture over a new request holding one KvK identifier.
    public SignatoryAttestationFixture() {
        this(new OnboardingRequest());
        var kvk = new LegalEntityIdentifier();
        kvk.id = UUID.randomUUID();
        kvk.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "12345678");
        request.addIdentifier(kvk);
    }

    /// Creates a fixture recording its evidence on the first identifier `request` holds, which a caller must have added
    /// by the time the first evidence is recorded.
    public SignatoryAttestationFixture(OnboardingRequest request) {
        this.request = request;
    }

    /// Returns the composition check over the eHerkenning and mandate paths, reading this fixture's evidence.
    public TermsSignatoryAuthorizedCompositionCheck composition() {
        return new TermsSignatoryAuthorizedCompositionCheck(eherkenningPath(),
                new TermsSignatoryAuthorizedMandateCheck());
    }

    /// Returns the eHerkenning path check, reading this fixture's evidence.
    public TermsSignatoryAuthorizedEherkenningCheck eherkenningPath() {
        return new TermsSignatoryAuthorizedEherkenningCheck(evidenceService());
    }

    /// Returns the composition check for a test that carries no signing-authority evidence at all.
    public static TermsSignatoryAuthorizedCompositionCheck compositionWithoutEvidence() {
        return new SignatoryAttestationFixture().composition();
    }

    /// Records an eHerkenning evidence at `status` whose Machtigingenregister answer is `represents`.
    public Evidence eherkenning(Evidence.Status status, boolean represents) {
        var evidence = evidence(EHerkenningEvidenceTypes.EVIDENCE_TYPE, status);
        this.represents.put(evidence, represents);
        return evidence;
    }

    /// Records an eHerkenning evidence at `status` created at `createdAt`, so a test orders two rounds explicitly.
    public Evidence eherkenning(Evidence.Status status, boolean represents, Instant createdAt) {
        var evidence = eherkenning(status, represents);
        evidence.createdAt = createdAt;
        return evidence;
    }

    /// Records a mandate document evidence at `status`.
    public Evidence mandate(Evidence.Status status) {
        return evidence(DocumentEvidenceTypes.EVIDENCE_TYPE, status);
    }

    /// Records an uploaded register extract, which attests presence only and is no mandate.
    public Evidence registerExtractDocument(Evidence.Status status) {
        return evidence(DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT, status);
    }

    /// Records the admin's judgement on `checkId` at `verdict`.
    public Evidence judgement(String checkId, Evidence.Status verdict) {
        var attribute = new OnboardingDecisionAttribute();
        attribute.id = UUID.randomUUID();
        attribute.type = checkId;
        attribute.judgement = true;
        request.addDecisionAttribute(attribute);
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.source = Evidence.Source.ByAdmin;
        evidence.validationStatus = verdict;
        evidence.createdAt = Instant.now();
        attribute.addEvidence(evidence, Set.of(AttestationType.JUDGED));
        attribute.getAttestations().getLast().id = UUID.randomUUID();
        return evidence;
    }

    /// Returns an [EvidenceService] that answers only `detailsOf`, with the `represents` detail recorded here.
    public EvidenceService evidenceService() {
        return (EvidenceService) Proxy.newProxyInstance(EvidenceService.class.getClassLoader(),
                new Class<?>[] { EvidenceService.class }, (proxy, method, args) -> {
                    if (!method.getName().equals("detailsOf")) {
                        throw new UnsupportedOperationException(method.getName());
                    }
                    var evidenceId = (UUID) args[0];
                    return represents.entrySet().stream().filter(entry -> evidenceId.equals(entry.getKey().id))
                            .<Map<String, Object>>map(entry -> Map.of("represents", entry.getValue())).findFirst()
                            .orElse(Map.of());
                });
    }

    private Evidence evidence(String type, Evidence.Status status) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = type;
        evidence.validationStatus = status;
        evidence.source = Evidence.Source.Automatic;
        evidence.createdAt = Instant.now();
        var attested = DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT.equals(type) ? AttestationType.PRESENT
                : AttestationType.SIGNATORY;
        var identifier = request.legalEntityIdentifiersViaJoin().iterator().next();
        identifier.addEvidence(evidence, Set.of(attested));
        identifier.getAttestations().getLast().id = UUID.randomUUID();
        return evidence;
    }
}
