package nl.ctn.asr.onboarding;

import jakarta.annotation.security.RolesAllowed;
import jakarta.validation.Valid;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.common.RequestorActor;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.media.Content;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.responses.APIResponse;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;

import io.quarkus.security.identity.SecurityIdentity;
import io.smallrye.common.annotation.RunOnVirtualThread;
import nl.ctn.asr.onboarding.be.dto.CreateBeOnboardingReq;
import nl.ctn.asr.onboarding.de.dto.CreateDeOnboardingReq;
import nl.ctn.asr.onboarding.dto.SingleRequestResultResp;
import nl.ctn.asr.onboarding.nl.dto.CreateNlOnboardingReq;

/// The admin endpoints that create one onboarding request on an applicant's behalf, one per intake country, each taking
/// the same body as that country's anonymous intake. Association-admin only.
///
/// @apiNote Unlike the anonymous `ctn-*` intakes, which provision a self-service account, these route through the bulk
///          intake seam with one row, so the account is an admin invitation and the invitation mail goes out. The seam's
///          `row[2].<field>` errors are surfaced here as bare field names.
@Path("/v1/onboarding-requests/single")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
@RunOnVirtualThread
@Tag(name = "Onboarding Requests", description = "Association back-office reads of onboarding requests.")
public class AdminSingleRequestResource {

    private static final String DESCRIPTION = """
            Creates one onboarding request on the applicant's behalf through the intake-grade gate. The
            applicant's account is an admin invitation, so the invitation mail goes out. A request that
            duplicates an open one is still created, with a warning. A failing field is one 400 whose
            errors[] address it by bare field name.""";

    private final BulkImportService bulkImport;
    private final SecurityIdentity identity;

    AdminSingleRequestResource(BulkImportService bulkImport, SecurityIdentity identity) {
        this.bulkImport = bulkImport;
        this.identity = identity;
    }

    @POST
    @Path("ctn-nl")
    @RolesAllowed(Roles.ASSOCIATION_ADMIN)
    @Operation(summary = "Create an onboarding request for a Dutch applicant (admin)", description = DESCRIPTION)
    @APIResponse(responseCode = "201", description = "Request created; body carries its id and any duplicate warning.", content = @Content(schema = @Schema(implementation = SingleRequestResultResp.class)))
    @APIResponse(responseCode = "400", description = "A field failed the intake-grade gate (errors[] address bare field names); nothing persisted.")
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = "Authenticated caller lacks the association-admin role.")
    @APIResponse(responseCode = "503", description = "Keycloak is unreachable for account provisioning; nothing persisted.")
    public Response createNl(@Valid CreateNlOnboardingReq body) {
        return create(body.toCreateOnboardingReq().withIntakeCountry("NL"),
                EnteredIdentifier.number(CreateNlOnboardingReq.SCHEME_0106, body.kvkNumber()), body.applicantEmail());
    }

    @POST
    @Path("ctn-be")
    @RolesAllowed(Roles.ASSOCIATION_ADMIN)
    @Operation(summary = "Create an onboarding request for a Belgian applicant (admin)", description = DESCRIPTION)
    @APIResponse(responseCode = "201", description = "Request created; body carries its id and any duplicate warning.", content = @Content(schema = @Schema(implementation = SingleRequestResultResp.class)))
    @APIResponse(responseCode = "400", description = "A field failed the intake-grade gate (errors[] address bare field names); nothing persisted.")
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = "Authenticated caller lacks the association-admin role.")
    @APIResponse(responseCode = "503", description = "Keycloak is unreachable for account provisioning; nothing persisted.")
    public Response createBe(@Valid CreateBeOnboardingReq body) {
        return create(body.toCreateOnboardingReq().withIntakeCountry("BE"),
                EnteredIdentifier.number(CreateBeOnboardingReq.SCHEME_0208, body.enterpriseNumber()),
                body.applicantEmail());
    }

    @POST
    @Path("ctn-de")
    @RolesAllowed(Roles.ASSOCIATION_ADMIN)
    @Operation(summary = "Create an onboarding request for a German applicant (admin)", description = DESCRIPTION)
    @APIResponse(responseCode = "201", description = "Request created; body carries its id and any duplicate warning.", content = @Content(schema = @Schema(implementation = SingleRequestResultResp.class)))
    @APIResponse(responseCode = "400", description = "A field failed the intake-grade gate (errors[] address bare field names); nothing persisted.")
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = "Authenticated caller lacks the association-admin role.")
    @APIResponse(responseCode = "503", description = "Keycloak is unreachable for account provisioning; nothing persisted.")
    public Response createDe(@Valid CreateDeOnboardingReq body) {
        return create(body.toCreateOnboardingReq().withIntakeCountry("DE"),
                EnteredIdentifier.registerEntry(body.registerCourt(), body.registerType(), body.registerNumber()),
                body.applicantEmail());
    }

    private Response create(CreateOnboardingReq request, EnteredIdentifier enteredIdentifier, String applicantEmail) {
        var result = bulkImport.importSingle(request, enteredIdentifier, applicantEmail,
                RequestorActor.of(identity).sub());
        return Response.status(Response.Status.CREATED).entity(result).build();
    }

}
