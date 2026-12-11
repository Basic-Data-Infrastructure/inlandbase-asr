package nl.ctn.asr.onboarding;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.regex.Pattern;

import jakarta.enterprise.context.ApplicationScoped;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeMint;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.jboss.logging.Logger;
import org.jspecify.annotations.Nullable;

import nl.ctn.asr.onboarding.be.dto.CreateBeOnboardingReq;
import nl.ctn.asr.onboarding.de.DeIdentifierRules;
import nl.ctn.asr.onboarding.de.dto.CreateDeOnboardingReq;
import nl.ctn.asr.onboarding.nl.dto.CreateNlOnboardingReq;

/// Maps one spreadsheet row to the country-agnostic intake DTO [CreateOnboardingReq]. The row's many identifier columns
/// collapse to the single Identifier URI a request holds, taken from the first non-empty of KvK (`urn:iso6523:0106`),
/// KBO (`urn:iso6523:0208`) or German Registernummer. A row arrives as a header-name → cell-value map with keys already
/// normalised by the parser, so columns are matched by name and reordered or extra columns leave the mapping intact.
///
/// @apiNote `intakeCountry` follows the matched scheme (KvK→NL, KBO→BE, Registernummer→DE), not the address Landcode
///          column. Identifier columns other than those three (SIREN, UID, CVR, RSIN, BTW, LEI, EORI, Peppol, GLN, GTIN,
///          Vestigingsnummer, SIRET, a standalone EUID) are ignored.
@ApplicationScoped
public class ImportRowMapper {

    private static final SchemeUri SCHEME_KVK = CreateNlOnboardingReq.SCHEME_0106;
    private static final SchemeUri SCHEME_KBO = CreateBeOnboardingReq.SCHEME_0208;

    /// The trailing whitespace-separated token of a free-text address line, kept only when it starts with a digit (the
    /// same heuristic changelog 034 applies when backfilling `address_line1` into `street`/`house_number`).
    private static final Pattern TRAILING_HOUSE_NUMBER = Pattern.compile("(\\S+)\\s*$");

    /// The identifier columns, in the order a row's single identifier is taken from them.
    static final List<String> IDENTIFIER_COLUMNS = List.of(ImportTemplate.KVK, ImportTemplate.KBO,
            ImportTemplate.REGISTERNUMMER);

    /// The register types a Registerart cell may hold, in their canonical spelling.
    private static final List<String> REGISTER_TYPES = List.of(DeIdentifierRules.REGISTER_TYPE_PATTERN.split("\\|"));

    /// The register types a Registerart cell may hold, as a row error lists them.
    private static final String ALLOWED_REGISTER_TYPES = String.join(", ", REGISTER_TYPES);

    /// What a row error names when the row fills none of [#IDENTIFIER_COLUMNS].
    static final String ANY_IDENTIFIER_COLUMN = String.join("/", IDENTIFIER_COLUMNS);

    private static final Logger log = Logger.getLogger(ImportRowMapper.class);

    private final SchemeMint schemeMint = SchemeMint.defaults();

    /// One resolved identifier together with the intake country its scheme implies.
    private record ResolvedIdentifier(IdentifierUri identifierUri, String intakeCountry) {
    }

    /// One mapped row: the country-agnostic intake DTO, paired with its own applicant email — carried alongside since
    /// [CreateOnboardingReq] itself no longer holds it (COMP-1000).
    ///
    /// @param request          the intake DTO, still to pass the duplicate guard and Bean Validation behind the intake
    ///                         seam; its identifier list is empty when `unmappableReason` is set
    /// @param applicantEmail   the row's own "contact e-mail" cell, unvalidated here — the intake-grade gate validates
    ///                         it the same way it always validated [CreateOnboardingReq]'s own `applicantEmail`
    /// @param unmappableReason why no identifier could be resolved, or null when one was
    /// @param unmappableColumn the template column the admin has to fix, set exactly when `unmappableReason` is
    /// @param unmappableParams the values the reason's sentence interpolates, empty when it has none
    public record MappedRow(
            CreateOnboardingReq request,
            String applicantEmail,
            @Nullable RowMappingReason unmappableReason,
            @Nullable String unmappableColumn,
            Map<String, String> unmappableParams) {
    }

    /// Maps a single normalised row to an intake request and its applicant email, even when no identifier resolves.
    ///
    /// @apiNote A row without a resolvable identifier — none of KvK, KBO or Registernummer, a malformed one, or a German
    ///          row with a blank or unknown Registerart or Registergericht — still maps every other field, so its other
    ///          failures surface in the same pass as [MappedRow#unmappableReason].
    /// @param row header-name (normalised, trimmed and lower-cased) → cell value for one sheet row
    /// @return the mapped row, still to pass the duplicate guard and Bean Validation behind the intake seam
    public MappedRow map(Map<String, String> row) {
        try {
            var resolved = resolveIdentifier(row);
            return buildRow(row, List.of(resolved.identifierUri()), resolved.intakeCountry(), null, null, Map.of());
        } catch (RowMappingException unmappable) {
            log.debugf(unmappable, "Row unmappable in column %s: %s", unmappable.column(), unmappable.reason());
            return buildRow(row, List.of(), null, unmappable.reason(), unmappable.column(), unmappable.params());
        }
    }

