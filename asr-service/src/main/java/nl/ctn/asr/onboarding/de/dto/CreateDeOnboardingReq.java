package nl.ctn.asr.onboarding.de.dto;

import java.util.List;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.bdinetwork.asr.common.IdentifierUri;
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
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.LEGAL_NAME_SIZE;
import static org.bdinetwork.asr.error.ViolationMessages.POSTAL_CODE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_COURT_NOT_BLANK;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_NUMBER_NOT_NULL;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_TYPE_NOT_NULL;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_TYPE_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_NO_WHITESPACE;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_SIZE;

import nl.ctn.asr.onboarding.BrisCourtCodes;
import nl.ctn.asr.onboarding.de.DeIdentifierRules;
import nl.ctn.asr.onboarding.validation.ResolvableRegisterCourt;

/// The anonymous intake payload of the CTN Germany wizard. A German register entry is identified by its register court,
/// register type (`HRB` and the like) and register number, which together form a European Unique Identifier, because a
/// bare register number is ambiguous across the Amtsgerichte. This DTO holds the German EUID scheme and maps to the
/// country-agnostic [CreateOnboardingReq] for persistence through the SPI.
///
/// @apiNote Each per-country DTO owns its own scheme, so the German field shape and Identifier-URI mapping change here
///          without touching the NL and BE siblings.
public record CreateDeOnboardingReq(

        @NotBlank(message = LEGAL_NAME_NOT_BLANK) @Size(max = LEGAL_NAME_MAX_LENGTH, message = LEGAL_NAME_SIZE) String legalName,

        @NotBlank(message = REGISTER_COURT_NOT_BLANK) @ResolvableRegisterCourt String registerCourt,

        @NotNull(message = REGISTER_TYPE_NOT_NULL) @Pattern(regexp = DeIdentifierRules.REGISTER_TYPE_PATTERN, message = REGISTER_TYPE_SHAPE) String registerType,

        @NotNull(message = REGISTER_NUMBER_NOT_NULL) @Pattern(regexp = DeIdentifierRules.REGISTER_NUMBER_PATTERN, message = REGISTER_NUMBER_SHAPE) String registerNumber,

        @NotBlank(message = APPLICANT_NAME_NOT_BLANK) @Size(max = APPLICANT_NAME_MAX_LENGTH, message = APPLICANT_NAME_SIZE) String applicantName,

        @ApplicantEmail String applicantEmail,

        @Nullable @Size(max = ADDRESS_FIELD_MAX_LENGTH, message = ADDRESS_STREET_SIZE) String street,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_HOUSE_NUMBER_SIZE) String houseNumber,
        @Nullable @Size(max = HOUSE_NUMBER_MAX_LENGTH, message = ADDRESS_ADDITION_SIZE) String addition,
        @Nullable @Pattern(regexp = "\\d{5}", message = ADDRESS_POSTAL_CODE_PATTERN) @Size(max = POSTAL_CODE_MAX_LENGTH, message = ADDRESS_POSTAL_CODE_SIZE) String postalCode,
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

    /// The BDI EUID scheme for German register entries. A value carries the country prefix, BRIS court code and
    /// register reference, as in `urn:bdi:legal-id:euid:DED2601V.HRB12345`.
    ///
    /// @apiNote Germany has no ISO 6523 ICD register, so this is a BDI-owned scheme.
    public static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    /// Maps this payload to the core's country-agnostic intake DTO, its single identifier minted by [#euid]. Intake
    /// country stays unset here; the country provider stamps it server-side before persistence.
    public CreateOnboardingReq toCreateOnboardingReq() {
        return CreateOnboardingReq
                .builder(legalName, List.of(euid(registerCourt, registerType, registerNumber)), applicantName)
                .street(street).houseNumber(houseNumber).addition(addition).postalCode(postalCode).city(city)
                .countryCode(countryCode).locale(locale).representativeRole(representativeRole)
                .representativePhone(representativePhone).website(website).build();
    }

    /// Mints the EUID `DE<courtCode>.<type><number>` from the BRIS court code that [BrisCourtCodes] resolves for
    /// `registerCourt`.
    ///
    /// @apiNote The EUID court segment is the BRIS court code, which differs from the XJustiz genericode court ids.
    /// @implNote The court is `@NotBlank @ResolvableRegisterCourt` at the intake boundary, so it resolves by the time
    ///           this runs; the `orElse("")` is a defensive belt. Bean Validation rejects an unresolvable court rather
    ///           than substituting a default court here, which would mint another city's identifier. The EUID scheme is
    ///           unregistered in [SchemeMint#defaults], so it falls through to IDENTITY and the `.` separator survives.
    public static IdentifierUri euid(String registerCourt, String registerType, String registerNumber) {
        var courtCode = BrisCourtCodes.codeFor(registerCourt).orElse("");
        return SchemeMint.defaults().mint(SCHEME_EUID, "DE" + courtCode + "." + registerType + registerNumber);
    }
}
