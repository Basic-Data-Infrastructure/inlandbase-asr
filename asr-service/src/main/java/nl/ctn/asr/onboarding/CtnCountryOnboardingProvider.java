package nl.ctn.asr.onboarding;

import java.util.UUID;

import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.onboarding.OnboardingCallback;
import org.bdinetwork.asr.onboarding.OnboardingEditor;
import org.bdinetwork.asr.onboarding.OnboardingProvider;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.EditOnboardingReq;

/// The shared skeleton of the CTN country wizards: country dispatch, the descriptor routes, callback handling and the
/// intake and edit sequences. A concrete provider supplies the country code, the routes, the per-country intake and edit
/// DTOs, and the JAX-RS and OpenAPI surface.
///
/// @apiNote Public with `protected` members because each concrete provider lives in its own
///          `nl.ctn.asr.onboarding.<cc>` package.
public abstract class CtnCountryOnboardingProvider implements OnboardingProvider {

    // Shared OpenAPI prose of the three country intakes. Annotation values must
    // be compile-time constants, so the nationality word is concatenated in
    // between these fragments by each concrete provider.

    /// Followed by the nationality word ("Dutch", "German", "Belgian").
    protected static final String INTAKE_DESCRIPTION_INTRO = "Public, anonymous intake of CTN's ";

    /// Follows the nationality word and ends mid-sentence; every country continues with `"Rejected "` then
    /// [#INTAKE_DUPLICATE_REJECTION].
    protected static final String INTAKE_DESCRIPTION_CORE = """
             onboarding wizard. Persists a new
            onboarding request in Created state and returns the confirmation wrapper:
            the stored request view plus the continueUrl where the applicant proceeds to
            complete and submit it. The response is the applicant's only confirmation, as reads
            require the association back office.\s""";

    protected static final String INTAKE_DUPLICATE_REJECTION = "when an open request (Created, InProgress, SentBack or NeedsReview) already exists for the registry identifier.";

    protected static final String INTAKE_REQUEST_BODY_DESCRIPTION = "Minimal intake payload: legal name, the country's identifier field(s), applicant email and optional locale. Other properties are ignored.";

    protected static final String INTAKE_201_DESCRIPTION = "Onboarding request created; `Location` header points to the back-office read URL.";

    protected static final String INTAKE_400_DESCRIPTION = "Bean Validation failure (RFC 9457 problem detail with `errors[]`).";

    protected static final String INTAKE_409_DESCRIPTION = "An open onboarding request already exists for the registry identifier.";

    // Shared OpenAPI prose of the three per-country edit PUTs.

    /// Followed by the nationality word ("Dutch", "German", "Belgian").
    protected static final String EDIT_DESCRIPTION_INTRO = "Requestor edit of CTN's ";

    protected static final String EDIT_DESCRIPTION_CORE = """
             onboarding request: updates the editable subset of the caller's own request. The
            business register identifier (in the national format) is changeable while the request
            is Created or InProgress — re-minted server-side and duplicate-guarded against other open
            requests — and frozen once submitted; the remaining fields stay editable while Created,
            InProgress or SentBack. This is a data update: status is not touched.""";

    protected static final String EDIT_204_DESCRIPTION = "Edits applied; status unchanged.";

    protected static final String EDIT_400_DESCRIPTION = "Bean Validation failure (RFC 9457 problem detail with `errors[]`).";

    protected static final String EDIT_403_DESCRIPTION = "Caller lacks the requestor role, or does not own the request.";

    protected static final String EDIT_404_DESCRIPTION = "No onboarding request with that id.";

    protected static final String EDIT_409_DESCRIPTION = "Identifier change on a request past Created/InProgress, request not in an editable state, an edited identifier already held by a participant, or an edited identifier that collides with another open request.";

    /// The country this wizard onboards, stamped server-side on every intake as the request's intake country.
    private final String countryCode;

    /// The anonymous intake entry route, relative to the frontend's base URL; the service does not know where the
    /// frontend is hosted.
    private final String entryUrl;

    /// The authenticated applicant edit route, relative to the frontend's base URL.
    private final String editUrl;

    /// The core-side seam that persists an intake and builds its response.
    private final OnboardingCallback callback;

    /// The DTO-only edit seam. It keeps JPA entities off the SPI line, unlike the entity-returning
    /// [org.bdinetwork.asr.onboarding.OnboardingTransitions].
    private final OnboardingEditor editor;

    protected CtnCountryOnboardingProvider(
            String countryCode,
            String entryUrl,
            String editUrl,
            OnboardingCallback callback,
            OnboardingEditor editor) {
        this.countryCode = countryCode;
        this.entryUrl = entryUrl;
        this.editUrl = editUrl;
        this.callback = callback;
        this.editor = editor;
    }

    @Override
    public final boolean supports(String countryCode) {
        return this.countryCode.equals(countryCode);
    }

    @Override
    public final String entryUrl() {
        return entryUrl;
    }

    @Override
    public final String editUrl() {
        return editUrl;
    }

    /// Stamps this wizard's country onto the canonical request, persists it, and builds the 201 confirmation. The HTTP
    /// response is built here on the provider side, from the callback's DTO-only confirmation.
    ///
    /// @apiNote A concrete provider maps its per-country intake DTO to [CreateOnboardingReq] before calling, and passes
    ///          that same DTO's own validated `applicantEmail` alongside it.
    protected final Response submit(CreateOnboardingReq request, String applicantEmail) {
        var saved = callback.save(request.withIntakeCountry(countryCode), applicantEmail);
        var confirmation = callback.onboardingSucceeded(saved);
        return Response.created(confirmation.location()).entity(confirmation.body()).build();
    }

    /// Applies the re-minted editable subset through the [OnboardingEditor] seam and answers 204. The ownership,
    /// editable-state, pre-submission-only-identifier, participant-held and duplicate guards all run core-side behind
    /// that seam.
    ///
    /// @apiNote A concrete provider maps its per-country edit DTO to [EditOnboardingReq] and extracts the [Actor] via
    ///          [org.bdinetwork.asr.common.RequestorActor] before calling.
    protected final Response edit(UUID requestId, Actor actor, EditOnboardingReq request) {
        editor.edit(requestId, actor, request);
        return Response.noContent().build();
    }
}
