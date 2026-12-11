package org.bdinetwork.asr.error;

import java.net.URI;
import java.util.List;

import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response.Status;

import org.bdinetwork.asr.error.rest.GlobalExceptionMapper;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportHeaderMismatchException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportMultipleSheetsException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportRowTooWideException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportTooManyRowsException;
import org.bdinetwork.asr.onboarding.exceptions.BulkImportUploadTooLargeException;
import org.bdinetwork.asr.onboarding.exceptions.DuplicateOnboardingRequestException;
import org.bdinetwork.asr.onboarding.exceptions.EnrichmentIncompleteException;
import org.bdinetwork.asr.onboarding.exceptions.MarkerAlreadyAppliedException;
import org.bdinetwork.asr.onboarding.exceptions.MarkerNotApplicableException;
import org.jboss.resteasy.reactive.ClientWebApplicationException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the two marker-verb mapper methods (COMP-479): each emits 409 with a distinct `type` URN and a real title,
/// while every other mapper method keeps the shared `about:blank` / reason-phrase title. The risk under test is blast
/// radius on the shared private `problem()` helper — a change there could silently retitle every other 409.
class GlobalExceptionMapperTest {

    private final GlobalExceptionMapper mapper = new GlobalExceptionMapper();

    @Test
    void onMarkerAlreadyApplied_emits409WithDedicatedTypeAndTitle() {
        var response = mapper
                .onProblem(new MarkerAlreadyAppliedException("This request is already archived."));

        assertThat(response.getStatus()).isEqualTo(Status.CONFLICT.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:marker-already-applied"));
        assertThat(body.title()).isEqualTo("Marker already applied");
        assertThat(body.detail()).isEqualTo("This request is already archived.");
    }

    @Test
    void onMarkerNotApplicable_emits409WithDedicatedTypeAndTitle() {
        var response = mapper
                .onProblem(new MarkerNotApplicableException(
                        "An onboarding request may only be archived once it reaches a terminal status, not while DRAFT."));

        assertThat(response.getStatus()).isEqualTo(Status.CONFLICT.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:marker-not-applicable"));
        assertThat(body.title()).isEqualTo("Marker not applicable");
    }

    /// Pins that `onDuplicate` now also uses a dedicated URN for generic i18n keying (TDR-CORE-0045).
    @Test
    void onDuplicate_emitsDedicatedTypeAndTitle() {
        var response = mapper.onProblem(new DuplicateOnboardingRequestException("Already open."));

        assertThat(response.getStatus()).isEqualTo(Status.CONFLICT.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:duplicate-request"));
        assertThat(body.title()).isEqualTo("Duplicate request");
    }

    @Test
    void onEnrichmentIncomplete_emitsDedicatedTypeAndTitle() {
        var response = mapper.onProblem(new EnrichmentIncompleteException("msg", List.of()));

        assertThat(response.getStatus()).isEqualTo(Status.CONFLICT.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:enrichment-incomplete"));
        assertThat(body.title()).isEqualTo("Enrichment incomplete");
    }

    @Test
    void onApprovalBlocked_emitsDedicatedTypeAndTitle() {
        var response = mapper.onProblem(new ApprovalBlockedException("msg", List.of()));

        assertThat(response.getStatus()).isEqualTo(Status.CONFLICT.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:approval-blocked"));
        assertThat(body.title()).isEqualTo("Approval blocked");
    }

    @ParameterizedTest
    @ValueSource(ints = { 401, 403 })
    void onThrowable_clientCallRefusedWith401or403_isBadGateway(int upstreamStatus) {
        var failure = new ClientWebApplicationException(upstreamStatus);

        var response = mapper.onThrowable(failure);

        assertThat(response.getStatus()).isEqualTo(Status.BAD_GATEWAY.getStatusCode());
    }

    @ParameterizedTest
    @ValueSource(ints = { 401, 403, 404 })
    void onThrowable_serverSideWebApplicationException_keepsItsStatus(int status) {
        var response = mapper.onThrowable(new WebApplicationException(status));

        assertThat(response.getStatus()).isEqualTo(status);
    }

    @Test
    void onBulkImportRowTooWide_emitsDedicatedTypeTitleAndParameters() {
        var response = mapper
                .onProblem(new BulkImportRowTooWideException(4, 16, "Row 4 carries a value in column 16."));

        assertThat(response.getStatus()).isEqualTo(Status.BAD_REQUEST.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:bulk-import-row-too-wide"));
        assertThat(body.title()).isEqualTo("Validation failed");
        assertThat(body.detail()).isEqualTo("Row 4 carries a value in column 16.");
        assertThat(body.parameters()).containsEntry("row", 4).containsEntry("column", 16);
    }

    @Test
    void onBulkImportTooManyRows_emitsDedicatedTypeTitleAndParameters() {
        var response = mapper.onProblem(new BulkImportTooManyRowsException(1001, 1000, "Too many rows"));

        assertThat(response.getStatus()).isEqualTo(Status.BAD_REQUEST.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:bulk-import-too-many-rows"));
        assertThat(body.title()).isEqualTo("Validation failed");
        assertThat(body.parameters()).containsEntry("rows", 1001).containsEntry("maxRows", 1000);
    }

    @Test
    void onBulkImportMultipleSheets_emitsDedicatedTypeTitleAndParameters() {
        var response = mapper.onProblem(new BulkImportMultipleSheetsException(2, "Multiple sheets"));

        assertThat(response.getStatus()).isEqualTo(Status.BAD_REQUEST.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:bulk-import-multiple-sheets"));
        assertThat(body.title()).isEqualTo("Validation failed");
        assertThat(body.parameters()).containsEntry("sheets", 2);
    }

    @Test
    void onBulkImportUploadTooLarge_emitsDedicatedTypeTitleAndParameters() {
        var response = mapper.onProblem(new BulkImportUploadTooLargeException(5242880, "Upload too large"));

        assertThat(response.getStatus()).isEqualTo(Status.REQUEST_ENTITY_TOO_LARGE.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:bulk-import-upload-too-large"));
        assertThat(body.title()).isEqualTo("Payload Too Large");
        assertThat(body.parameters()).containsEntry("maxBytes", 5242880L);
    }

    @Test
    void onBulkImportHeaderMismatch_emitsDedicatedTypeTitleAndParameters() {
        var response = mapper
                .onProblem(new BulkImportHeaderMismatchException(List.of("Naam", "KVK"), "Header mismatch"));

        assertThat(response.getStatus()).isEqualTo(Status.BAD_REQUEST.getStatusCode());
        var body = response.getEntity();
        assertThat(body.type()).isEqualTo(URI.create("urn:asr:problem:bulk-import-header-mismatch"));
        assertThat(body.title()).isEqualTo("Validation failed");
        assertThat(body.parameters()).containsEntry("expectedHeaders", List.of("Naam", "KVK"));
    }
}
