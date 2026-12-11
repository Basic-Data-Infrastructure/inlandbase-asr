-- Backfills participant.admitted_at: the reviewed_at of the Approved onboarding request that admitted the
-- participant, the approval being the act that admitted it; failing that, the participant's created_at.
-- Soft-deleted requests are ignored. min() keeps the subquery scalar should a participant carry more than one.
-- A participant that already carries a value keeps it, so running this again changes nothing.
update participant p
set admitted_at = coalesce(
    (select min(r.reviewed_at)
     from onboarding_request r
     where r.participant_id = p.participant_id
       and r.status = 'Approved'
       and not r.is_deleted),
    p.created_at)
where p.admitted_at is null;
