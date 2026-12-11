package nl.ctn.asr.onboarding;

import java.util.ArrayList;
import java.util.Map;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

import nl.ctn.asr.onboarding.de.dto.CreateDeOnboardingReq;

/// Pure-unit (no container, no database) proof of the spreadsheet → intake-DTO mapping seam: this slice is KvK-only
/// (TDR-INLANDBASE-0003). Rows arrive as a header-name → cell-value map (the POI reader does the trimmed,
/// case-insensitive header matching upstream); the mapper turns one row into a
/// [org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq] or signals an unmappable row, never touching a database.
class ImportRowMapperTest {

    private final ImportRowMapper mapper = new ImportRowMapper();

    private static Map<String, String> kvkRow() {
        return new java.util.HashMap<>(Map.of("naam", "Acme Logistics B.V.", "kvk", "12345678", "contact e-mail",
                "alice@acme.example", "contact volledige naam", "Alice Applicant", "adres", "Kade 5", "postcode",
                "1011AB", "plaats", "Amsterdam", "landcode", "NL"));
    }

    @Test
    @DisplayName("KvK row map to intake DTO with minted 0106 identifier, intake NL")
    void map_kvkRow_buildsIntakeReq() {
        var req = mapper.map(kvkRow());

        assertThat(req.request().legalName()).isEqualTo("Acme Logistics B.V.");
        assertThat(req.request().identifiers()).hasSize(1);
        assertThat(req.request().identifiers().get(0).scheme().value()).isEqualTo("urn:iso6523:0106");
        assertThat(req.request().identifiers().get(0).value()).isEqualTo("12345678");
        assertThat(req.applicantEmail()).isEqualTo("alice@acme.example");
        assertThat(req.request().applicantName()).isEqualTo("Alice Applicant");
        assertThat(req.request().street()).isEqualTo("Kade");
        assertThat(req.request().houseNumber()).isEqualTo("5");
        assertThat(req.request().postalCode()).isEqualTo("1011AB");
        assertThat(req.request().city()).isEqualTo("Amsterdam");
        assertThat(req.request().countryCode()).isEqualTo("NL");
        assertThat(req.request().intakeCountry()).isEqualTo("NL");
        assertThat(req.unmappableReason()).isNull();
    }

    @Test
    @DisplayName("row with no identifier still maps every other field, so the gate checks them in the same pass")
    void map_noIdentifier_stillMapsTheOtherFields() {
        var row = kvkRow();
        row.remove("kvk");

        var req = mapper.map(row);

        assertThat(req.request().legalName()).isEqualTo("Acme Logistics B.V.");
        assertThat(req.request().applicantName()).isEqualTo("Alice Applicant");
        assertThat(req.request().intakeCountry()).isNull();
        assertThat(req.applicantEmail()).isEqualTo("alice@acme.example");
    }

    @Test
    @DisplayName("applicantName fall back to voornaam + achternaam when volledige naam blank")
    void map_noVolledigeNaam_fallsBackToFirstPlusLast() {
        var row = kvkRow();
        row.remove("contact volledige naam");
        row.put("contact voornaam", "Alice");
        row.put("contact achternaam", "Applicant");

        var req = mapper.map(row);

        assertThat(req.request().applicantName()).isEqualTo("Alice Applicant");
        assertThat(req.request().applicantFirstName()).isEqualTo("Alice");
        assertThat(req.request().applicantLastName()).isEqualTo("Applicant");
    }

    @Test
    @DisplayName("separate voornaam and achternaam are carried unjoined, so a particle stays with the last name")
    void map_separateNames_areCarriedSeparately() {
        var row = kvkRow();
        row.remove("contact volledige naam");
        row.put("contact voornaam", "Anna Maria");
        row.put("contact achternaam", "de Vries");

        var req = mapper.map(row);

        assertThat(req.request().applicantName()).isEqualTo("Anna Maria de Vries");
        assertThat(req.request().applicantFirstName()).isEqualTo("Anna Maria");
        assertThat(req.request().applicantLastName()).isEqualTo("de Vries");
    }

    @Test
    @DisplayName("voornaam, achternaam and volledige naam: the separate names win, the full name stays the display name")
    void map_allThreeNameColumns_separateNamesWinFullNameStaysDisplayName() {
        var row = kvkRow();
        row.put("contact voornaam", "Anna Maria");
        row.put("contact achternaam", "de Vries");

        var req = mapper.map(row);

        assertThat(req.request().applicantName()).isEqualTo("Alice Applicant");
        assertThat(req.request().applicantFirstName()).isEqualTo("Anna Maria");
        assertThat(req.request().applicantLastName()).isEqualTo("de Vries");
    }

