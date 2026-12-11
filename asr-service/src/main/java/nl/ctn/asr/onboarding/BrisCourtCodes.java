package nl.ctn.asr.onboarding;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

import org.jspecify.annotations.Nullable;

/// A lookup from a German register court (Registergericht) to its BRIS court code. The code is the segment a European
/// Unique Identifier carries between the `DE` country prefix and the register reference, as in `DEK1101R.HRB12345`. Both
/// DE self-service intake and the spreadsheet bulk import resolve courts through this table.
///
/// @apiNote Keys are bare court locations, normalised to lower case with umlauts expanded ("München" keys on
///          `muenchen`). Callers do not all supply that form: the import spreadsheet's Registergericht column is typed
///          by hand, often with a court-type word in front of the location, so a leading court-type word is stripped on
///          lookup and the prefixed and bare spellings resolve alike.
///
///          The codes come from the XUnternehmen `Registergerichte` codelist and not from the XJustiz `gds.gerichte`
///          court directory, whose ids differ: `gds.gerichte` gives München `D2601` and Mannheim `B1601`, where the
///          register segments are `D2601V` and `B8535`. Suffixes vary between courts, so a code is always the codelist
///          value for that court and never derived from the shape of another court's code.
/// @implNote Entries load from the classpath resource `bris-court-codes.csv` beside this class, whose header documents
///           the CSV schema and the codelist version it was filled from. Adding a court is a change to that file alone.
public final class BrisCourtCodes {

    /// Classpath location of the court-code data resource, resolved relative to this class so it travels with
    /// the package.
    private static final String RESOURCE_NAME = "bris-court-codes.csv";

    /// The German umlaut → ASCII digraph expansions [#normalise] applies, one per line so the set is scannable.
    ///
    /// @implNote Ordering is irrelevant — no expansion's output contains another's input — so an insertion-ordered map
    ///           is not needed and [Map#of] is enough.
    private static final Map<String, String> UMLAUT_EXPANSIONS = Map.of(//
            "ü", "ue", //
            "ö", "oe", //
            "ä", "ae", //
            "ß", "ss");

    /// Court-type words a caller may put in front of a court location, folded and lower-cased as [#normalise] leaves
    /// them, each with its separating space. Stripped before matching, so the prefixed and the bare spelling reach the
    /// same court.
    ///
    /// @implNote Each entry ends in a space, so only a court-type word *followed by more text* is a prefix match:
    ///           "Amtsberg" keeps its name, and a court-type word alone is no match — nor is one trailed only by
    ///           non-ASCII whitespace such as an EM space, which is not the ASCII space this prefix carries. Such a name
    ///           reaches [#stripCourtTypePrefix] unchanged and resolves to no court because it is not a key.
    ///
    ///           The two spellings the two callers produce, and no others. The everyday abbreviation "AG Hamburg" is
    ///           deliberately absent: neither the intake form nor the import spreadsheet offers it, and "ag " is short
    ///           enough to strip a real leading word from a court name a future codelist adds. Admit it only with a
    ///           court that actually needs it.
    private static final List<String> COURT_TYPE_PREFIXES = List.of("amtsgericht ", "registergericht ");

    /// The parsed resource rows, loaded once at class initialisation, in file order.
    ///
    /// @implNote Declared after [#UMLAUT_EXPANSIONS] and [#COURT_TYPE_PREFIXES] because it must be: [#load] normalises
    ///           every row as it parses it, and static initialisers run in declaration order, so moving this field above
    ///           either of them leaves that one null while the table loads.
    private static final List<CourtEntry> COURT_TABLE = load();

    /// Normalised court location (see [#normalise]) → BRIS/EUID court code. Two rows folding onto one key throw here,
    /// at class initialisation, rather than quietly dropping a court.
    private static final Map<String, String> COURT_CODES = COURT_TABLE.stream()
            .collect(Collectors.toUnmodifiableMap(CourtEntry::key, CourtEntry::code));

    /// The court names in the German spelling the resource stores them in, in file order.
    private static final List<String> COURT_NAMES = COURT_TABLE.stream().map(CourtEntry::name).toList();

    private BrisCourtCodes() {
    }

