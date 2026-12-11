package nl.ctn.asr.onboarding;

import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class EnteredIdentifierTest {

    @Test
    void number_registeredScheme_trimsAndLabelsBehindThePrefix() {
        var entered = EnteredIdentifier.number(new SchemeUri("urn:iso6523:0208"), " 0456.789.232 ");

        assertThat(entered.value()).isEqualTo("0456.789.232");
        assertThat(entered.label()).isEqualTo("KBO 0456.789.232");
    }

    @Test
    void number_unregisteredScheme_isItsOwnLabel() {
        var entered = EnteredIdentifier.number(new SchemeUri("urn:bdi:legal-id:unregistered"), "42");

        assertThat(entered.label()).isEqualTo("42");
    }

    @Test
    void registerEntry_paddedParts_joinsThemTrimmed() {
        var entered = EnteredIdentifier.registerEntry("  München ", " HRB", "77456 ");

        assertThat(entered.value()).isEqualTo("München HRB 77456");
        assertThat(entered.label()).isEqualTo("München HRB 77456");
    }

    @Test
    void registerEntry_noCourt_leavesTypeAndNumber() {
        assertThat(EnteredIdentifier.registerEntry(null, "HRB", "77456").value()).isEqualTo("HRB 77456");
    }
}
