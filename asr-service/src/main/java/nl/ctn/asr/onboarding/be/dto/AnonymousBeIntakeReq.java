package nl.ctn.asr.onboarding.be.dto;

import java.util.List;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.bdinetwork.asr.common.SchemeMint;
import org.bdinetwork.asr.common.SupportedLocale;
import org.bdinetwork.asr.onboarding.ApplicantEmail;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.jspecify.annotations.Nullable;

import static org.bdinetwork.asr.error.ViolationMessages.ENTERPRISE_NUMBER_NOT_NULL;
import static org.bdinetwork.asr.error.ViolationMessages.ENTERPRISE_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_SIZE;

import nl.ctn.asr.onboarding.be.BeIdentifierRules;
import nl.ctn.asr.onboarding.validation.EnterpriseNumber;

/// Anonymous intake payload for the CTN Belgium wizard: the legal name, the enterprise number, the applicant email and
/// the locale, and nothing else. Any other property in the body is ignored and never stored.
///
/// @apiNote The applicant name is not a field here: the core derives it from the email. The admin single-request
///          endpoint takes the fuller [CreateBeOnboardingReq].
public record AnonymousBeIntakeReq(

        @NotBlank(message = LEGAL_NAME_NOT_BLANK) @Size(max = LEGAL_NAME_MAX_LENGTH, message = LEGAL_NAME_SIZE) String legalName,

        @NotNull(message = ENTERPRISE_NUMBER_NOT_NULL) @Pattern(regexp = BeIdentifierRules.ENTERPRISE_NUMBER_PATTERN, message = ENTERPRISE_NUMBER_SHAPE) @EnterpriseNumber String enterpriseNumber,

        @ApplicantEmail String applicantEmail,

        @Nullable @SupportedLocale String locale) {

    /// Maps this payload onto the core's country-agnostic intake DTO, handing it no applicant name.
    public CreateOnboardingReq toCreateOnboardingReq() {
        return CreateOnboardingReq
                .builder(legalName,
                        List.of(SchemeMint.defaults().mint(CreateBeOnboardingReq.SCHEME_0208, enterpriseNumber)), null)
                .locale(locale).build();
    }
}
