package org.bdinetwork.asr.system.internal;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;

/// Serves fixed entries newest first and records each action-filtered query.
final class RecordingAuditRecords implements AuditRecords {

    record Query(List<String> entityKeys, Set<Action> actions) {
    }

    List<AuditEntryResp> entries = List.of();
    final List<Query> queries = new ArrayList<>();

    @Override
    public List<AuditEntryResp> listForEntity(String entityType, String entityKey) {
        throw new UnsupportedOperationException();
    }

    @Override
    public List<AuditEntryResp> listForEntities(String entityType, List<String> entityKeys) {
        throw new UnsupportedOperationException();
    }

    @Override
    public List<AuditEntryResp> listForEntities(String entityType, List<String> entityKeys, Set<Action> actions) {
        queries.add(new Query(entityKeys, actions));
        return entries.stream()
                .filter(entry -> entityKeys.contains(entry.entityKey()) && actions.contains(entry.action())).toList();
    }

    @Override
    public List<AuditEntryResp> listForEntityTypeByPayloadRequestId(String entityType, UUID requestId) {
        throw new UnsupportedOperationException();
    }

    @Override
    public List<AuditEntryResp> listRecentForEntityType(String entityType, int limit) {
        throw new UnsupportedOperationException();
    }
}
