package org.bdinetwork.asr.attribute.internal;

import java.time.LocalDate;
import java.util.Optional;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.RegisterExtract;
import org.bdinetwork.asr.attribute.internal.persistence.RegisterExtractRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class RegisterExtractDetailsProviderTest {

    private final FakeRegisterExtractRepository repository = new FakeRegisterExtractRepository();
    private final RegisterExtractDetailsProvider provider = new RegisterExtractDetailsProvider(repository);

    @Test
    void supportsRegisterExtractType() {
        assertThat(provider.supports(EvidenceTypes.REGISTER_EXTRACT)).isTrue();
        assertThat(provider.supports("some_other_type")).isFalse();
    }

    @Test
    void getDetails_mapsAllExtendedFields() {
        var evidence = new Evidence();
        var extract = new RegisterExtract();
        extract.registrationNumber = "68750110";
        extract.officialName = "Test BV Donald";
        extract.statutoryName = "Test BV Donald Statutair";
        extract.legalForm = "Besloten Vennootschap";
        extract.rsin = "857724694";
        extract.establishmentNumber = "000012345678";
        extract.address = "Abebe Bikilalaan 8, 2924VP Krimpen aan den IJssel";
        extract.registrationStartDate = LocalDate.of(2017, 6, 1);
        extract.registrationEndDate = LocalDate.of(2028, 12, 31);
        extract.alternativeNames = "Donald Duck\nDonald B.V.";

        repository.persisted = extract;

        var details = provider.getDetails(evidence);

        assertThat(details).containsEntry("registrationNumber", "68750110");
        assertThat(details).containsEntry("officialName", "Test BV Donald");
        assertThat(details).containsEntry("statutoryName", "Test BV Donald Statutair");
        assertThat(details).containsEntry("legalForm", "Besloten Vennootschap");
        assertThat(details).doesNotContainKey("rsin"); // the CTN use case surfaces no RSIN
        assertThat(details).containsEntry("establishmentNumber", "000012345678");
        assertThat(details).containsEntry("address", "Abebe Bikilalaan 8, 2924VP Krimpen aan den IJssel");
        assertThat(details).containsEntry("registrationStartDate", "2017-06-01");
        assertThat(details).containsEntry("registrationEndDate", "2028-12-31");
        assertThat(details).containsEntry("alternativeNames", "Donald Duck\nDonald B.V.");
    }

    @Test
    void getDetails_handlesNullFieldsGracefully() {
        var evidence = new Evidence();
        var extract = new RegisterExtract();
        extract.officialName = "Test BV Donald";

        repository.persisted = extract;

        var details = provider.getDetails(evidence);

        assertThat(details).containsEntry("officialName", "Test BV Donald");
        assertThat(details).containsEntry("registrationNumber", null);
        assertThat(details).containsEntry("registrationStartDate", null);
        assertThat(details).containsEntry("registrationEndDate", null);
    }

    private static final class FakeRegisterExtractRepository extends RegisterExtractRepository {

        @Nullable
        RegisterExtract persisted;

        @Override
        public Optional<RegisterExtract> findByEvidence(Evidence evidence) {
            return Optional.ofNullable(persisted);
        }
    }
}
