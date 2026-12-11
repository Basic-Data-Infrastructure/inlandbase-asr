package nl.ctn.asr.onboarding.de.dto;

import java.util.List;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.bdinetwork.asr.common.SupportedLocale;
import org.bdinetwork.asr.onboarding.ApplicantEmail;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.jspecify.annotations.Nullable;

import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_COURT_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_NUMBER_NOT_NULL;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_TYPE_NOT_NULL;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_TYPE_SHAPE;

import nl.ctn.asr.onboarding.de.DeIdentifierRules;
import nl.ctn.asr.onboarding.validation.ResolvableRegisterCourt;

/// Anonymous intake payload for the CTN Germany wizard: the legal name, the register court, type and number that form
/// the EUID, the applicant email and the locale, and nothing else. Any other property in the body is ignored and never
/// stored.
///
/// @apiNote The applicant name is not a field here: the core derives it from the email. The admin single-request
///          endpoint takes the fuller [CreateDeOnboardingReq].
public record AnonymousDeIntakeReq(

        @NotBlank(message = LEGAL_NAME_NOT_BLANK) @Size(max = LEGAL_NAME_MAX_LENGTH, message = LEGAL_NAME_SIZE) String legalName,

        @NotBlank(message = REGISTER_COURT_NOT_BLANK) @ResolvableRegisterCourt String registerCourt,

        @NotNull(message = REGISTER_TYPE_NOT_NULL) @Pattern(regexp = DeIdentifierRules.REGISTER_TYPE_PATTERN, message = REGISTER_TYPE_SHAPE) String registerType,

        @NotNull(message = REGISTER_NUMBER_NOT_NULL) @Pattern(regexp = DeIdentifierRules.REGISTER_NUMBER_PATTERN, message = REGISTER_NUMBER_SHAPE) String registerNumber,

        @ApplicantEmail String applicantEmail,

        @Nullable @SupportedLocale String locale) {

    /// Maps this payload onto the core's country-agnostic intake DTO, handing it no applicant name.
    public CreateOnboardingReq toCreateOnboardingReq() {
        return CreateOnboardingReq
                .builder(legalName, List.of(CreateDeOnboardingReq.euid(registerCourt, registerType, registerNumber)),
                        null)
                .locale(locale).build();
    }
}
