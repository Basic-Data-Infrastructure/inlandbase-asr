package org.bdinetwork.asr.fixture.consumer;

import org.bdinetwork.asr.fixture.samplemod.internal.HiddenType;

/// Negative-test fixture: resides outside `samplemod` yet holds a field typed to its hidden `internal` type. This is a
/// type reference, not a call — exactly the kind of breach `dependOnClassesThat` catches but `accessClassesThat` would
/// miss. Feeding this class to the seam rule must produce a violation.
public class SeamBreaker {

    @SuppressWarnings("unused")
    private HiddenType hidden;
}
