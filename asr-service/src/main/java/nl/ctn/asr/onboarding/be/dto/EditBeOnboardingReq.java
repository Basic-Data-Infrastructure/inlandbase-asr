package nl.ctn.asr.onboarding.be.dto;

import java.util.List;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.bdinetwork.asr.common.SchemeMint;
import org.bdinetwork.asr.onboarding.IsoCountryCode;
import org.bdinetwork.asr.onboarding.WebsiteUrl;
import org.bdinetwork.asr.onboarding.dto.EditOnboardingReq;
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

/// Requestor edit payload for the CTN Belgium wizard, the edit-side mirror of [CreateBeOnboardingReq]. It carries the
/// editable fields plus the Belgian KBO/BCE enterprise number. The enterprise number is present when the applicant
/// changes the identifier, which the server accepts while the request is in `Draft`, re-mints and duplicate-guards;
/// omitting it leaves the stored identifier as it is.
public record EditBeOnboardingReq(

        @NotBlank(message = LEGAL_NAME_NOT_BLANK) @Size(max = LEGAL_NAME_MAX_LENGTH, message = LEGAL_NAME_SIZE) String legalName,

        @Nullable @Pattern(regexp = BeIdentifierRules.ENTERPRISE_NUMBER_PATTERN, message = ENTERPRISE_NUMBER_SHAPE) @EnterpriseNumber String enterpriseNumber,

        @NotBlank(message = APPLICANT_NAME_NOT_BLANK) @Size(max = APPLICANT_NAME_MAX_LENGTH, message = APPLICANT_NAME_SIZE) String applicantName,

        @Nullable @Size(max = ADDRESS_FIELD_MAX_LENGTH, message = ADDRESS_STREET_SIZE) String street,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_HOUSE_NUMBER_SIZE) String houseNumber,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_ADDITION_SIZE) String addition,
        @Nullable @Pattern(regexp = "\\d{4}", message = ADDRESS_POSTAL_CODE_PATTERN) @Size(max = POSTAL_CODE_MAX_LENGTH, message = ADDRESS_POSTAL_CODE_SIZE) String postalCode,
        @Nullable @Size(max = ADDRESS_FIELD_MAX_LENGTH, message = ADDRESS_CITY_SIZE) String city,

        @Nullable @IsoCountryCode String countryCode,
        @Nullable Boolean signedTermsAndConditions,

        /// The representative's role/function at the organisation, optional (COMP-525).
        @Nullable String representativeRole,
        /// The representative's phone number, optional (COMP-525).
        @Nullable String representativePhone,

        /// The applicant's organisation website, optional: empty, an absolute http/https URL, or a scheme-less website
        /// stored completed with `https://`.
        @Nullable @Size(max=WEBSITE_MAX_LENGTH,message=WEBSITE_SIZE)@Pattern(regexp="\\S*",message=WEBSITE_NO_WHITESPACE)@WebsiteUrl String website) {

    /// Maps this payload onto the core's country-agnostic edit DTO.
    ///
    /// @implNote A present enterprise number is minted through [SchemeMint] into a canonical `urn:iso6523:0208`
    ///           [org.bdinetwork.asr.common.IdentifierUri], dots stripped, as at intake. An absent one leaves the
    ///           identifier list null, which the core reads as "keep the stored identifiers".
    public EditOnboardingReq toEditOnboardingReq() {
        var identifiers = enterpriseNumber == null ? null
                : List.of(SchemeMint.defaults().mint(CreateBeOnboardingReq.SCHEME_0208, enterpriseNumber));
        return new EditOnboardingReq(legalName, applicantName, street, houseNumber, addition, postalCode, city,
                countryCode,
                signedTermsAndConditions, identifiers, representativeRole, representativePhone,
                website);
    }
}
