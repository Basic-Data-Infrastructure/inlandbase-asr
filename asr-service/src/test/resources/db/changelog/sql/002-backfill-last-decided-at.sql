-- Backfills onboarding_request.last_decided_at: the created_at of the request's latest audit status change whose target
-- is a decision status (flag, unflag and delete markers are not status changes); failing that, reviewed_at when the request's current status is a decision status; else null.
update onboarding_request r
set last_decided_at = coalesce(
    (select max(a.created_at)
     from audit_record a
     where a.entity_type = 'OnboardingRequest'
       and a.entity_key = r.request_id::text
       and a.payload ->> 'marker' is null
       and a.payload ->> 'to' in ('Approved', 'Declined', 'SentBack', 'Archived')),
    case when r.status in ('Approved', 'Declined', 'SentBack', 'Archived') then r.reviewed_at end);
