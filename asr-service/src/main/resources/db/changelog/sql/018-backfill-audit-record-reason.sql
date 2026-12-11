-- Backfills audit_record.reason from the payloads that carried one before the column existed: a top-level "reason"
-- string on any record, and on an OnboardingRequest status change its "note" (the reject or send-back note, the approve
-- reason, or the flag reason). The payload itself is never modified.
-- A record that already carries a reason keeps it, so running this again changes nothing.
update audit_record
set reason = coalesce(
    payload ->> 'reason',
    case when entity_type = 'OnboardingRequest' then payload ->> 'note' end)
where reason is null
  and jsonb_typeof(payload) = 'object'
  and coalesce(
    payload ->> 'reason',
    case when entity_type = 'OnboardingRequest' then payload ->> 'note' end) is not null;