    /// Returns the BRIS court code for a register court, matched on the name as [#normalise] folds it: trimmed,
    /// lower-cased, umlauts expanded and a leading court-type word dropped. "München", " MUENCHEN " and "Amtsgericht
    /// München" all reach the same court.
    ///
    /// @param registerCourt the court location, which may be null or blank
    /// @return the court code, empty when the court is blank or absent from the table
    public static Optional<String> codeFor(@Nullable String registerCourt) {
        if (registerCourt == null || registerCourt.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(COURT_CODES.get(normalise(registerCourt)));
    }

    /// Returns the register-court names as the resource stores them, in their proper German spelling.
    ///
    /// @return an unmodifiable list of court names, in resource order
    /// @apiNote These are the names to display and the names [#codeFor] accepts back, since it folds its argument the
    ///          same way it folded the stored name.
    public static List<String> courtNames() {
        return COURT_NAMES;
    }

    /// Returns the loaded court table, keyed by normalised court location.
    ///
    /// @return an unmodifiable view of the normalised-name → court-code entries
    /// @apiNote Package-visible for the tests that assert on the parsed resource.
    static Map<String, String> courtCodes() {
        return COURT_CODES;
    }

    /// Normalises a court name for matching: trimmed, lower-cased with [Locale#ROOT], German umlauts expanded to their
    /// ASCII digraphs (`ü`→`ue`, `ö`→`oe`, `ä`→`ae`, `ß`→`ss`), and a leading court-type word removed. Applied to both
    /// the stored name and the looked-up name, so "München", "Muenchen" and "Amtsgericht München" are one court.
    ///
    /// @implNote Umlauts are *expanded*, never stripped to the bare vowel: `ü`→`u` is wrong German, and it would force
    ///           the reverse mapping of ASCII digraphs, under which a court whose name already spells `oe` — Coesfeld —
    ///           would stop resolving.
    ///
    ///           The fixed [Locale#ROOT] keeps resolution independent of the JVM's default locale, whose `toLowerCase()`
    ///           applies rules such as the Turkish dotless i to these German court names.
    private static String normalise(String registerCourt) {
        var folded = registerCourt.trim().toLowerCase(Locale.ROOT);
        for (var expansion : UMLAUT_EXPANSIONS.entrySet()) {
            folded = folded.replace(expansion.getKey(), expansion.getValue());
        }
        return stripCourtTypePrefix(folded);
    }

    /// Removes a leading court-type word from an already folded name, leaving the bare court location the table stores.
    ///
    /// @implNote Only the first match is removed and only from the front, so a court name that happens to contain a
    ///           court-type word later on survives whole. Every prefix carries its separating ASCII space, so a
    ///           court-type word trailed only by non-ASCII whitespace — an EM space, say — is not a prefix match at all:
    ///           nothing strips, and the folded string reaches no court because it is not a key. [String#strip] rather
    ///           than [String#trim] is used here (unlike [#normalise]) so that once a prefix *does* match on its ASCII
    ///           space, any further non-ASCII whitespace left in the remainder is still removed.
    private static String stripCourtTypePrefix(String foldedCourt) {
        for (String prefix : COURT_TYPE_PREFIXES) {
            if (foldedCourt.startsWith(prefix)) {
                return foldedCourt.substring(prefix.length()).strip();
            }
        }
        return foldedCourt;
    }

    /// Loads the `<court name>,<euid code>` rows of [#RESOURCE_NAME], in file order. Reads UTF-8, the encoding the
    /// court names need for their umlauts.
    ///
    /// @implNote A missing resource or a malformed line throws at class initialisation, so the table is never
    ///           silently incomplete.
    private static List<CourtEntry> load() {
        var resource = BrisCourtCodes.class.getResourceAsStream(RESOURCE_NAME);
        if (resource == null) {
            throw new IllegalStateException("Missing court-code resource on classpath: " + RESOURCE_NAME);
        }
        try (InputStream in = resource;
                var reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            var courts = new ArrayList<CourtEntry>();
            String line;
            while ((line = reader.readLine()) != null) {
                parseLine(line).ifPresent(courts::add);
            }
            return List.copyOf(courts);
        } catch (IOException e) {
            throw new UncheckedIOException("Failed to read court-code resource: " + RESOURCE_NAME, e);
        }
    }

    /// Parses one CSV line into a normalised entry, returning empty for a blank or `#` comment line. A parsed line
    /// holds exactly one comma separating a non-blank court name from a non-blank code.
    private static Optional<CourtEntry> parseLine(String line) {
        var trimmed = line.strip();
        if (trimmed.isEmpty() || trimmed.startsWith("#")) {
            return Optional.empty();
        }
        var columns = trimmed.split(",", -1);
        if (columns.length != 2 || columns[0].isBlank() || columns[1].isBlank()) {
            throw new IllegalStateException("Malformed court-code line in " + RESOURCE_NAME + ": '" + line + "'");
        }
        var courtName = columns[0].strip();
        return Optional.of(new CourtEntry(normalise(courtName), courtName, columns[1].strip()));
    }

    /// A parsed court row: the normalised lookup key, the stored court name and the court code.
    private record CourtEntry(String key, String name, String code) {
    }
}
