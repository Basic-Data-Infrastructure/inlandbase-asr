package nl.ctn.asr.onboarding.de;

import java.text.Collator;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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
import org.bdinetwork.asr.onboarding.FieldOption;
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
import nl.ctn.asr.onboarding.BrisCourtCodes;
import nl.ctn.asr.onboarding.CtnCountryOnboardingProvider;
import nl.ctn.asr.onboarding.de.dto.AnonymousDeIntakeReq;
import nl.ctn.asr.onboarding.de.dto.EditDeOnboardingReq;

/// CTN's onboarding wizard for Germany. Its intake and edit bodies are this country's own [AnonymousDeIntakeReq] and
/// [EditDeOnboardingReq], which collect the German register court, type and number and mint them into a
/// `urn:bdi:legal-id:euid` Identifier URI.
///
/// @apiNote The country wizards coexist as CDI beans and the core picks whichever [#supports] the applicant's country.
///          Rate-limiting happens at the edge, in the WAF.
@Singleton // unproxied: the shared base class has no no-args constructor, which a normal scope's client proxy needs
@Path("/v1/onboarding/ctn-de")
@Produces(MediaType.APPLICATION_JSON)
@Tag(name = "CTN Onboarding (DE)", description = "CTN's onboarding wizard for German organisations; anonymous intake, requestor edit.")
public class CtnDeOnboardingProvider extends CtnCountryOnboardingProvider {

    private static final String CREATE_REQUEST_EXAMPLE = """
            {
              "legalName": "Rheinland Spedition GmbH",
              "registerCourt": "München",
              "registerType": "HRB",
              "registerNumber": "12345",
              "applicantEmail": "dieter@rheinland.example",
              "locale": "de"
            }""";

    private static final String CREATED_RESPONSE_EXAMPLE = """
            {
              "request": {
                "requestId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                "status": "Created",
                "submittedAt": null,
                "legalName": "Rheinland Spedition GmbH",
                "identifierUri": { "scheme": { "value": "urn:bdi:legal-id:euid" }, "value": "DED2601V.HRB12345" },
                "identifierLabel": "EUID DED2601V.HRB12345",
                "applicantName": "Dieter Beispiel",
                "applicantEmail": "dieter@rheinland.example",
                "intakeCountry": "DE",
                "participantId": null,
                "applicantUserId": "7c2e2b9a-1f3a-4d8e-9a6b-2c0f5e8d1a44"
              },
              "continueUrl": "/my-requests/apply?requestId=3fa85f64-5717-4562-b3fc-2c963f66afa6"
            }""";

    private static final String EDIT_REQUEST_EXAMPLE = """
            {
              "legalName": "Rheinland Spedition GmbH",
              "registerCourt": "München",
              "registerType": "HRB",
              "registerNumber": "54321",
              "applicantName": "Dieter Korrigiert"
            }""";

    /// The concrete German reading of the country-neutral `fieldOptions` map, appended to this operation's published
    /// description. It lives on the German operation and not on the country-dispatching lookup, which describes the
    /// shape it serves and names no country's fields (COMP-866).
    private static final String REGISTER_COURT_OPTIONS_DESCRIPTION = """
             The registerCourt value is one of the fixed options the anonymous lookup \
            GET /v1/onboarding/intake?country=DE serves under fieldOptions, whose entries read \
            {"value": "München", "label": "Amtsgericht München", "code": "D2601V"}: post the bare value \
            back, never the prefixed label. The code is the court's segment in the minted EUID.""";

    /// The intake field whose value is picked from the register-court table, named as [CreateDeOnboardingReq] names it.
    ///
    /// @apiNote Package-visible so `CtnDeRegisterCourtOptionsTest` can pin it against the DTO component of that name; a
    ///          rename that broke the mirror would empty the frontend's court picker with no error anywhere.
    static final String REGISTER_COURT_FIELD = "registerCourt";

    /// The uniform court-type word the table strips from every court name, put back in front of the label so the option
    /// reads as the court is written. The value stays bare, which is the spelling the table stores;
    /// [BrisCourtCodes] strips a leading court-type word on lookup, so either spelling resolves to the same court code.
    private static final String COURT_LABEL_PREFIX = "Amtsgericht ";

    /// The register-court options, built once at class initialisation from the CSV-backed court table: the stored
    /// German court name as the value the intake accepts back, and its `Amtsgericht `-prefixed form as the label,
    /// ordered by label under German collation.
    ///
    /// @implNote Precomputed rather than rebuilt per request, matching the load-once idiom of the [BrisCourtCodes] table
    ///           it derives from: the inputs never change at runtime, and the anonymous intake descriptor is the one
    ///           onboarding call an unauthenticated caller can make freely.
    ///
    ///           The table's own file order is code-point order, which files every umlaut name after `z`; a German
    ///           [Collator] files `ö` under `o` and `ü` under `u`.
    private static final List<FieldOption> REGISTER_COURT_OPTIONS = buildRegisterCourtOptions();

