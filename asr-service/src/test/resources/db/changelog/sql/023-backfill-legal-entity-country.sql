-- Backfills legal_entity.country_code from the participant's Approved onboarding request: the address country, else
-- the intake country. Soft-deleted requests are ignored. min() keeps the subquery scalar should a participant carry
-- more than one. A legal entity with no source stays null, and one that already carries a country keeps it, so running
-- this again changes nothing.
update legal_entity le
set country_code = (
    select min(coalesce(r.country_code, r.intake_country))
    from onboarding_request r
    where r.participant_id = le.participant_id
      and r.status = 'Approved'
      and not r.is_deleted)
where le.country_code is null;
