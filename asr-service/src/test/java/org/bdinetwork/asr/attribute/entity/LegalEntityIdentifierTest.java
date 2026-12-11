package org.bdinetwork.asr.attribute.entity;

import java.util.List;
import java.util.Set;

import org.bdinetwork.asr.attribute.AttestationType;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LegalEntityIdentifierTest {

    @Test
    void getEvidencesReturnsImmutableCopy() {
        LegalEntityIdentifier lei = new LegalEntityIdentifier();
        Evidence evidence = new Evidence();
        lei.addEvidence(evidence, Set.of(AttestationType.PRESENT));

        List<Evidence> evidences = lei.getEvidences();
        assertEquals(1, evidences.size());
        assertTrue(evidences.contains(evidence));

        // Attempting to modify the returned list should throw an exception
        assertThrows(UnsupportedOperationException.class, () -> evidences.add(new Evidence()));

        // Modifying the original list through the proper methods should reflect in new calls to getEvidences
        Evidence evidence2 = new Evidence();
        lei.addEvidence(evidence2, Set.of(AttestationType.PRESENT));
        List<Evidence> evidencesUpdated = lei.getEvidences();
        assertEquals(2, evidencesUpdated.size());
        assertTrue(evidencesUpdated.contains(evidence2));

        // getEvidences() returns a copy: the list read before the second addEvidence keeps its one entry.
        assertEquals(1, evidences.size());
    }
}