    private MappedRow buildRow(
            Map<String, String> row,
            List<IdentifierUri> identifiers,
            @Nullable String intakeCountry,
            @Nullable RowMappingReason unmappableReason,
            @Nullable String unmappableColumn,
            Map<String, String> unmappableParams) {
        // The sheet carries one free-text "adres" column (unchanged by COMP-425); it splits into `street` and
        // `houseNumber` with the same trailing-token heuristic as the 034 data migration, since the retargeted
        // address.line1-present submit check needs a non-blank houseNumber. `addition` is never recoverable from a
        // single free-text line and stays null.
        var address = splitAddress(value(row, "adres"));
        var request = CreateOnboardingReq
                .builder(orEmpty(value(row, "naam")), identifiers, applicantName(row))
                .street(address.street()).houseNumber(address.houseNumber()).postalCode(value(row, "postcode"))
                .city(value(row, "plaats")).countryCode(value(row, "landcode")).intakeCountry(intakeCountry)
                .locale(value(row, "taal")).applicantFirstName(separateName(row, "contact voornaam"))
                .applicantLastName(separateName(row, "contact achternaam")).build();
        return new MappedRow(request, orEmpty(value(row, "contact e-mail")), unmappableReason, unmappableColumn,
                unmappableParams);
    }

    /// One free-text address line split into `street` and `houseNumber`.
    private record SplitAddress(@Nullable String street, @Nullable String houseNumber) {
    }

    /// Splits a free-text "adres" line the same way changelog 034 backfilled `address_line1`: the trailing
    /// whitespace-separated token becomes `houseNumber` when it starts with a digit, and everything before it becomes
    /// `street`. A line with no such trailing token lands wholly in `street`, with `houseNumber` left null rather
    /// than guessing.
    private static SplitAddress splitAddress(@Nullable String adres) {
        if (adres == null) {
            return new SplitAddress(null, null);
        }
        var matcher = TRAILING_HOUSE_NUMBER.matcher(adres);
        if (matcher.find()) {
            var trailingToken = matcher.group(1);
            if (Character.isDigit(trailingToken.charAt(0))) {
                var street = adres.substring(0, matcher.start()).trim();
                return new SplitAddress(street, trailingToken);
            }
        }
        return new SplitAddress(adres, null);
    }

    /// The template column a row's identifier is taken from: the first filled of [#IDENTIFIER_COLUMNS], or empty when
    /// the row fills none.
    ///
    /// @param row header-name (normalised, trimmed and lower-cased) → cell value for one sheet row
    static Optional<String> identifierColumn(Map<String, String> row) {
        return IDENTIFIER_COLUMNS.stream().filter(column -> value(row, normalised(column)) != null).findFirst();
    }

    /// The row's identifier as the admin typed it, trimmed: the cell of [#identifierColumn], or empty when the row
    /// fills none.
    ///
    /// @param row header-name (normalised, trimmed and lower-cased) → cell value for one sheet row
    static Optional<String> identifierCell(Map<String, String> row) {
        return identifierColumn(row).map(column -> Objects.requireNonNull(value(row, normalised(column))));
    }

    /// The row's identifier as the admin typed it into [#identifierColumn] — the KvK or KBO cell as entered; for a
    /// German row the Registergericht, the Registerart and the Registernummer cell, `München HRA 12345`, since the
    /// number alone identifies no company — or empty when the row fills none.
    ///
    /// @param row header-name (normalised, trimmed and lower-cased) → cell value for one sheet row
    static Optional<EnteredIdentifier> identifierAsEntered(Map<String, String> row) {
        return identifierColumn(row).map(column -> {
            var cell = Objects.requireNonNull(value(row, normalised(column)));
            return switch (column) {
            case ImportTemplate.KVK -> EnteredIdentifier.number(SCHEME_KVK, cell);
            case ImportTemplate.KBO -> EnteredIdentifier.number(SCHEME_KBO, cell);
            default -> {
                var registerType = value(row, normalised(ImportTemplate.REGISTERART));
                yield EnteredIdentifier.registerEntry(value(row, normalised(ImportTemplate.REGISTERGERICHT)),
                        canonicalRegisterType(registerType).orElse(orEmpty(registerType)), cell);
            }
            };
        });
    }

