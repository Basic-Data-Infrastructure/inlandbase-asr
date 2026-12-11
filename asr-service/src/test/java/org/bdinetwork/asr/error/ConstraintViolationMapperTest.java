package org.bdinetwork.asr.error;

import java.util.Map;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// What [ConstraintViolationMapper] puts on the wire as `params`: the violated constraint's numeric bounds, nothing
/// else, and no field at all when the constraint has none.
class ConstraintViolationMapperTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private static final Validator VALIDATOR = FACTORY.getValidator();

    @AfterAll
    static void closeFactory() {
        FACTORY.close();
    }

    @Test
    void map_sizeViolation_carriesMinAndMaxAsParams() {
        var error = ConstraintViolationMapper
                .map(VALIDATOR.validate(new Bounded("x".repeat(6), "ok")).iterator().next());

        assertThat(error.params()).containsOnly(Map.entry("min", "0"), Map.entry("max", "5"));
    }

    @Test
    void map_sizeViolation_excludesMessageGroupsAndPayload() {
        var error = ConstraintViolationMapper
                .map(VALIDATOR.validate(new Bounded("x".repeat(6), "ok")).iterator().next());

        assertThat(error.params()).doesNotContainKeys("message", "groups", "payload");
    }

    @Test
    void map_constraintWithoutNumericAttributes_yieldsNoParamsAndTheWireOmitsTheField() throws Exception {
        var error = ConstraintViolationMapper.map(VALIDATOR.validate(new Bounded("ok", " ")).iterator().next());

        assertThat(error.params()).isNullOrEmpty();
        assertThat(MAPPER.writeValueAsString(error)).doesNotContain("params");
    }

    @Test
    void json_violationWithParams_writesThemUnderParams() throws Exception {
        var error = new ViolationError("f", "m", "k", null, Map.of("identifier", "urn:x"));

        assertThat(MAPPER.readTree(MAPPER.writeValueAsString(error)).get("params").get("identifier").asText())
                .isEqualTo("urn:x");
    }

    private record Bounded(@Size(max = 5) String sized, @NotBlank String required) {
    }
}
