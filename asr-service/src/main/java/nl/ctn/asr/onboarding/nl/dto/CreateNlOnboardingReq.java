package nl.ctn.asr.onboarding.nl.dto;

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
import static org.bdinetwork.asr.error.ViolationMessages.HOUSE_NUMBER_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.KVK_NUMBER_NOT_NULL;
import static org.bdinetwork.asr.error.ViolationMessages.KVK_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.POSTAL_CODE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_NO_WHITESPACE;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_SIZE;

import nl.ctn.asr.onboarding.nl.NlIdentifierRules;

/// Anonymous intake payload for the CTN Netherlands wizard. Its business number is the Dutch KvK number, eight digits.
///
/// @apiNote Each country wizard owns its own intake DTO, so a business-number field can differ per country. Everything
///          that is the same across countries lives in the country-agnostic [CreateOnboardingReq].
public record CreateNlOnboardingReq(

        @NotBlank(message = LEGAL_NAME_NOT_BLANK) @Size(max = LEGAL_NAME_MAX_LENGTH, message = LEGAL_NAME_SIZE) String legalName,

        @NotNull(message = KVK_NUMBER_NOT_NULL) @Pattern(regexp = NlIdentifierRules.KVK_NUMBER_PATTERN, message = KVK_NUMBER_SHAPE) String kvkNumber,

        @NotBlank(message = APPLICANT_NAME_NOT_BLANK) @Size(max = APPLICANT_NAME_MAX_LENGTH, message = APPLICANT_NAME_SIZE) String applicantName,

        @ApplicantEmail String applicantEmail,

        @Nullable @Size(max = ADDRESS_FIELD_MAX_LENGTH, message = ADDRESS_STREET_SIZE) String street,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_HOUSE_NUMBER_SIZE) String houseNumber,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_ADDITION_SIZE) String addition,
        @Nullable @Pattern(regexp = "^[1-9][0-9]{3}\\s?[A-Z]{2}$", message = ADDRESS_POSTAL_CODE_PATTERN) @Size(max = POSTAL_CODE_MAX_LENGTH, message = ADDRESS_POSTAL_CODE_SIZE) String postalCode,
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

    /// The ISO 6523 ICD scheme of the Dutch KvK register, whose value is the KvK number:
    /// `urn:iso6523:0106:<kvkNumber>`.
    public static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    /// Maps this payload onto the core's country-agnostic intake DTO.
    ///
    /// @implNote [SchemeMint] mints the identifier, passing the KvK number through unchanged because scheme 0106 uses
    ///           `IDENTITY` and the `@Pattern` above already restricts it to digits. The intake country stays unset
    ///           here; the country provider stamps it before persistence.
    public CreateOnboardingReq toCreateOnboardingReq() {
        return CreateOnboardingReq
                .builder(legalName, List.of(SchemeMint.defaults().mint(SCHEME_0106, kvkNumber)), applicantName)
                .street(street).houseNumber(houseNumber).addition(addition).postalCode(postalCode).city(city)
                .countryCode(countryCode).locale(locale).representativeRole(representativeRole)
                .representativePhone(representativePhone).website(website).build();
    }
}
