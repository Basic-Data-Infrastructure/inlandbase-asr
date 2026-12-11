package org.bdinetwork.asr.system.internal;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.bdinetwork.asr.system.System;
import org.bdinetwork.asr.system.SystemRepository;
import org.jspecify.annotations.Nullable;

/// Serves at most one system by id and records persists, without a database.
final class SingleSystemRepository extends SystemRepository {
    private final @Nullable System system;
    private final List<System> persisted;

    SingleSystemRepository(@Nullable System system) {
        this(system, new ArrayList<>());
    }

    /// @param persisted receives every persisted system, each given a fresh id
    SingleSystemRepository(@Nullable System system, List<System> persisted) {
        this.system = system;
        this.persisted = persisted;
    }

    @Override
    public Optional<System> findByIdOptional(UUID id) {
        return system != null && system.id.equals(id) ? Optional.of(system) : Optional.empty();
    }

    @Override
    public Optional<UUID> findOwnerId(UUID systemId) {
        return findByIdOptional(systemId).map(found -> found.participant.id);
    }

    @Override
    public void persist(System entity) {
        entity.id = UUID.randomUUID();
        persisted.add(entity);
    }

    @Override
    public void flush() {
        // no database
    }
}
