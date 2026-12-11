package org.bdinetwork.asr.audit.internal;

import java.util.Objects;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// Unit test for the audit-payload serializer (TDR-CORE-0005): turns a typed object into the opaque `JsonNode` stored
/// on an AuditRecord. Pure serializer, no Quarkus boot — a plain ObjectMapper stands in for the injected default mapper.
class AuditPayloadsTest {

    private final AuditPayloads payloads = new AuditPayloads(new ObjectMapper());

    record StatusChange(String field, String from, String to) {
    }

    @Test
    void serializesObjectFieldsToJsonNode() {
        var node = Objects.requireNonNull(payloads.of(new StatusChange("status", "Approved", "Revoked")));

        assertThat(node).isNotNull();
        assertThat(node.path("field").asText()).isEqualTo("status");
        assertThat(node.path("from").asText()).isEqualTo("Approved");
        assertThat(node.path("to").asText()).isEqualTo("Revoked");
    }

    @Test
    void nullSerializesToJavaNullNotNullNode() {
        assertThat(payloads.of(null)).isNull();
    }
}
