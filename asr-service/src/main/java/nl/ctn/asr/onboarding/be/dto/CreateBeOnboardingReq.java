package nl.ctn.asr.onboarding.be.dto;

import java.util.List;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.bdinetwork.asr.common.SchemeMint;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.common.SupportedLocale;
import org.bdinetwork.asr.onboarding.ApplicantEmail;
import org.bdinetwork.asr.onboarding.IsoCountryCode;
import org.bdinetwork.asr.onboarding.WebsiteUrl;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.jspecify.annotations.Nullable;

import static org.bdinetwork.asr.error.ViolationMessages.ADDRESS_ADDITION_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.ADDRESS_CITY_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.ADDRESS_FIELD_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.ADDRESS_HOUSE_NUMBER_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.ADDRESS_POSTAL_CODE_PATTERN;
import static org.bdinetwork.asr.error.ViolationMessages.ADDRESS_POSTAL_CODE_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.ADDRESS_STREET_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.APPLICANT_NAME_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.APPLICANT_NAME_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.APPLICANT_NAME_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.ENTERPRISE_NUMBER_NOT_NULL;
import static org.bdinetwork.asr.error.ViolationMessages.ENTERPRISE_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.HOUSE_NUMBER_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.POSTAL_CODE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_NO_WHITESPACE;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_SIZE;

import nl.ctn.asr.onboarding.be.BeIdentifierRules;
import nl.ctn.asr.onboarding.validation.EnterpriseNumber;

/// Anonymous intake payload for the CTN Belgium wizard. Its business register identifier is the Belgian KBO/BCE
/// enterprise number, ten digits, conventionally written `0XXX.XXX.XXX`.
///
/// @apiNote This DTO holds the Belgian scheme, so the field name, format and identifier-URI mapping can differ from the
///          NL and DE wizards. Everything that is the same across countries lives in [CreateOnboardingReq].
public record CreateBeOnboardingReq(

        @NotBlank(message = LEGAL_NAME_NOT_BLANK) @Size(max = LEGAL_NAME_MAX_LENGTH, message = LEGAL_NAME_SIZE) String legalName,

        @NotNull(message = ENTERPRISE_NUMBER_NOT_NULL) @Pattern(regexp = BeIdentifierRules.ENTERPRISE_NUMBER_PATTERN, message = ENTERPRISE_NUMBER_SHAPE) @EnterpriseNumber String enterpriseNumber,

        @NotBlank(message = APPLICANT_NAME_NOT_BLANK) @Size(max = APPLICANT_NAME_MAX_LENGTH, message = APPLICANT_NAME_SIZE) String applicantName,

        @ApplicantEmail String applicantEmail,

        @Nullable @Size(max = ADDRESS_FIELD_MAX_LENGTH, message = ADDRESS_STREET_SIZE) String street,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_HOUSE_NUMBER_SIZE) String houseNumber,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_ADDITION_SIZE) String addition,
        @Nullable @Pattern(regexp = "\\d{4}", message = ADDRESS_POSTAL_CODE_PATTERN) @Size(max = POSTAL_CODE_MAX_LENGTH, message = ADDRESS_POSTAL_CODE_SIZE) String postalCode,
        @Nullable @Size(max = ADDRESS_FIELD_MAX_LENGTH, message = ADDRESS_CITY_SIZE) String city,

        @Nullable @IsoCountryCode String countryCode,
        @Nullable @SupportedLocale String locale,

        /// The representative's role/function at the organisation, optional (COMP-525).
        @Nullable String representativeRole,
        /// The representative's phone number, optional (COMP-525).
        @Nullable String representativePhone,

        /// The applicant's organisation website, optional: empty, an absolute http/https URL, or a scheme-less website
        /// stored completed with `https://`.
        @Nullable @Size(max=WEBSITE_MAX_LENGTH,message=WEBSITE_SIZE)@Pattern(regexp="\\S*",message=WEBSITE_NO_WHITESPACE)@WebsiteUrl String website) {

    /// The ISO 6523 ICD scheme of the Belgian KBO/BCE register, whose value is the enterprise number:
    /// `urn:iso6523:0208:<digits>`.
    public static final SchemeUri SCHEME_0208 = new SchemeUri("urn:iso6523:0208");

    /// Maps this payload onto the core's country-agnostic intake DTO.
    ///
    /// @implNote [SchemeMint] mints the identifier, and scheme 0208 uses `STRIP_SEPARATORS`, so the enterprise number
    ///           lands as its bare ten-digit value. The intake country stays unset here; the country provider stamps it
    ///           before persistence.
    public CreateOnboardingReq toCreateOnboardingReq() {
        return CreateOnboardingReq
                .builder(legalName, List.of(SchemeMint.defaults().mint(SCHEME_0208, enterpriseNumber)), applicantName)
                .street(street).houseNumber(houseNumber).addition(addition).postalCode(postalCode).city(city)
                .countryCode(countryCode).locale(locale).representativeRole(representativeRole)
                .representativePhone(representativePhone).website(website).build();
    }
}
