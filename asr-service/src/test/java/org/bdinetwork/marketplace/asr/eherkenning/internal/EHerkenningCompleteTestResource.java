package org.bdinetwork.marketplace.asr.eherkenning.internal;

import java.util.UUID;

import jakarta.annotation.security.RolesAllowed;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

import org.bdinetwork.asr.common.RequestorActor;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.StepUpResultResp;
import org.bdinetwork.marketplace.asr.eherkenning.rest.dto.EHerkenningStepUpReq;
import org.eclipse.microprofile.openapi.annotations.Operation;

import io.quarkus.security.identity.SecurityIdentity;
import io.smallrye.common.annotation.RunOnVirtualThread;

/// Test-only completion of an eHerkenning step-up from raw claims, so the step-up tests can drive every outcome without
/// minting a signed token. Production serves only the signed `/token` completion.
///
/// @apiNote Requires the requestor role and rejects a request the caller does not own, exactly as `/token` does.
/// @implNote Hidden from the OpenAPI document, so the test-mode contract matches the committed snapshot. Lives in the
///           module's internal zone because it calls the internal outcome service directly, as no seam exposes it.
@Path("/v1/onboarding-requests/{requestId}/eherkenning")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RunOnVirtualThread
@ApplicationScoped
public class EHerkenningCompleteTestResource {

    private final EHerkenningStepUpOutcomes outcomes;
    private final SecurityIdentity identity;

    @Inject
    public EHerkenningCompleteTestResource(EHerkenningStepUpOutcomes outcomes, SecurityIdentity identity) {
        this.outcomes = outcomes;
        this.identity = identity;
    }

    @POST
    @Path("/complete")
    @RolesAllowed(Roles.REQUESTOR)
    @Operation(hidden = true)
    public StepUpResultResp completeStepUp(@PathParam("requestId") UUID requestId, @Valid EHerkenningStepUpReq body) {
        var claims = new EHerkenningClaims(body.kvkNumber(), body.loa(), body.actingSubjectPseudonym(),
                body.represents());
        return outcomes.complete(requestId, claims, RequestorActor.of(identity));
    }
}
