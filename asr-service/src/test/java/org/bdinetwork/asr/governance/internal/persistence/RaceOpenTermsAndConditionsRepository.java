package org.bdinetwork.asr.governance.internal.persistence;

/// A `QuarkusMock`-installable repository that always reports no existing (version, locale) row; every other method is
/// the real Panache one. It stands in for the window a real second uploader would open: both racing calls read the
/// pre-check as clear, so [TermsAndConditionsServiceDuplicateUploadTest] can drive the flush-time constraint-violation
/// path deterministically instead of racing real threads against Postgres timing.
public class RaceOpenTermsAndConditionsRepository extends TermsAndConditionsRepository {

    @Override
    public boolean existsByVersionAndLocale(String version, String locale) {
        return false;
    }
}
