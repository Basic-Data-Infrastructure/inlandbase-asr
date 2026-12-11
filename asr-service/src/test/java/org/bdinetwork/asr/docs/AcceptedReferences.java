package org.bdinetwork.asr.docs;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/// The doc-reference findings a build is allowed to leave unresolved, read from
/// `src/test/resources/doc-links/accepted-references.txt`.
///
/// One line per accepted finding, `<citing file> -> <reference> # <reason>`, keyed exactly the way
/// [DocReferenceScanner.Finding#key()] renders itself. A reason is mandatory: an unexplained exclusion cannot be told
/// from the rot the check exists to catch.
final class AcceptedReferences {

    /// A line's key, then whitespace, then `#` and the mandatory reason.
    ///
    /// The reason marker needs whitespace in front of it because a reference may legitimately carry a `#section` anchor.
    /// Splitting on the first `#` cut such a key in half and buried the anchor in the reason, so no anchored finding
    /// could be accepted at all.
    private static final Pattern ENTRY = Pattern.compile("(.*?)\\s+#\\s*(.+)");

    private final Map<String, String> reasonByKey;

    private AcceptedReferences(Map<String, String> reasonByKey) {
        this.reasonByKey = reasonByKey;
    }

    /// The entries `lines` spells, in file order. A blank line and a whole-line `#` comment carry nothing and are
    /// skipped.
    ///
    /// @throws IllegalArgumentException naming a line that carries no ` # <reason>`
    static AcceptedReferences from(List<String> lines) {
        Map<String, String> reasonByKey = new LinkedHashMap<>();
        for (String line : lines) {
            String entry = line.strip();
            if (entry.isEmpty() || entry.startsWith("#")) {
                continue;
            }
            Matcher parsed = ENTRY.matcher(entry);
            if (!parsed.matches()) {
                throw new IllegalArgumentException("accepted-references line without a ` # <reason>`: " + entry);
            }
            reasonByKey.put(parsed.group(1).strip(), parsed.group(2).strip());
        }
        return new AcceptedReferences(reasonByKey);
    }

    boolean accepts(String findingKey) {
        return reasonByKey.containsKey(findingKey);
    }

    /// The accepted keys, so a caller can report the ones no finding corresponds to any more.
    Set<String> keys() {
        return reasonByKey.keySet();
    }

    String reasonFor(String findingKey) {
        return reasonByKey.getOrDefault(findingKey, "");
    }
}
