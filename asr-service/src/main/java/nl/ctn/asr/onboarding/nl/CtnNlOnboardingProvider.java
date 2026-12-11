package nl.ctn.asr.onboarding.nl;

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
import nl.ctn.asr.onboarding.nl.dto.AnonymousNlIntakeReq;
import nl.ctn.asr.onboarding.nl.dto.EditNlOnboardingReq;

/// CTN's onboarding wizard for the Netherlands, identifying organisations by KvK number: the country provider whose
/// routes the core hands the frontend, and the JAX-RS resource owning the anonymous intake `POST` and the requestor edit
/// `PUT`. Bodies arrive as this country's [AnonymousNlIntakeReq] and [EditNlOnboardingReq] and are mapped onto the
/// core's canonical DTOs before persistence.
///
/// @apiNote Persistence and confirmation building stay in the core behind [OnboardingCallback], edits behind the narrow
///          [OnboardingEditor]. Rate limiting belongs to the edge WAF.
@Singleton // unproxied: the shared base class has no no-args constructor, which a normal scope's client proxy would need
@Path("/v1/onboarding/ctn-nl")
@Produces(MediaType.APPLICATION_JSON)
@Tag(name = "CTN Onboarding (NL)", description = "CTN's onboarding wizard for Dutch (KvK-registered) organisations; anonymous intake, requestor edit.")
public class CtnNlOnboardingProvider extends CtnCountryOnboardingProvider {

    private static final String CREATE_REQUEST_EXAMPLE = """
            {
              "legalName": "Acme Logistics B.V.",
              "kvkNumber": "12345678",
              "applicantEmail": "alice@acme.example",
              "locale": "nl"
            }""";

    private static final String CREATED_RESPONSE_EXAMPLE = """
            {
              "request": {
                "requestId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                "status": "Created",
                "submittedAt": null,
                "legalName": "Acme Logistics B.V.",
                "identifierUri": { "scheme": { "value": "urn:iso6523:0106" }, "value": "12345678" },
                "identifierLabel": "KvK 12345678",
                "applicantName": "Alice Applicant",
                "applicantEmail": "alice@acme.example",
                "street": "Kade",
                "houseNumber": "5",
                "addition": null,
                "postalCode": "1011AB",
                "city": "Amsterdam",
                "countryCode": "NL",
                "intakeCountry": "NL",
                "participantId": null,
                "applicantUserId": "7c2e2b9a-1f3a-4d8e-9a6b-2c0f5e8d1a44"
              },
              "continueUrl": "/my-requests/apply?requestId=3fa85f64-5717-4562-b3fc-2c963f66afa6"
            }""";

    private static final String EDIT_REQUEST_EXAMPLE = """
            {
              "legalName": "Acme Logistics International B.V.",
              "kvkNumber": "87654321",
              "applicantName": "Alice Corrected",
              "street": "Havenstraat",
              "houseNumber": "12",
              "addition": null,
              "postalCode": "3011XX",
              "city": "Rotterdam",
              "countryCode": "NL"
            }""";

    private final SecurityIdentity identity;

    CtnNlOnboardingProvider(OnboardingCallback callback, OnboardingEditor editor, SecurityIdentity identity) {
        super("NL", "/register/nl", "/my-requests/apply", callback, editor);
        this.identity = identity;
    }

    /// Submits a new onboarding request through the CTN NL wizard.
    ///
    /// @return 201 with a `Location` header holding the admin read URL and a `{request, continueUrl}` body
    @POST
    @PermitAll
    @Consumes(MediaType.APPLICATION_JSON)
    @RunOnVirtualThread
    @Operation(summary = "Submit an onboarding request (anonymous CTN NL intake)", description = INTAKE_DESCRIPTION_INTRO
            + "Dutch" + INTAKE_DESCRIPTION_CORE + "Rejected " + INTAKE_DUPLICATE_REJECTION)
    @APIResponse(responseCode = "201", description = INTAKE_201_DESCRIPTION, content = @Content(schema = @Schema(implementation = OnboardingCreatedResp.class), examples = @ExampleObject(value = CREATED_RESPONSE_EXAMPLE)))
    @APIResponse(responseCode = "400", description = INTAKE_400_DESCRIPTION)
    @APIResponse(responseCode = "409", description = INTAKE_409_DESCRIPTION)
    public Response create(
            @RequestBody(description = INTAKE_REQUEST_BODY_DESCRIPTION, content = @Content(examples = @ExampleObject(value = CREATE_REQUEST_EXAMPLE))) @Valid AnonymousNlIntakeReq request) {
        return submit(request.toCreateOnboardingReq(), request.applicantEmail());
    }

    /// Edits the caller's own CTN NL onboarding request. A supplied KvK number is re-minted and applied while the
    /// request is Created or InProgress.
    ///
    /// @apiNote The ownership, editable-state and duplicate guards run core-side behind [OnboardingEditor].
    /// @return 204 No Content
    @PUT
    @Path("{requestId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @RolesAllowed(Roles.REQUESTOR)
    @RunOnVirtualThread
    @Operation(summary = "Edit an onboarding request (requestor, CTN NL)", description = EDIT_DESCRIPTION_INTRO
            + "Dutch" + EDIT_DESCRIPTION_CORE)
    @APIResponse(responseCode = "204", description = EDIT_204_DESCRIPTION)
    @APIResponse(responseCode = "400", description = EDIT_400_DESCRIPTION)
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = EDIT_403_DESCRIPTION)
    @APIResponse(responseCode = "404", description = EDIT_404_DESCRIPTION)
    @APIResponse(responseCode = "409", description = EDIT_409_DESCRIPTION)
    public Response edit(
            @Parameter(description = "The onboarding request's UUID, as returned at intake.") @PathParam("requestId") UUID requestId,
            @RequestBody(content = @Content(examples = @ExampleObject(value = EDIT_REQUEST_EXAMPLE))) @Valid EditNlOnboardingReq request) {
        return edit(requestId, RequestorActor.of(identity), request.toEditOnboardingReq());
    }
}
