package nl.ctn.asr;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.AssociationProvider;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Pins the association identity supplied by the CTN application assembly.
@QuarkusTest
class CtnAssociationProviderTest {

    @Inject
    AssociationProvider associationProvider;

    @Test
    void associationProvider_usesCtnIdentity() {
        assertThat(associationProvider).isInstanceOf(CtnAssociationProvider.class);
        assertThat(associationProvider.getLegalName()).isEqualTo("CTN i.o.");
        assertThat(associationProvider.getFriendlyName()).isEqualTo("Connected Trade Network");
    }
}
