package org.bdinetwork.asr.participant;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.common.Actor;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain unit tests of [Caller#parse]: the three recognised `organization` claim shapes, and the absent/garbage cases
/// that must never silently succeed (COMP-385/COMP-396).
class CallerTest {

    private static final Actor ACTOR = new Actor(UUID.randomUUID());

    @Test
    void parse_scalarAlias_hasNoOrganizations() {
        var caller = Caller.parse(ACTOR, "urn_iso6523_0106_68750110");

        assertThat(caller.organizationIds()).isEmpty();
        assertThat(caller.unparseable()).isFalse();
    }

    @Test
    void parse_arrayOfAliases_hasNoOrganizations() {
        var caller = Caller.parse(ACTOR, List.of("urn_iso6523_0106_68750110", "urn_iso6523_0106_11223344"));

        assertThat(caller.organizationIds()).isEmpty();
        assertThat(caller.unparseable()).isFalse();
    }

    @Test
    void parse_objectKeyedByAliasWithId_collectsTheOrganizationId() {
        var organizationId = UUID.randomUUID();
        var claim = Map.of("urn_iso6523_0106_68750110", Map.of("id", organizationId.toString()));

        var caller = Caller.parse(ACTOR, claim);

        assertThat(caller.administers(organizationId)).isTrue();
        assertThat(caller.unparseable()).isFalse();
    }

    @Test
    void parse_absentClaim_hasNoOrganizationsAndIsNotUnparseable() {
        var caller = Caller.parse(ACTOR, null);

        assertThat(caller.organizationIds()).isEmpty();
        assertThat(caller.unparseable()).isFalse();
    }

    @Test
    void parse_emptyObjectClaim_hasNoOrganizations() {
        var caller = Caller.parse(ACTOR, Map.of());

        assertThat(caller.organizationIds()).isEmpty();
        assertThat(caller.unparseable()).isFalse();
    }

    @Test
    void parse_garbageClaim_isFlaggedUnparseableNotSilentlyEmpty() {
        var caller = Caller.parse(ACTOR, 42);

        assertThat(caller.organizationIds()).isEmpty();
        assertThat(caller.unparseable()).isTrue();
    }

    @Test
    void parse_objectWithMalformedMembership_isFlaggedUnparseable() {
        var claim = Map.of("urn_iso6523_0106_68750110", Map.of("id", "not-a-uuid"));

        var caller = Caller.parse(ACTOR, claim);

        assertThat(caller.organizationIds()).isEmpty();
        assertThat(caller.unparseable()).isTrue();
    }

    @Test
    void administers_organizationNotInClaim_returnsFalse() {
        var claim = Map.of("urn_iso6523_0106_68750110", Map.of("id", UUID.randomUUID().toString()));

        var caller = Caller.parse(ACTOR, claim);

        assertThat(caller.administers(UUID.randomUUID())).isFalse();
    }
}