    @Test
    @DisplayName("a lone voornaam or achternaam beside volledige naam carries no separate names")
    void map_onlyOneSeparateNameWithFullName_leavesSeparateNamesNull() {
        var onlyFirst = kvkRow();
        onlyFirst.put("contact voornaam", "Anna");
        var onlyLast = kvkRow();
        onlyLast.put("contact achternaam", "Vries");

        for (var row : java.util.List.of(onlyFirst, onlyLast)) {
            var req = mapper.map(row);
            assertThat(req.request().applicantFirstName()).isNull();
            assertThat(req.request().applicantLastName()).isNull();
            assertThat(req.request().applicantName()).isEqualTo("Alice Applicant");
        }
    }

    @Test
    @DisplayName("only volledige naam present leaves the separate names null")
    void map_onlyVolledigeNaam_leavesSeparateNamesNull() {
        var req = mapper.map(kvkRow());

        assertThat(req.request().applicantFirstName()).isNull();
        assertThat(req.request().applicantLastName()).isNull();
    }

    @Test
    @DisplayName("blank KvK is an unmappable row (no thrown 500), reported as its reason")
    void map_blankKvk_reportsUnmappable() {
        var row = kvkRow();
        row.put("kvk", "  ");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key).isEqualTo("import.row.noIdentifier");
        assertThat(mapped.request().identifiers()).isEmpty();
        assertThat(mapped.unmappableColumn()).isEqualTo("KVK/KBO/Registernummer");
    }

    @Test
    @DisplayName("missing KvK column is an unmappable row")
    void map_noKvkColumn_reportsUnmappable() {
        var row = kvkRow();
        row.remove("kvk");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key).isEqualTo("import.row.noIdentifier");
        assertThat(mapped.request().identifiers()).isEmpty();
        assertThat(mapped.unmappableColumn()).isEqualTo("KVK/KBO/Registernummer");
    }

    @Test
    @DisplayName("adres with no trailing house-number token lands wholly in street, houseNumber null")
    void map_adresWithoutTrailingDigitToken_keepsWholeStringInStreet() {
        var row = kvkRow();
        row.put("adres", "Postbus Amsterdam");

        var req = mapper.map(row);

        assertThat(req.request().street()).isEqualTo("Postbus Amsterdam");
        assertThat(req.request().houseNumber()).isNull();
    }

    @Test
    @DisplayName("adres with a digit-led trailing token beyond a bare number still splits (e.g. '5a')")
    void map_adresWithAlphanumericTrailingToken_splitsOnLeadingDigit() {
        var row = kvkRow();
        row.put("adres", "Kade 5a");

        var req = mapper.map(row);

        assertThat(req.request().street()).isEqualTo("Kade");
        assertThat(req.request().houseNumber()).isEqualTo("5a");
    }

    // --- #90: KvK -> KBO -> HRB precedence + intakeCountry-from-scheme ---

    @Test
    @DisplayName("KvK win over KBO and HRB when all present; intake NL")
    void map_kvkPresent_winsOverKboAndHrb() {
        var row = kvkRow();
        row.put("kbo", "0439291125");
        row.put("registerart", "HRB");
        row.put("registernummer", "12345");
        row.put("registergericht", "München");

        var req = mapper.map(row);

        assertThat(req.request().identifiers().get(0).scheme().value()).isEqualTo("urn:iso6523:0106");
        assertThat(req.request().identifiers().get(0).value()).isEqualTo("12345678");
        assertThat(req.request().intakeCountry()).isEqualTo("NL");
    }

    @Test
    @DisplayName("KBO win when KvK blank; minted 0208, intake BE, not Landcode")
    void map_kboWhenNoKvk_mintsKboIntakeBe() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("kbo", "0439.291.125");
        row.put("landcode", "FR"); // address country must NOT drive intakeCountry

        var req = mapper.map(row);

        assertThat(req.request().identifiers().get(0).scheme().value()).isEqualTo("urn:iso6523:0208");
        assertThat(req.request().identifiers().get(0).value()).isEqualTo("0439291125");
        assertThat(req.request().intakeCountry()).isEqualTo("BE");
        assertThat(req.request().countryCode()).isEqualTo("FR");
    }

    @Test
    @DisplayName("HRB only when KvK+KBO blank: EUID DE<court>.HRB<n>, intake DE")
    void map_hrbWhenNoKvkNoKbo_assemblesEuidIntakeDe() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "HRB");
        row.put("registernummer", "12345");
        row.put("registergericht", "München");

        var req = mapper.map(row);

        assertThat(req.request().identifiers().get(0).scheme().value()).isEqualTo("urn:bdi:legal-id:euid");
        assertThat(req.request().identifiers().get(0).value()).isEqualTo("DED2601V.HRB12345");
        assertThat(req.request().intakeCountry()).isEqualTo("DE");
    }

    @Test
    @DisplayName("no KvK/KBO/HRB is an unmappable row")
    void map_noMappableIdentifier_reportsUnmappable() {
        var row = kvkRow();
        row.remove("kvk");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key).isEqualTo("import.row.noIdentifier");
        assertThat(mapped.request().identifiers()).isEmpty();
        assertThat(mapped.unmappableColumn()).isEqualTo("KVK/KBO/Registernummer");
    }

    @Test
    @DisplayName("HRB cell with line break mint without it")
    void map_hrbCellWithLineBreak_mintsWithoutTheLineBreak() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "HRB");
        row.put("registernummer", "123\r\n45");
        row.put("registergericht", "München");

        var req = mapper.map(row);

        assertThat(req.unmappableReason()).isNull();
        assertThat(req.request().identifiers().get(0).value()).isEqualTo("DED2601V.HRB12345");
    }

    /// The spreadsheet's Registergericht column is typed by hand, so it carries the prefixed court name as often as the
    /// bare location. This verifies rather than assumes that claim about the import path (COMP-871).
    @Test
    @DisplayName("HRB row whose Registergericht carries the Amtsgericht prefix map to the same EUID")
    void map_hrbPrefixedRegistergericht_assemblesSameEuid() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "HRB");
        row.put("registernummer", "12345");
        row.put("registergericht", "Amtsgericht München");

        var req = mapper.map(row);

        assertThat(req.request().identifiers().get(0).value()).isEqualTo("DED2601V.HRB12345");
    }

    @ParameterizedTest
    @ValueSource(strings = { "HRA", "HRB", "GnR", "PR", "VR", "GsR" })
    @DisplayName("a German row of any of the six register types maps to its EUID, intake DE")
    void map_germanRowOfEachRegisterType_assemblesEuid(String registerType) {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", registerType);
        row.put("registernummer", "12345");
        row.put("registergericht", "München");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).isNull();
        assertThat(mapped.request().intakeCountry()).isEqualTo("DE");
        assertThat(mapped.request().identifiers()).containsExactly(
                CreateDeOnboardingReq.euid("München", registerType, "12345"));
        assertThat(mapped.request().identifiers().get(0).value()).isEqualTo("DED2601V." + registerType + "12345");
    }

    @ParameterizedTest
    @ValueSource(strings = { "hrb", "Hrb", "gnr", "GNR", " gsr " })
    @DisplayName("Registerart typed in any case maps to the EUID of the canonical register type")
    void map_registerartInAnyCase_assemblesEuidWithCanonicalType(String typed) {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", typed);
        row.put("registernummer", "12345");
        row.put("registergericht", "München");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).isNull();
        var canonical = typed.trim().equalsIgnoreCase("hrb") ? "HRB"
                : typed.trim().equalsIgnoreCase("gnr") ? "GnR"
                        : "GsR";
        assertThat(mapped.request().identifiers().get(0).value()).isEqualTo("DED2601V." + canonical + "12345");
        assertThat(ImportRowMapper.identifierAsEntered(row)).hasValueSatisfying(
                entered -> assertThat(entered.value()).isEqualTo("München " + canonical + " 12345"));
    }

    @Test
    @DisplayName("German row with blank Registerart is unmappable on Registerart, minting no EUID")
    void map_blankRegisterart_reportsUnmappableOnRegisterart() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "  ");
        row.put("registernummer", "12345");
        row.put("registergericht", "München");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key)
                .isEqualTo("import.row.unknownRegisterart");
        assertThat(mapped.unmappableColumn()).isEqualTo("Registerart");
        assertThat(mapped.request().identifiers()).isEmpty();
    }

    @Test
    @DisplayName("German row with unknown Registerart is unmappable on Registerart and lists the allowed types")
    void map_unknownRegisterart_reportsUnmappableCarryingTheAllowedValues() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "HRX");
        row.put("registernummer", "12345");
        row.put("registergericht", "München");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key)
                .isEqualTo("import.row.unknownRegisterart");
        assertThat(mapped.unmappableColumn()).isEqualTo("Registerart");
        assertThat(mapped.unmappableParams()).containsOnly(Map.entry("allowedValues", "HRA, HRB, GnR, PR, VR, GsR"));
        assertThat(mapped.request().identifiers()).isEmpty();
    }

    @Test
    @DisplayName("the identifier as entered for a German row shows the row's own register type")
    void identifierAsEntered_germanRow_showsItsOwnRegisterType() {
        var row = Map.of("registerart", "HRA", "registernummer", "12345", "registergericht", "München");

        assertThat(ImportRowMapper.identifierAsEntered(row)).hasValueSatisfying(entered -> {
            assertThat(entered.value()).isEqualTo("München HRA 12345");
            assertThat(entered.label()).isEqualTo("München HRA 12345");
        });
    }

    @Test
    @DisplayName("HRB row with blank Registergericht is an unmappable row")
    void map_hrbBlankRegistergericht_reportsUnmappable() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "HRB");
        row.put("registernummer", "12345");
        row.put("registergericht", "   ");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key)
                .isEqualTo("import.row.unknownRegistergericht");
        assertThat(mapped.request().identifiers()).isEmpty();
        assertThat(mapped.unmappableColumn()).isEqualTo("Registergericht");
    }

    @Test
    @DisplayName("HRB row with unknown Registergericht is an unmappable row")
    void map_hrbUnknownRegistergericht_reportsUnmappable() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "HRB");
        row.put("registernummer", "12345");
        row.put("registergericht", "Atlantis");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key)
                .isEqualTo("import.row.unknownRegistergericht");
        assertThat(mapped.request().identifiers()).isEmpty();
        assertThat(mapped.unmappableColumn()).isEqualTo("Registergericht");
    }

    @Test
    @DisplayName("separators-only KvK refused, unmappable on KVK")
    void map_kvkCellMintingRefuses_reportsIdentifierRefused() {
        var row = kvkRow();
        row.put("kvk", "--");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key)
                .isEqualTo("import.row.identifierRefused");
        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::message)
                .isEqualTo("Row identifier is not a usable register number");
        assertThat(mapped.request().identifiers()).isEmpty();
        assertThat(mapped.unmappableColumn()).isEqualTo("KVK");
    }

    @Test
    @DisplayName("minting refusal logged as cause")
    void map_mintingRefuses_logsTheRefusalAsCause() {
        var row = kvkRow();
        row.put("kvk", "--");
        var records = new ArrayList<LogRecord>();
        var collector = new Handler() {
            @Override
            public void publish(LogRecord record) {
                records.add(record);
            }

            @Override
            public void flush() {
                // Nothing buffered.
            }

            @Override
            public void close() {
                // Nothing to release.
            }
        };
        var mapperLog = Logger.getLogger(ImportRowMapper.class.getName());
        var level = mapperLog.getLevel();
        mapperLog.setLevel(Level.ALL);
        mapperLog.addHandler(collector);
        try {
            mapper.map(row);
        } finally {
            mapperLog.removeHandler(collector);
            mapperLog.setLevel(level);
        }

        assertThat(records).extracting(LogRecord::getThrown)
                .singleElement()
                .isInstanceOf(RowMappingException.class)
                .extracting(Throwable::getCause)
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("HRB with inner space refused, unmappable on HRB")
    void map_hrbNumberWithSpace_reportsIdentifierRefusedOnHrb() {
        var row = kvkRow();
        row.remove("kvk");
        row.put("registerart", "HRB");
        row.put("registernummer", "123 45");
        row.put("registergericht", "München");

        var mapped = mapper.map(row);

        assertThat(mapped.unmappableReason()).extracting(RowMappingReason::key)
                .isEqualTo("import.row.identifierRefused");
        assertThat(mapped.unmappableColumn()).isEqualTo("Registernummer");
    }

    @Test
    @DisplayName("the identifier column follows KVK before KBO before Registernummer, and is empty when none is filled")
    void identifierColumn_followsThePrecedence() {
        assertThat(ImportRowMapper
                .identifierColumn(Map.of("kvk", "1", "kbo", "2", "registerart", "HRB", "registernummer", "3")))
                .contains("KVK");
        assertThat(ImportRowMapper
                .identifierColumn(Map.of("kvk", " ", "kbo", "2", "registerart", "HRB", "registernummer", "3")))
                .contains("KBO");
        assertThat(ImportRowMapper.identifierColumn(Map.of("registerart", "HRB", "registernummer", "3")))
                .contains("Registernummer");
        assertThat(ImportRowMapper.identifierColumn(Map.of("naam", "Acme"))).isEmpty();
    }

    @Test
    @DisplayName("identifier columns beyond KvK/KBO/HRB are ignored")
    void map_otherIdentifierColumns_ignored() {
        var row = kvkRow();
        row.put("siren", "552081317");
        row.put("lei", "529900T8BM49AURSDO55");
        row.put("vestigingsnummer", "000012345678");

        var req = mapper.map(row);

        assertThat(req.request().identifiers().get(0).scheme().value()).isEqualTo("urn:iso6523:0106");
        assertThat(req.request().identifiers().get(0).value()).isEqualTo("12345678");
    }
}
