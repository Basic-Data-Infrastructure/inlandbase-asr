package nl.ctn.asr.onboarding;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain-JUnit (no Quarkus, no database) proof that [BrisCourtCodes] maps a German register court name
/// (Registergericht) to its verified BRIS/EUID court segment and resolves to *no code* for a blank or unknown court —
/// the distinction the DE intake and the bulk import both rely on. The table is loaded from the checked-in
/// `bris-court-codes.csv` resource, populated (#94) with the full set of currently-valid company-register-keeping German
/// courts (116 entries) from the XUnternehmen Registergerichte codelist, where the genericode `XJustiz_Id` is the EUID
/// court segment (e.g. Hamburg `K1101R`, München `D2601V`, Mannheim `B8535`, Köln `R3306`).
class BrisCourtCodesTest {

    /// Currently-valid company-register courts in the codelist version this resource was generated from (#94); a guard
    /// that the resource was not silently truncated or doubled, and — since the keys are umlaut-folded — that no two
    /// courts fold onto one key and silently drop a court.
    private static final int EXPECTED_COURT_COUNT = 116;

    @Test
    @DisplayName("known court name resolve to verified BRIS code")
    void codeFor_knownCourt_resolvesVerifiedCode() {
        assertThat(BrisCourtCodes.codeFor("Hamburg")).contains("K1101R");
        assertThat(BrisCourtCodes.codeFor("München")).contains("D2601V");
        assertThat(BrisCourtCodes.codeFor("Mannheim")).contains("B8535");
    }

    @Test
    @DisplayName("representative sample of the full table resolve to their verified segments")
    void codeFor_representativeSample_resolvesVerifiedSegments() {
        // Spread across Bundesländer and code prefixes; each value is the
        // genericode XJustiz_Id of the currently-valid company-register court.
        assertThat(BrisCourtCodes.codeFor("Köln")).contains("R3306");
        assertThat(BrisCourtCodes.codeFor("Aachen")).contains("R3101");
        assertThat(BrisCourtCodes.codeFor("Augsburg")).contains("D2102V");
        assertThat(BrisCourtCodes.codeFor("Düsseldorf")).contains("R1101");
        assertThat(BrisCourtCodes.codeFor("Gießen")).contains("M1406");
        // Charlottenburg keeps a company register under F1103R (its F1103
        // Vereinsregister-only twin is intentionally absent — see #94).
        assertThat(BrisCourtCodes.codeFor("Charlottenburg")).contains("F1103R");
    }

    @Test
    @DisplayName("does NOT resolve to the gds.gerichte directory id (the #94 source trap)")
    void codeFor_doesNotUseGenericodeDirectoryIds() {
        // The EUID court segment is the XUnternehmen Registergerichte XJustiz_Id,
        // NOT the xjustiz:codeliste:gds.gerichte directory id, which differs:
        // gds.gerichte München=D2601 / Mannheim=B1601. Resolving to those would
        // mean the wrong codelist was ingested.
        assertThat(BrisCourtCodes.codeFor("München")).get().isEqualTo("D2601V").isNotEqualTo("D2601");
        assertThat(BrisCourtCodes.codeFor("Mannheim")).get().isEqualTo("B8535").isNotEqualTo("B1601");
    }

    @Test
    @DisplayName("ASCII umlaut spelling resolve to the same code as the umlaut form")
    void codeFor_asciiUmlautSpelling_resolvesSameCode() {
        // The register form is typed by hand, so both German spellings of a court reach the lookup; expanding the
        // umlaut on both sides of the match is what makes them the same court. What is new here is only that sameness —
        // the codes themselves are pinned against the codelist in the tests above, and case and whitespace are owned by
        // codeFor_caseAndWhitespaceInsensitive.
        var muenchen = BrisCourtCodes.codeFor("München");
        var koeln = BrisCourtCodes.codeFor("Köln");
        var duesseldorf = BrisCourtCodes.codeFor("Düsseldorf");
        var giessen = BrisCourtCodes.codeFor("Gießen");

        // Present first: two empties would otherwise pass as agreement.
        assertThat(muenchen).isPresent();
        assertThat(koeln).isPresent();
        assertThat(duesseldorf).isPresent();
        assertThat(giessen).isPresent();
        assertThat(BrisCourtCodes.codeFor("Muenchen")).isEqualTo(muenchen);
        assertThat(BrisCourtCodes.codeFor("Koeln")).isEqualTo(koeln);
        assertThat(BrisCourtCodes.codeFor("Duesseldorf")).isEqualTo(duesseldorf);
        assertThat(BrisCourtCodes.codeFor("Giessen")).isEqualTo(giessen);
    }

    @Test
    @DisplayName("a court-type-prefixed spelling resolve to the same court as the bare location")
    void codeFor_courtTypePrefixed_resolvesSameCodeAsBareLocation() {
        // The import spreadsheet's Registergericht column is typed by hand, often as "Amtsgericht <location>". The
        // table stores bare locations, so without the strip that spelling would be rejected as an unknown court.
        assertThat(BrisCourtCodes.codeFor("Amtsgericht Hamburg")).contains("K1101R");
        assertThat(BrisCourtCodes.codeFor("Amtsgericht Hamburg")).isEqualTo(BrisCourtCodes.codeFor("Hamburg"));
        assertThat(BrisCourtCodes.codeFor("Amtsgericht München")).contains("D2601V");
        assertThat(BrisCourtCodes.codeFor("Amtsgericht Muenchen")).contains("D2601V");
        assertThat(BrisCourtCodes.codeFor("  AMTSGERICHT hamburg  ")).contains("K1101R");
        assertThat(BrisCourtCodes.codeFor("Registergericht Hamburg")).contains("K1101R");
    }

