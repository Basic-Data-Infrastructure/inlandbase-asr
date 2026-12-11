package nl.ctn.asr.onboarding.de.dto;

import java.util.Arrays;
import java.util.List;
import java.util.Objects;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.bdinetwork.asr.common.SchemeMint;
import org.bdinetwork.asr.onboarding.IsoCountryCode;
import org.bdinetwork.asr.onboarding.WebsiteUrl;
import org.bdinetwork.asr.onboarding.dto.EditOnboardingReq;
import org.jspecify.annotations.Nullable;

import com.fasterxml.jackson.annotation.JsonIgnore;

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
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.POSTAL_CODE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_IDENTIFIER_INCOMPLETE;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_TYPE_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_NO_WHITESPACE;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_SIZE;

import nl.ctn.asr.onboarding.BrisCourtCodes;
import nl.ctn.asr.onboarding.de.DeIdentifierRules;
import nl.ctn.asr.onboarding.validation.ResolvableRegisterCourt;

/// Requestor edit payload for the CTN Germany wizard, the edit-side mirror of [CreateDeOnboardingReq]. It carries the
/// editable fields plus the German register court, type and number that together form the EUID. The three arrive as a
/// group when the applicant changes the identifier, which the server accepts while the request is in `Draft`, re-mints
/// and duplicate-guards; leaving all three out leaves the stored identifier as it is. A group with a part blank or
/// missing is refused, because the identifier is mandatory: an edit can change it but never empty it.
public record EditDeOnboardingReq(

        @NotBlank(message = LEGAL_NAME_NOT_BLANK) @Size(max = LEGAL_NAME_MAX_LENGTH, message = LEGAL_NAME_SIZE) String legalName,

        @Nullable @ResolvableRegisterCourt String registerCourt,

        @Nullable @Pattern(regexp = DeIdentifierRules.REGISTER_TYPE_PATTERN, message = REGISTER_TYPE_SHAPE) String registerType,

        @Nullable @Pattern(regexp = DeIdentifierRules.REGISTER_NUMBER_PATTERN, message = REGISTER_NUMBER_SHAPE) String registerNumber,

        @NotBlank(message = APPLICANT_NAME_NOT_BLANK) @Size(max = APPLICANT_NAME_MAX_LENGTH, message = APPLICANT_NAME_SIZE) String applicantName,

        @Nullable @Size(max = ADDRESS_FIELD_MAX_LENGTH, message = ADDRESS_STREET_SIZE) String street,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_HOUSE_NUMBER_SIZE) String houseNumber,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_ADDITION_SIZE) String addition,
        @Nullable @Pattern(regexp = "\\d{5}", message = ADDRESS_POSTAL_CODE_PATTERN) @Size(max = POSTAL_CODE_MAX_LENGTH, message = ADDRESS_POSTAL_CODE_SIZE) String postalCode,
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

    /// Whether the register court, type and number are either all absent or all filled in.
    ///
    /// @implNote `@ResolvableRegisterCourt` lets a blank court through (required-ness is the intake DTO's `@NotBlank`),
    ///           and the type and number patterns only judge a present value. Without this check a blank court would
    ///           mint an EUID with no court segment, and a partial group would be dropped without a word.
    @JsonIgnore
    @AssertTrue(message = REGISTER_IDENTIFIER_INCOMPLETE)
    public boolean isRegisterIdentifierComplete() {
        var parts = Arrays.asList(registerCourt, registerType, registerNumber);
        return parts.stream().allMatch(Objects::isNull)
                || parts.stream().allMatch(part -> part != null && !part.isBlank());
    }

    /// Maps this payload onto the core's country-agnostic edit DTO.
    ///
    /// @implNote A complete court, type and number are minted into a `urn:bdi:legal-id:euid`
    ///           [org.bdinetwork.asr.common.IdentifierUri], as at intake: [BrisCourtCodes] resolves the court code that
    ///           `@ResolvableRegisterCourt` has already accepted, then `DE<court>.<type><number>` goes through
    ///           [SchemeMint], where the EUID scheme keeps the dot. An incomplete set leaves the identifier list null,
    ///           which the core reads as "keep the stored identifiers".
    public EditOnboardingReq toEditOnboardingReq() {
        List<org.bdinetwork.asr.common.IdentifierUri> identifiers = null;
        if (registerCourt != null && registerType != null && registerNumber != null) {
            var courtCode = BrisCourtCodes.codeFor(registerCourt).orElse("");
            var value = "DE" + courtCode + "." + registerType + registerNumber;
            identifiers = List.of(SchemeMint.defaults().mint(CreateDeOnboardingReq.SCHEME_EUID, value));
        }
        return new EditOnboardingReq(legalName, applicantName, street, houseNumber, addition, postalCode, city,
                countryCode,
                signedTermsAndConditions, identifiers, representativeRole, representativePhone,
                website);
    }
}