    private final SecurityIdentity identity;

    CtnDeOnboardingProvider(OnboardingCallback callback, OnboardingEditor editor, SecurityIdentity identity) {
        super("DE", "/register/de", "/my-requests/apply", callback, editor);
        this.identity = identity;
    }

    /// Offers the German register courts as the fixed option set of the `registerCourt` intake field, so the anonymous
    /// register page renders the closed list of courts the EUID minting accepts.
    ///
    /// @apiNote This is the concrete German reading of the country-neutral `fieldOptions` map that the anonymous intake
    ///          lookup serves. For `country=DE` it answers:
    ///          ```json
    ///          {
    ///            "entryUrl": "/register/de",
    ///            "fieldOptions": {
    ///              "registerCourt": [
    ///                { "value": "Aachen", "label": "Amtsgericht Aachen", "code": "R3101" },
    ///                { "value": "München", "label": "Amtsgericht München", "code": "D2601V" }
    ///              ]
    ///            }
    ///          }
    ///          ```
    ///          The value is the bare court name [#create] accepts back, and the `Amtsgericht `-prefixed label is how
    ///          the court is written; [BrisCourtCodes] resolves either spelling to the same court code. The code is the
    ///          segment the minted EUID carries, so the applicant wizard can show a stored EUID's court by name again.
    @Override
    public Map<String, List<FieldOption>> fieldOptions() {
        return Map.of(REGISTER_COURT_FIELD, REGISTER_COURT_OPTIONS);
    }

    private static List<FieldOption> buildRegisterCourtOptions() {
        var germanCollation = Collator.getInstance(Locale.GERMAN);
        return BrisCourtCodes.courtNames().stream()
                .map(court -> new FieldOption(court, COURT_LABEL_PREFIX + court, BrisCourtCodes.codeFor(court)
                        .orElseThrow(
                                () -> new IllegalStateException("court table lists an unresolvable court: " + court))))
                .sorted(Comparator.comparing(FieldOption::label, germanCollation)).toList();
    }

    /// Submits a new onboarding request through the CTN DE wizard.
    ///
    /// @return 201 with a `Location` header holding the admin read URL, and a `{request, continueUrl}` confirmation body
    @POST
    @PermitAll
    @Consumes(MediaType.APPLICATION_JSON)
    @RunOnVirtualThread
    @Operation(summary = "Submit an onboarding request (anonymous CTN DE intake)", description = INTAKE_DESCRIPTION_INTRO
            + "German" + INTAKE_DESCRIPTION_CORE + "Rejected " + INTAKE_DUPLICATE_REJECTION
            + REGISTER_COURT_OPTIONS_DESCRIPTION)
    @APIResponse(responseCode = "201", description = INTAKE_201_DESCRIPTION, content = @Content(schema = @Schema(implementation = OnboardingCreatedResp.class), examples = @ExampleObject(value = CREATED_RESPONSE_EXAMPLE)))
    @APIResponse(responseCode = "400", description = INTAKE_400_DESCRIPTION)
    @APIResponse(responseCode = "409", description = INTAKE_409_DESCRIPTION)
    public Response create(
            @RequestBody(description = INTAKE_REQUEST_BODY_DESCRIPTION, content = @Content(examples = @ExampleObject(value = CREATE_REQUEST_EXAMPLE))) @Valid AnonymousDeIntakeReq request) {
        return submit(request.toCreateOnboardingReq(), request.applicantEmail());
    }

    /// Edits the caller's own CTN DE onboarding request. A supplied register court, type and number group is re-minted
    /// into the EUID and applied while the request is Created or InProgress; the ownership, editable-state and duplicate
    /// guards run core-side behind [OnboardingEditor].
    ///
    /// @return 204 No Content
    @PUT
    @Path("{requestId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @RolesAllowed(Roles.REQUESTOR)
    @RunOnVirtualThread
    @Operation(summary = "Edit an onboarding request (requestor, CTN DE)", description = EDIT_DESCRIPTION_INTRO
            + "German" + EDIT_DESCRIPTION_CORE)
    @APIResponse(responseCode = "204", description = EDIT_204_DESCRIPTION)
    @APIResponse(responseCode = "400", description = EDIT_400_DESCRIPTION)
    @APIResponse(responseCode = "401", description = "No (or invalid) bearer token.")
    @APIResponse(responseCode = "403", description = EDIT_403_DESCRIPTION)
    @APIResponse(responseCode = "404", description = EDIT_404_DESCRIPTION)
    @APIResponse(responseCode = "409", description = EDIT_409_DESCRIPTION)
    public Response edit(
            @Parameter(description = "The onboarding request's UUID, as returned at intake.") @PathParam("requestId") UUID requestId,
            @RequestBody(content = @Content(examples = @ExampleObject(value = EDIT_REQUEST_EXAMPLE))) @Valid EditDeOnboardingReq request) {
        return edit(requestId, RequestorActor.of(identity), request.toEditOnboardingReq());
    }
}