    @Test
    @DisplayName("stripping the court-type word leave a court's own name intact")
    void codeFor_courtTypeStrip_doesNotEatACourtName() {
        // Every probe is a court that IS in the table, so an over-matching strip shows up as a court that stopped
        // resolving rather than as an absence that proves nothing. A strip of the first whitespace-delimited word
        // empties the single-word courts; a prefix match that ignores the trailing space keeps the multi-word ones
        // whole only by luck. "Amtsgericht Amberg" is the pair that makes this test fail when the strip is gone at
        // all: it resolves only because the strip runs, and it must reach the same court as its bare spelling.
        assertThat(BrisCourtCodes.codeFor("Amtsgericht Amberg")).contains("D3101V");
        assertThat(BrisCourtCodes.codeFor("Amberg")).contains("D3101V");
        assertThat(BrisCourtCodes.codeFor("Bad Hersfeld")).contains("M1305");
        assertThat(BrisCourtCodes.codeFor("Frankfurt am Main")).contains("M1201");
        assertThat(BrisCourtCodes.codeFor("Königstein im Taunus")).contains("M1203");
    }

    @Test
    @DisplayName("a bare court-type word is not a court")
    void codeFor_bareCourtTypeWord_resolvesEmpty() {
        // This asserts nothing about the strip, and is deliberately kept apart from the strip guard above for that
        // reason. Each prefix carries its separating space, so a court-type word on its own never matches one; it
        // reaches the table unchanged as "amtsgericht", which is not a court location and is not a key.
        assertThat(BrisCourtCodes.codeFor("Amtsgericht")).isEmpty();
        assertThat(BrisCourtCodes.codeFor("Registergericht")).isEmpty();
        // Trailed only by an EM space, with no ASCII space at all: the prefix carries an ASCII space, so this never
        // matches it, and nothing strips. The folded string reaches the table unchanged and resolves to no court
        // because it is not a key — not because it stripped to one.
        assertThat(BrisCourtCodes.codeFor("Amtsgericht\u2003")).isEmpty();
        // Now WITH the ASCII space the prefix needs, immediately followed by an EM space: the ASCII space does
        // match the prefix, and strip() (used in stripCourtTypePrefix, unlike normalise's trim()) removes the EM
        // space left in the remainder, so this one strips all the way to the empty name — likewise no key.
        assertThat(BrisCourtCodes.codeFor("Amtsgericht \u2003")).isEmpty();
    }

    @Test
    @DisplayName("a court name whose 'oe' is already ASCII resolve unchanged")
    void codeFor_asciiDigraphCourt_resolvesUnfolded() {
        // Over-folding guard: stripping the umlaut to a bare letter (ü -> u) would also have to map ASCII digraphs
        // back, and Coesfeld would stop resolving. Expansion only ever adds an 'e' after an umlauted vowel.
        assertThat(BrisCourtCodes.codeFor("Coesfeld")).contains("R2707");
    }

    @Test
    @DisplayName("unknown court name resolve to no code")
    void codeFor_unknownCourt_resolvesEmpty() {
        assertThat(BrisCourtCodes.codeFor("Atlantis")).isEmpty();
    }

    @Test
    @DisplayName("blank or null court name resolve to no code")
    void codeFor_blankOrNull_resolvesEmpty() {
        assertThat(BrisCourtCodes.codeFor("")).isEmpty();
        assertThat(BrisCourtCodes.codeFor("   ")).isEmpty();
        assertThat(BrisCourtCodes.codeFor(null)).isEmpty();
    }

    @Test
    @DisplayName("court name match is case- and whitespace-insensitive")
    void codeFor_caseAndWhitespaceInsensitive() {
        assertThat(BrisCourtCodes.codeFor("  münchen  ")).contains("D2601V");
        assertThat(BrisCourtCodes.codeFor("HAMBURG")).contains("K1101R");
    }

    @Test
    @DisplayName("UTF-8 umlaut decode correctly from the resource")
    void codeFor_umlautDecodesAsUtf8() {
        // The fold expands 'ü' on both sides of the match, so a genuine umlaut resolves in any case. What this guards
        // is the mis-decode: read as ISO-8859-1, "München" becomes "MÃ¼nchen", which folds to "mã¼nchen" and matches
        // nothing — the stored key would be that mojibake rather than "muenchen".
        assertThat(BrisCourtCodes.codeFor("münchen")).contains("D2601V");
        assertThat(BrisCourtCodes.codeFor("MÜNCHEN")).contains("D2601V");
        assertThat(BrisCourtCodes.codeFor("MÃ¼nchen")).isEmpty();
    }

    @Test
    @DisplayName("court names come back in the German spelling they are stored in")
    void courtNames_returnsStoredSpelling() {
        // The displayable form, unlike the folded lookup key: a court picker shows "München" and sends it back, which
        // codeFor() resolves because it folds the argument too.
        assertThat(BrisCourtCodes.courtNames()).hasSize(EXPECTED_COURT_COUNT).contains("München", "Köln", "Coesfeld")
                .doesNotContain("muenchen");
    }

    @Test
    @DisplayName("loader parse the full court table, keyed by normalised name")
    void load_parsesFullCourtTable() {
        var courtCodes = BrisCourtCodes.courtCodes();

        assertThat(courtCodes).hasSize(EXPECTED_COURT_COUNT).containsEntry("hamburg", "K1101R")
                .containsEntry("muenchen", "D2601V").containsEntry("mannheim", "B8535").containsEntry("koeln", "R3306");
    }

}
