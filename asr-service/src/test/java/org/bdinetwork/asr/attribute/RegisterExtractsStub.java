package org.bdinetwork.asr.attribute;

import java.util.Optional;
import java.util.UUID;

import org.bdinetwork.asr.attribute.RegisterExtracts.RegisterView;
import org.bdinetwork.asr.attribute.entity.Evidence;

/// Test fixture: a read-only [RegisterExtracts] store for tests that need one but not the register answer a check
/// reads. Writing throws — checks never write.
public final class RegisterExtractsStub {

    private RegisterExtractsStub() {
    }

    /// Returns a store holding no register answer.
    public static RegisterExtracts noExtract() {
        return new RegisterExtracts() {

            @Override
            public void record(Evidence evidence, RegisterFacts facts) {
                throw new UnsupportedOperationException("checks never write");
            }

            @Override
            public Optional<RegisterView> extractOf(UUID evidenceId) {
                return Optional.empty();
            }
        };
    }
}
