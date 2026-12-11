package nl.ctn.asr.onboarding.be;

import java.util.UUID;

import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Singleton;
import jakarta.validation.Valid;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.common.RequestorActor;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.OnboardingCallback;
import org.bdinetwork.asr.onboarding.OnboardingEditor;
import org.bdinetwork.asr.onboarding.dto.OnboardingCreatedResp;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.media.Content;
import org.eclipse.microprofile.openapi.annotations.media.ExampleObject;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.parameters.Parameter;
import org.eclipse.microprofile.openapi.annotations.parameters.RequestBody;
import org.eclipse.microprofile.openapi.annotations.responses.APIResponse;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;

import io.quarkus.security.identity.SecurityIdentity;
import io.smallrye.common.annotation.RunOnVirtualThread;
import nl.ctn.asr.onboarding.CtnCountryOnboardingProvider;
import nl.ctn.asr.onboarding.be.dto.AnonymousBeIntakeReq;
import nl.ctn.asr.onboarding.be.dto.EditBeOnboardingReq;

/// The CTN onboarding wizard for Belgium: the [OnboardingProvider] the core resolves for a Belgian applicant, and the
/// JAX-RS resource serving the anonymous intake `POST` and the requestor edit `PUT`. Its bodies are Belgium's own
/// [AnonymousBeIntakeReq]/[EditBeOnboardingReq], which mint the KBO/BCE enterprise number into a `urn:iso6523:0208`
/// Identifier URI.
///
/// @apiNote Each country wizard owns its own identifier scheme, so the Belgian format can change without touching the NL
///          or DE siblings. Rate limiting happens at the edge (WAF).
@Singleton // unproxied: the shared base class has no no-args constructor, which a normal scope's client proxy would need
@Path("/v1/onboarding/ctn-be")
@Produces(MediaType.APPLICATION_JSON)
@Tag(name = "CTN Onboarding (BE)", description = "CTN's onboarding wizard for Belgian organisations; anonymous intake, requestor edit.")
public class CtnBeOnboardingProvider extends CtnCountryOnboardingProvider {

    private static final String CREATE_REQUEST_EXAMPLE = """
            {
              "legalName": "Vlaanderen Logistiek BV",
              "enterpriseNumber": "0314.595.873",
              "applicantEmail": "bram@vlaanderen.example",
              "locale": "nl"
            }""";

    private static final String CREATED_RESPONSE_EXAMPLE = """
            {
              "request": {
                "requestId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                "status": "Created",
                "submittedAt": null,
                "legalName": "Vlaanderen Logistiek BV",
                "identifierUri": { "scheme": { "value": "urn:iso6523:0208" }, "value": "0314595873" },
                "identifierLabel": "KBO 0314595873",
                "applicantName": "Bram Voorbeeld",
                "applicantEmail": "bram@vlaanderen.example",
                "intakeCountry": "BE",
                "participantId": null,
                "applicantUserId": "7c2e2b9a-1f3a-4d8e-9a6b-2c0f5e8d1a44"
              },
              "continueUrl": "/my-requests/apply?requestId=3fa85f64-5717-4562-b3fc-2c963f66afa6"
            }""";

    private static final String EDIT_REQUEST_EXAMPLE = """
            {
              "legalName": "Vlaanderen Logistiek BV",
              "enterpriseNumber": "0314.595.873",
              "applicantName": "Bram Gecorrigeerd"
            }""";

    private final SecurityIdentity identity;

    CtnBeOnboardingProvider(OnboardingCallback callback, OnboardingEditor editor, SecurityIdentity identity) {
        super("BE", "/register/be", "/my-requests/apply", callback, editor);
        this.identity = identity;
    }

    /// Submits a new onboarding request through the CTN BE wizard.
    ///
    /// @param request validated BE intake payload
    /// @return 201 with a `Location` header (admin read URL) and a `{request, continueUrl}` confirmation body
    @POST
    @PermitAll
    @Consumes(MediaType.APPLICATION_JSON)
    @RunOnVirtualThread
    @Operation(summary = "Submit an onboarding request (anonymous CTN BE intake)", description = INTAKE_DESCRIPTION_INTRO
            + "Belgian" + INTAKE_DESCRIPTION_CORE + "Rejected " + INTAKE_DUPLICATE_REJECTION)
    @APIResponse(responseCode = "201", description = INTAKE_201_DESCRIPTION, content = @Content(schema = @Schema(implementation = OnboardingCreatedResp.class), examples = @ExampleObject(value = CREATED_RESPONSE_EXAMPLE)))
    @APIResponse(responseCode = "400", description = INTAKE_400_DESCRIPTION)
    @APIResponse(responseCode = "409", description = INTAKE_409_DESCRIPTION)
    public Response create(
            @RequestBody(description = INTAKE_REQUEST_BODY_DESCRIPTION, content = @Content(examples = @ExampleObject(value = CREATE_REQUEST_EXAMPLE))) @Valid AnonymousBeIntakeReq request) {
        return submit(request.toCreateOnboardingReq(), request.applicantEmail());
    }

    /// Edits the caller's own CTN BE onboarding request. The enterprise number, when supplied, is re-minted and applied
    /// while Created or InProgress only; ownership, editable-state and duplicate guards live core-side behind
    /// [OnboardingEditor].
    ///
    /// @param requestId the onboarding request's UUID
    /// @param request   validated BE edit payload
    /// @return 204 No Content on success
    @PUT
    @Path("{requestId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @RolesAllowed(Roles.REQUESTOR)
    @RunOnVirtualThread
    @Operation(summary = "Edit an onboarding request (requestor, CTN BE)", description = EDIT_DESCRIPTION_INTRO
            + "Belgian" + EDIT_DESCRIPTION_CORE)
    @APIResponse(responseCode = "204", description = EDIT_204_DESCRIPTION)
    @APIResponse(responseCode = "400", description = EDIT_400_DESCRIPTION)
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = EDIT_403_DESCRIPTION)
    @APIResponse(responseCode = "404", description = EDIT_404_DESCRIPTION)
    @APIResponse(responseCode = "409", description = EDIT_409_DESCRIPTION)
    public Response edit(
            @Parameter(description = "The onboarding request's UUID, as returned at intake.") @PathParam("requestId") UUID requestId,
            @RequestBody(content = @Content(examples = @ExampleObject(value = EDIT_REQUEST_EXAMPLE))) @Valid EditBeOnboardingReq request) {
        return edit(requestId, RequestorActor.of(identity), request.toEditOnboardingReq());
    }
}
