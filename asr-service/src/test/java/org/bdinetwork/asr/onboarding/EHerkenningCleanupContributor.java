package org.bdinetwork.asr.onboarding;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidenceRepository;

/// Clears the eHerkenning evidence rows, which reference evidence the onboarding wipe deletes, so
/// [OnboardingFixtures] (marketplace-free, in Core's test fixtures) can wipe in the CTN assembly too.
@ApplicationScoped
public class EHerkenningCleanupContributor implements CleanupContributor {

    @Inject
    EHerkenningEvidenceRepository eherkenningEvidences;

    @Override
    public void deleteRowsReferencingOnboarding() {
        eherkenningEvidences.deleteAll();
    }
}
