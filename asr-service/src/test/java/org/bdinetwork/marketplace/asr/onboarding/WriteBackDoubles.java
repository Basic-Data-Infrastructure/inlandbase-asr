package org.bdinetwork.marketplace.asr.onboarding;

import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.RegisterExtracts;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.onboarding.EvidenceWriter;
import org.bdinetwork.asr.onboarding.OnboardingRequestWriter;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;

/// Lightweight recording test doubles for the core write seams the relocated marketplace atoms inject since COMP-308,
/// shared by the atom unit tests (in sibling `kvk`/`kbo`/`vies` subpackages, hence public). They record what each atom's
/// `write` did without touching a database — the atom tests assert the recorded intent rather than a persisted row.
public final class WriteBackDoubles {

    private WriteBackDoubles() {
        // Static holder for the shared doubles.
    }

    /// Records each `writeIdentifier` call and resolves `require` against the request the atom is enriching — never
    /// touching the real [org.bdinetwork.asr.attribute.EvidenceService] (its constructor collaborators are unused).
    public static final class RecordingRequestWriter extends OnboardingRequestWriter {

        public final List<Written> written = new ArrayList<>();

        @SuppressWarnings("NullAway") // base collaborators are never reached — every consuming method is overridden here
        public RecordingRequestWriter() {
            super(null, null, null);
        }

        @Override
        public void writeIdentifier(
                OnboardingRequest request,
                IdentifierUri identifier,
                IdentifierUri source,
                String evidenceType,
                @Nullable String note) {
            written.add(new Written(identifier, source, evidenceType, note));
        }

        @Override
        public AttributeWithEvidence require(OnboardingRequest request, IdentifierUri on) {
            return request.legalEntityIdentifiersViaJoin().stream()
                    .filter(identifier -> identifier.identifierUri.equals(on)).findFirst()
                    .orElseThrow(() -> new IllegalStateException("Test request does not carry identifier " + on));
        }

        /// One recorded new-fact write.
        public record Written(
                IdentifierUri identifier,
                IdentifierUri source,
                String evidenceType,
                @Nullable String note) {
        }
    }

    /// Records each appended Evidence and returns a fresh base row so a caller can hang a satellite off it.
    public static final class RecordingEvidenceWriter implements EvidenceWriter {

        public final List<NewEvidence> appended = new ArrayList<>();

        @Override
        public Evidence appendEvidence(OnboardingRequest request, AttributeWithEvidence on, NewEvidence evidence) {
            appended.add(evidence);
            return new Evidence();
        }
    }

    /// Records each register-extract archival (base Evidence + facts).
    public static final class RecordingRegisterExtracts implements RegisterExtracts {

        public final List<RegisterFacts> recorded = new ArrayList<>();

        @Override
        public void record(Evidence evidence, RegisterFacts facts) {
            recorded.add(facts);
        }

        @Override
        public java.util.Optional<RegisterView> extractOf(java.util.UUID evidenceId) {
            return java.util.Optional.empty();
        }
    }
}
