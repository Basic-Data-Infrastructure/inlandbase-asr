package org.bdinetwork.asr.onboarding.internal;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttestationTypeResolver;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceAudience;
import org.bdinetwork.asr.attribute.EvidenceLifecycleAction;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue.AttestationDeclaration;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.ReachedAttributes;
import org.bdinetwork.asr.attribute.dto.EvidenceDetailsResp;
import org.bdinetwork.asr.attribute.dto.EvidenceResp;
import org.bdinetwork.asr.attribute.entity.Attestation;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.document.CallerContext;
import org.bdinetwork.asr.document.RetrievedDocument;
import org.bdinetwork.asr.governance.entity.TermsAndConditionsSignature;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain POJO unit test of the degraded [PlainEvidenceWriter] (ADR-00030, re-typed by COMP-291): since the B3
/// write-guard left it (now [VerifiedIdentifierWriteGuardStep]) and the identifier attach/overwrite path moved to the
/// new-fact writer ([org.bdinetwork.asr.onboarding.OnboardingRequestWriter], tested in `OnboardingRequestWriterTest`),
/// the writer's only job is the append-only Evidence path over the generic [AttributeWithEvidence] seam: append
/// `Automatic` Evidence onto an attribute already present and return the created row so a caller can hang a satellite on
/// it. No blocking, no reporting, no request navigation.
class PlainEvidenceWriterTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");

    /// Resolves `present` for a `RegisterExtract` on an NL request, the one combination these tests record.
    private static final AttestationTypeResolver PRESENT_IN_NL = new AttestationTypeResolver() {
        @Override
        public Set<AttestationDeclaration> declarationsFor(String evidenceType, @Nullable String intakeCountry) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Set<String> attestationTypes(
                String evidenceType,
                @Nullable String intakeCountry,
                LegalEntityIdentifier identifier) {
            assertThat(evidenceType).isEqualTo(EvidenceTypes.REGISTER_EXTRACT);
            assertThat(intakeCountry).isEqualTo("NL");
            return Set.of(AttestationType.PRESENT);
        }

        @Override
        public Set<String> attestationTypes(
                String evidenceType,
                @Nullable String intakeCountry,
                OnboardingDecisionAttribute attribute) {
            throw new UnsupportedOperationException();
        }
    };

    private final RecordingEvidenceService evidenceService = new RecordingEvidenceService();

    /// The append-only path: `appendEvidence` lands Automatic Evidence on the attribute it is handed and hands back the
    /// created row. The attribute arrives as the generic [AttributeWithEvidence] the enricher resolved.
    @Test
    void appendEvidence_landsAutomaticEvidenceOnTargetAndReturnsRow() {
        var target = identifier(KVK, "68750110");
        var request = new OnboardingRequest();
        request.intakeCountry = "NL";

        var evidence = new PlainEvidenceWriter(evidenceService, PRESENT_IN_NL).appendEvidence(request, target,
                new NewEvidence(EvidenceTypes.REGISTER_EXTRACT, Evidence.Source.Automatic, Evidence.Status.Approved,
                        null));

        assertThat(evidence).isNotNull();
        assertThat(evidenceService.recorded).singleElement()
                .matches(call -> call.identifier == target
                        && EvidenceTypes.REGISTER_EXTRACT.equals(call.newEvidence.type())
                        && call.newEvidence.source() == Evidence.Source.Automatic
                        && call.attestationTypes.equals(Set.of(AttestationType.PRESENT)));
    }

    /// Fail-fast contract: the underlying evidence seam records against a `LegalEntityIdentifier`, so a non-identifier
    /// [AttributeWithEvidence] is a programming error the writer rejects rather than silently dropping the evidence.
    @Test
    void appendEvidence_nonIdentifierAttribute_throws() {
        AttributeWithEvidence notAnIdentifier = new AttributeWithEvidence() {
            private final UUID id = UUID.randomUUID();

            @Override
            public void addEvidence(Evidence evidence, Collection<String> attestationTypes) {
            }

            @Override
            public void removeEvidence(Evidence evidence) {
            }

            @Override
            public void removeAttestation(Attestation attestation) {
            }

            @Override
            public List<Evidence> getEvidences() {
                return List.of();
            }

            @Override
            public List<Attestation> getAttestations() {
                return List.of();
            }

            @Override
            public UUID getId() {
                return id;
            }

            @Override
            public Status getValidationStatus() {
                return Status.Pending;
            }

            @Override
            public void setValidationStatus(Status status) {
            }
        };

        assertThatThrownBy(
                () -> new PlainEvidenceWriter(evidenceService, PRESENT_IN_NL).appendEvidence(new OnboardingRequest(),
                        notAnIdentifier, new NewEvidence(EvidenceTypes.REGISTER_EXTRACT, Evidence.Source.Automatic,
                                Evidence.Status.Approved, null)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static LegalEntityIdentifier identifier(SchemeUri scheme, String value) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        return identifier;
    }

    /// Captures every [EvidenceService#record] call and — like the real seam — links the created Evidence to the
    /// identifier. All other seam methods are unused by the writer.
    private static final class RecordingEvidenceService implements EvidenceService {

        private record Recorded(
                LegalEntityIdentifier identifier,
                NewEvidence newEvidence,
                Collection<String> attestationTypes) {
        }

        private final List<Recorded> recorded = new ArrayList<>();

        @Override
        public Evidence record(
                LegalEntityIdentifier identifier,
                NewEvidence newEvidence,
                Collection<String> attestationTypes) {
            recorded.add(new Recorded(identifier, newEvidence, attestationTypes));
            var evidence = new Evidence();
            evidence.source = newEvidence.source();
            evidence.validationStatus = newEvidence.validationStatus();
            evidence.type = newEvidence.type();
            identifier.addEvidence(evidence, attestationTypes);
            return evidence;
        }

        @Override
        public void link(
                LegalEntityIdentifier identifier,
                Evidence evidence,
                Collection<String> attestationTypes) {
            identifier.addEvidence(evidence, attestationTypes);
        }

        @Override
        public List<EvidenceResp> listEvidence(LegalEntityIdentifier identifier, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public EvidenceResp toEvidenceResp(Evidence evidence, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Map<String, Object> detailsOf(UUID evidenceId, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void changeStatus(UUID evidenceId, Evidence.Status target, @Nullable String reason, String actor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void removeAttestation(ReachedAttributes reached, UUID evidenceId, UUID attestationId, Actor actor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void transition(
                ReachedAttributes reached,
                UUID evidenceId,
                EvidenceLifecycleAction action,
                String reason,
                Actor actor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public @Nullable EvidenceDetailsResp evidenceDetailsFor(
                Collection<LegalEntityIdentifier> identifiers,
                EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Map<UUID, EvidenceDetailsResp> latestControlEvidence(
                Map<UUID, ? extends Collection<LegalEntityIdentifier>> identifiersByRequestId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Evidence record(
                OnboardingDecisionAttribute attribute,
                NewEvidence newEvidence,
                Collection<String> attestationTypes) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void linkSignature(Evidence evidence, TermsAndConditionsSignature signature) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void linkDocument(Evidence evidence, UUID documentId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<EvidenceResp> listEvidence(OnboardingDecisionAttribute signed, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Map<UUID, Set<UUID>> evidenceIdsByDocument(Collection<UUID> evidenceIds) {
            throw new UnsupportedOperationException();
        }

        @Override
        public RetrievedDocument downloadDocument(
                OnboardingDecisionAttribute signed,
                UUID evidenceId,
                CallerContext caller) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Optional<Evidence> findAmongIdentifiers(Collection<LegalEntityIdentifier> identifiers, UUID evidenceId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean belongsToAny(
                Collection<LegalEntityIdentifier> identifiers,
                Collection<OnboardingDecisionAttribute> decisionAttributes,
                UUID evidenceId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Optional<Evidence> replaceableDocumentEvidence(LegalEntityIdentifier identifier, String evidenceType) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void supersede(Evidence predecessor, Evidence successor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void auditUpload(
                Evidence evidence,
                UUID documentId,
                String fileName,
                @Nullable Evidence superseded,
                Actor actor) {
            throw new UnsupportedOperationException();
        }
    }
}