    /// Resolves the row's single identifier from [#identifierColumn], pairing it with the intake country its scheme
    /// implies.
    ///
    /// @throws RowMappingException when the row fills no identifier column, its Registerart is not a register type, its
    ///                             Registergericht does not resolve, or minting refuses the identifier value — the last
    ///                             naming the identifier column the value came from
    private ResolvedIdentifier resolveIdentifier(Map<String, String> row) {
        var column = identifierColumn(row)
                .orElseThrow(() -> new RowMappingException(RowMappingReason.NO_IDENTIFIER, ANY_IDENTIFIER_COLUMN));
        var identifier = Objects.requireNonNull(value(row, normalised(column)));
        try {
            return switch (column) {
            case ImportTemplate.KVK -> new ResolvedIdentifier(schemeMint.mint(SCHEME_KVK, identifier), "NL");
            case ImportTemplate.KBO -> new ResolvedIdentifier(schemeMint.mint(SCHEME_KBO, identifier), "BE");
            default -> new ResolvedIdentifier(euidFor(row, identifier), "DE");
            };
        } catch (IllegalArgumentException refused) {
            throw new RowMappingException(RowMappingReason.IDENTIFIER_REFUSED, column, refused);
        }
    }

    /// Assembles the EUID `DE<courtCode>.<type><number>` for a German register row through
    /// [CreateDeOnboardingReq#euid], resolving the court from the Registergericht via [BrisCourtCodes].
    ///
    /// @apiNote The EUID court segment is the BRIS court code, which differs from the XJustiz genericode court ids.
    ///          Minting on the EUID scheme falls through to [org.bdinetwork.asr.common.Normaliser#IDENTITY], so the `.`
    ///          separator survives.
    ///
    ///          The column is typed by hand, so it carries "Amtsgericht München" as readily as "München";
    ///          [BrisCourtCodes] resolves either spelling.
    /// @throws RowMappingException when the Registerart is blank or not one of the six register types, or the
    ///                             Registergericht is blank or not in the BRIS court table
    /// @implNote The court pre-check is load-bearing: [CreateDeOnboardingReq#euid] substitutes an empty court code for
    ///           an unresolvable court instead of failing, so without this check a row would mint a court-less EUID.
    private IdentifierUri euidFor(Map<String, String> row, String registerNumber) {
        var registerType = canonicalRegisterType(value(row, normalised(ImportTemplate.REGISTERART)))
                .orElseThrow(() -> new RowMappingException(RowMappingReason.UNKNOWN_REGISTERART,
                        ImportTemplate.REGISTERART, Map.of("allowedValues", ALLOWED_REGISTER_TYPES)));
        var court = value(row, normalised(ImportTemplate.REGISTERGERICHT));
        if (BrisCourtCodes.codeFor(court).isEmpty()) {
            throw new RowMappingException(RowMappingReason.UNKNOWN_REGISTERGERICHT, ImportTemplate.REGISTERGERICHT);
        }
        return CreateDeOnboardingReq.euid(Objects.requireNonNull(court), registerType, registerNumber);
    }

    /// The register type a Registerart cell names, in its canonical spelling, matched regardless of case: the cell is
    /// typed or pasted by hand, and the template's dropdown, like every Excel list validation, accepts `hrb` for `HRB`.
    ///
    /// @return the canonical register type, or empty when the cell is blank or names none of the six
    private static Optional<String> canonicalRegisterType(@Nullable String cell) {
        return cell == null ? Optional.empty()
                : REGISTER_TYPES.stream().filter(type -> type.equalsIgnoreCase(cell)).findFirst();
    }

    /// Returns the contact name: the "volledige naam" column when non-blank, else the "voornaam" and "achternaam" pair
    /// joined with a space.
    private static String applicantName(Map<String, String> row) {
        var full = value(row, "contact volledige naam");
        if (full != null && !full.isBlank()) {
            return full;
        }
        return (orEmpty(value(row, "contact voornaam")) + " " + orEmpty(value(row, "contact achternaam"))).trim();
    }

    /// The separate first or last name cell, only when both are present: they name the account, while the full-name
    /// column, when given, stays the request's display name. Half a pair is dropped so the account is named from the
    /// full name instead.
    private static @Nullable String separateName(Map<String, String> row, String header) {
        if (value(row, "contact voornaam") == null || value(row, "contact achternaam") == null) {
            return null;
        }
        return value(row, header);
    }

    private static @Nullable String value(Map<String, String> row, String normalisedHeader) {
        var raw = row.get(normalisedHeader);
        if (raw == null) {
            return null;
        }
        var trimmed = raw.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /// A template heading as the parser keys a row by it.
    private static String normalised(String column) {
        return column.toLowerCase(Locale.ROOT);
    }

    private static String orEmpty(@Nullable String value) {
        return value == null ? "" : value;
    }
}
