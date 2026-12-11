package nl.ctn.asr.onboarding;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;

import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.common.RequestorActor;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportInvalidWorkbookException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportMissingFileException;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.enums.SchemaType;
import org.eclipse.microprofile.openapi.annotations.media.Content;
import org.eclipse.microprofile.openapi.annotations.media.ExampleObject;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.responses.APIResponse;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.jboss.resteasy.reactive.RestForm;
import org.jboss.resteasy.reactive.multipart.FileUpload;

import io.quarkus.security.identity.SecurityIdentity;
import io.smallrye.common.annotation.RunOnVirtualThread;
import nl.ctn.asr.onboarding.dto.ImportAcceptedResp;

/// The admin endpoints for spreadsheet bulk import: download the template workbook, upload a filled one. Both are
/// association-admin only.
///
/// @apiNote The CTN column layout and the BRIS/EUID court mapping are association-specific, so this resource lives under
///          `nl.ctn` and reaches the country-agnostic core intake through [BulkImportService].
@Path("/v1/onboarding-requests")
@Produces(MediaType.APPLICATION_JSON)
@RunOnVirtualThread
@Tag(name = "Onboarding Requests", description = "Association back-office reads of onboarding requests.")
public class BulkImportResource {

    /// OOXML `.xlsx` media type, the workbook format both the import parser and the served template speak.
    private static final String XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private static final String ACCEPTED_EXAMPLE = """
            {
              "taskId": "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f",
              "total": 2
            }""";

    private final BulkImportService bulkImport;
    private final SecurityIdentity identity;

    BulkImportResource(BulkImportService bulkImport, SecurityIdentity identity) {
        this.bulkImport = bulkImport;
        this.identity = identity;
    }

    /// Serves the bulk-import template workbook.
    ///
    /// @return 200 with the template workbook as an `.xlsx` attachment
    /// @apiNote The workbook is generated in-process from [ImportTemplate]'s column definition, which
    ///          [BulkImportService]'s parser matches against, so template and parser change together in one artifact.
    @GET
    @Path("import/template")
    @RolesAllowed(Roles.ASSOCIATION_ADMIN)
    @Produces(XLSX_MEDIA_TYPE)
    @Operation(summary = "Download the bulk-import template spreadsheet (admin)", description = """
            Serves the .xlsx template whose columns the bulk-import parser expects. The template is
            generated inside the application from the same column definition the parser matches
            against, so it carries exactly what an upload must contain. Fill it in and POST it to
            /v1/onboarding-requests/import.""")
    @APIResponse(responseCode = "200", description = "The bulk-import template workbook.", content = @Content(mediaType = XLSX_MEDIA_TYPE, schema = @Schema(type = SchemaType.STRING, format = "binary")))
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = "Authenticated caller lacks the association-admin role.")
    public Response importTemplate() {
        return Response.ok(ImportTemplate.xlsxBytes()).type(XLSX_MEDIA_TYPE)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + ImportTemplate.FILENAME + "\"")
                .build();
    }

    /// Bulk-imports onboarding requests from an uploaded `.xlsx` spreadsheet, all-or-nothing against the intake-grade
    /// gate. Every data row is parsed and checked server-side on the request. A file that passes is committed as a
    /// Background Task (TDR-CORE-0085). That task creates every row in one transaction, or none. Each created request
    /// has `createdBy` stamped from the importing admin's `sub`.
    ///
    /// @return 202 with the task's id and the number of rows it commits
    /// @apiNote A row that fails the gate — row mapping, Bean Validation, the participant-exists rule — makes the whole
    ///          upload one 400 RFC 9457 problem detail whose `errors[]` carry `field` as `row[N].<apiField>` and, where
    ///          the error maps to a sheet column, that template heading as `column`. A participant-exists conflict is
    ///          one such row error rather than a 409. A whole-file failure, such as a non-`.xlsx` file, an unreadable
    ///          workbook, a missing required column or a row count over the configured cap, is a plain 400. An upload
    ///          over the configured byte cap is rejected before any parsing as 413. None of these starts a task.
    @POST
    @Path("import")
    @RolesAllowed(Roles.ASSOCIATION_ADMIN)
    @Consumes(MediaType.MULTIPART_FORM_DATA)
    @RunOnVirtualThread
    @Operation(summary = "Bulk-import onboarding requests from an .xlsx spreadsheet (admin)", description = """
            Parses the uploaded .xlsx server-side and checks every data row against the intake-grade
            gate (row mapping, Bean Validation, participant-exists rule; the Onboarding Evaluator is
            not consulted). All-or-nothing: any invalid row rejects the whole upload as one 400 whose
            errors[] carry field row[N].<apiField> and the template heading as column, with nothing
            persisted; a participant-exists conflict is one such row error rather than a 409. A fully
            valid file is 202 {taskId, total}: its rows are committed by a BULK_IMPORT Background Task,
            whose outcome GET /v1/background-tasks reports — bulkImport.succeeded with {created,
            warnings[]} where warnings[] carries the rows that duplicate an open request,
            bulkImport.rowsRejected with {errors[]} when a row fails the gate again at commit,
            bulkImport.identityServiceUnavailable, or backgroundTask.failed. A failed commit persists
            nothing. A missing file part, a non-.xlsx file, an unreadable workbook, or a missing required
            column gets a 400 problem with its own code. Each row's identifier comes from the first of its
            KvK, KBO or Registernummer columns that is filled, which also sets the intake country (NL, BE or DE). An
            upload over the configured row-count or byte-size cap is rejected before parsing, with nothing
            persisted: a row-count breach is a plain 400, a byte-size breach is 413. No rejected upload
            starts a task.""")
    @APIResponse(responseCode = "202", description = "Every row passed the checks; a Background Task commits them.", content = @Content(schema = @Schema(implementation = ImportAcceptedResp.class), examples = @ExampleObject(value = ACCEPTED_EXAMPLE)))
    @APIResponse(responseCode = "400", description = "A row failed the intake-grade gate (errors[] carry field row[N].<apiField> and the template heading as column), the row count exceeded the configured cap, or another whole-file failure; nothing persisted, no task started.")
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = "Authenticated caller lacks the association-admin role.")
    @APIResponse(responseCode = "413", description = "The upload exceeds the configured maximum size; nothing persisted, nothing parsed, no task started.")
    @APIResponse(responseCode = "503", description = "Keycloak is unreachable for account provisioning; nothing persisted, no task started.")
    public Response importSpreadsheet(@RestForm("file") FileUpload file) {
        if (file == null) {
            throw new BulkImportMissingFileException("Missing required 'file' part");
        }
        try (InputStream xlsx = Files.newInputStream(file.uploadedFile())) {
            var accepted = bulkImport.importWorkbook(xlsx, file.fileName(), RequestorActor.of(identity).sub());
            return Response.accepted(accepted).build();
        } catch (IOException e) {
            throw new BulkImportInvalidWorkbookException("Could not read the uploaded file", e);
        }
    }

}
