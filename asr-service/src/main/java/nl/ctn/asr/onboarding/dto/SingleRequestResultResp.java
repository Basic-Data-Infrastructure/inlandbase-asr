package nl.ctn.asr.onboarding.dto;

import java.util.UUID;

import org.jspecify.annotations.Nullable;

/// The result of an admin creating one onboarding request on an applicant's behalf: the created request's id, and the
/// duplicate-open-request warning when the soft guard fired.
///
/// @param id      the created onboarding request's id
/// @param warning the duplicate-open-request warning, null when none fired
public record SingleRequestResultResp(UUID id, @Nullable RequestWarningResp warning) {
}
