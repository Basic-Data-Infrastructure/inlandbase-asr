package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationSupport;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.RegisterExtracts;
import org.bdinetwork.asr.attribute.RegisterExtracts.RegisterView;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.AttestationRead;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.jspecify.annotations.Nullable;

/// An in-memory request whose identifiers carry register-extract and VIES evidence the way the enrichment steps record
/// it: a `RegisterExtract` attesting its register identifier [AttestationType#PRESENT] and [AttestationType#ACTIVE], a
/// `VatValidation` attesting its VAT identifier [AttestationType#ACTIVE]. Its [#extracts()] store returns the register
/// answer recorded with each extract.
public final class RegisterAttestationFixture {

    public static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    public static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    public static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    /// A positive register answer whose official name is `Enrich Now Probe B.V.`, open-ended.
    public static final RegisterView FOUND = new RegisterView("Enrich Now Probe B.V.", "Kade 5, 1111AA Testdorp", null);

    /// The register answer for an entry the register did not find.
    public static final RegisterView NOT_FOUND = new RegisterView(false, null, null, null, java.util.List.of());

    public final OnboardingRequest request;
    private final Map<Evidence, RegisterView> answers = new IdentityHashMap<>();

    public RegisterAttestationFixture() {
        this(new OnboardingRequest());
    }

    public RegisterAttestationFixture(OnboardingRequest request) {
        this.request = request;
    }

    /// Adds an identifier under `scheme` to the request.
    public LegalEntityIdentifier identifier(SchemeUri scheme, String value) {
        var identifier = new LegalEntityIdentifier();
        identifier.id = UUID.randomUUID();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        request.addIdentifier(identifier);
        return identifier;
    }

    /// Adds a KvK identifier to the request.
    public LegalEntityIdentifier kvk() {
        return identifier(KVK, "12345678");
    }

    /// Records a live register extract on `identifier` at `status`, the register having answered `answer`.
    public Recorded registerExtract(LegalEntityIdentifier identifier, Evidence.Status status, RegisterView answer) {
        return registerExtract(identifier, status, answer, Instant.now(), null, false);
    }

    /// Records a register extract that is live only when neither `supersededAt` nor `deleted` is set.
    public Recorded registerExtract(
            LegalEntityIdentifier identifier,
            Evidence.Status status,
            RegisterView answer,
            Instant createdAt,
            @Nullable Instant supersededAt,
            boolean deleted) {
        var evidence = evidence(EvidenceTypes.REGISTER_EXTRACT, status, createdAt, null);
        evidence.supersededAt = supersededAt;
        evidence.deleted = deleted;
        identifier.addEvidence(evidence, Set.of(AttestationType.PRESENT, AttestationType.ACTIVE));
        answers.put(evidence, answer);
        return new Recorded(evidence, read(identifier, evidence, AttestationType.PRESENT),
                read(identifier, evidence, AttestationType.ACTIVE));
    }

    /// Records a live register extract the applicant uploaded on `identifier` at `status`, created at `createdAt`,
    /// returning its `present` read.
    public AttestationRead uploadedRegisterExtract(
            LegalEntityIdentifier identifier,
            Evidence.Status status,
            Instant createdAt) {
        var evidence = evidence(DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT, status, createdAt, null);
        evidence.source = Evidence.Source.ByParticipant;
        identifier.addEvidence(evidence, Set.of(AttestationType.PRESENT));
        return read(identifier, evidence, AttestationType.PRESENT);
    }

    /// Records a live VIES verdict on `vat` at `status`, with `reason` as the enricher writes it, returning its read.
    public AttestationRead vatValidation(LegalEntityIdentifier vat, Evidence.Status status, @Nullable String reason) {
        return vatValidation(vat, status, reason, Instant.now());
    }

    /// Records a live VIES verdict created at `createdAt`.
    public AttestationRead vatValidation(
            LegalEntityIdentifier vat,
            Evidence.Status status,
            @Nullable String reason,
            Instant createdAt) {
        return vatValidation(vat, status, reason, createdAt, null, false);
    }

    /// Records a VIES verdict that is live only when neither `supersededAt` nor `deleted` is set.
    public AttestationRead vatValidation(
            LegalEntityIdentifier vat,
            Evidence.Status status,
            @Nullable String reason,
            Instant createdAt,
            @Nullable Instant supersededAt,
            boolean deleted) {
        var evidence = evidence(EvidenceTypes.VAT_VALIDATION, status, createdAt, reason);
        evidence.supersededAt = supersededAt;
        evidence.deleted = deleted;
        vat.addEvidence(evidence, Set.of(AttestationType.ACTIVE));
        return read(vat, evidence, AttestationType.ACTIVE);
    }

    /// Returns a read-only register-extract store answering with what [#registerExtract] recorded.
    public RegisterExtracts extracts() {
        return new RegisterExtracts() {

            @Override
            public void record(Evidence evidence, RegisterFacts facts) {
                throw new UnsupportedOperationException("checks never write");
            }

            @Override
            public Optional<RegisterView> extractOf(UUID evidenceId) {
                return answers.entrySet().stream().filter(answer -> evidenceId.equals(answer.getKey().id))
                        .map(Map.Entry::getValue).findFirst();
            }
        };
    }

    private static Evidence evidence(String type, Evidence.Status status, Instant createdAt, @Nullable String reason) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = type;
        evidence.validationStatus = status;
        evidence.source = Evidence.Source.Automatic;
        evidence.createdAt = createdAt;
        evidence.reason = reason;
        return evidence;
    }

    private static AttestationRead read(LegalEntityIdentifier identifier, Evidence evidence, String attestationType) {
        var attestation = identifier.getAttestations().stream()
                .filter(candidate -> candidate.evidence == evidence
                        && attestationType.equals(candidate.attestationType))
                .findFirst().orElseThrow();
        attestation.id = UUID.randomUUID();
        return AttestationRead.of(attestation, AttestationSupport.of(evidence.validationStatus));
    }

    /// The reads a register extract offers a check: its `present` and its `active` attestation.
    public record Recorded(Evidence evidence, AttestationRead present, AttestationRead active) {
    }
}
