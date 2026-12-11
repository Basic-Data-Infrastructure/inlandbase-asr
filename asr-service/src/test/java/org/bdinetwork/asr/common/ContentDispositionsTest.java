package org.bdinetwork.asr.common;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// [ContentDispositions] turns a stored, user-supplied file name into one well-formed RFC 6266 header value: a quoted
/// ASCII `filename` that nothing can break out of, and an RFC 8187 `filename*` that decodes back to the stored name with
/// only its control characters removed.
class ContentDispositionsTest {

    /// `type; filename="<ascii without quote or backslash>"; filename*=UTF-8''<attr-chars and %XX only>`, and nothing
    /// after it.
    private static final Pattern WELL_FORMED = Pattern
            .compile("^(inline|attachment); filename=\"[\\x20-\\x7E&&[^\"\\\\;%]]+\"; filename\\*=UTF-8''"
                    + "((?:[A-Za-z0-9!#$&\\-.^_`|~]|%[0-9A-F]{2})*)$");

    @ParameterizedTest
    @ValueSource(strings = { "plain.pdf", "quote\"d.pdf", "back\\slash.pdf", "carriage\rreturn.pdf", "line\nfeed.pdf",
            "semi;colon.pdf", "überprüfung-ß.pdf", "日本語.pdf", "a\"; filename=\"evil.html", "percent%41.pdf",
            "plus+star*.pdf", "x\r\nSet-Cookie: a=b.pdf" })
    void inline_anyStoredName_yieldsOneWellFormedHeaderThatDecodesToTheStoredName(String stored) {
        var header = ContentDispositions.inline(stored);

        var matcher = WELL_FORMED.matcher(header);
        assertThat(matcher.matches()).as("well-formed: %s", header).isTrue();
        assertThat(header).startsWith("inline;").doesNotContain("\r").doesNotContain("\n");
        assertThat(URLDecoder.decode(matcher.group(2), StandardCharsets.UTF_8))
                .isEqualTo(stored.replaceAll("\\p{Cntrl}", ""));
    }

    @Test
    void attachment_usesTheAttachmentType() {
        assertThat(ContentDispositions.attachment("report.pdf"))
                .isEqualTo("attachment; filename=\"report.pdf\"; filename*=UTF-8''report.pdf");
    }

    @Test
    void inline_asciiFallback_replacesEveryUnsafeCharacterWithAnUnderscore() {
        assertThat(ContentDispositions.inline("a\"b\\c;d%e\r\nü.pdf"))
                .startsWith("inline; filename=\"a_b_c_d_e_.pdf\";");
    }

    @Test
    void inline_nameOfOnlyControlCharacters_stillYieldsANonEmptyFallback() {
        assertThat(ContentDispositions.inline("\r\n"))
                .isEqualTo("inline; filename=\"download\"; filename*=UTF-8''download");
    }
}
