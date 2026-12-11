package nl.ctn.asr.onboarding.dto;

import java.util.UUID;

import org.eclipse.microprofile.openapi.annotations.media.Schema;

/// The answer to a bulk-import upload that passed every synchronous check: its commit runs as a Background Task.
///
/// @param taskId the Background Task committing the rows, as `GET /v1/background-tasks` lists it
/// @param total  the number of data rows the task commits
@Schema(requiredProperties = { "taskId", "total" })
public record ImportAcceptedResp(UUID taskId, int total) {
}
