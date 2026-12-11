package org.bdinetwork.marketplace.asr.eherkenning.rest.dto;

import org.jspecify.annotations.Nullable;

/// The payload of the test-only raw-claims step-up completion: the claims a broker round would prove, as the test
/// states them.
///
/// @apiNote The fields carry no `@NotBlank`, so an abandoned or failed round with a blank `kvkNumber` reaches the
///          provider and is classified as the abandoned outcome instead of failing validation with a 400.
/// @param kvkNumber              the proven KvK number (eHerkenning LegalSubjectID); blank or absent on an abandoned
///                               round
/// @param loa                    the assurance class (`loa3` = Substantial, `loa4` = High)
/// @param actingSubjectPseudonym the acting person's per-service-provider pseudonym (not a name)
/// @param represents             the Machtigingenregister representation flag
public record EHerkenningStepUpReq(
        @Nullable String kvkNumber,
        @Nullable String loa,
        @Nullable String actingSubjectPseudonym,
        boolean represents) {
}
