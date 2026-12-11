-- Gives every live participant that has an owner, and whose live legal entity has no live Primary contact, an
-- account-backed Primary contact pointing at that owner (TDR-CORE-0084), as admission now writes one. Name and e-mail stay
-- null: they are read from Keycloak. The not-exists guard is what makes this safe to run again: a legal entity that
-- already has a Primary contact, including one this inserted, gets nothing.
insert into contact (contact_id, legal_entity_id, contact_type, keycloak_user_id, created_at, is_deleted)
select gen_random_uuid(), le.legal_entity_id, 'Primary', p.owner_user_id, now(), false
from participant p
join legal_entity le on le.participant_id = p.participant_id and not le.is_deleted
where p.owner_user_id is not null
  and not p.is_deleted
  and not exists (
    select 1
    from contact c
    where c.legal_entity_id = le.legal_entity_id
      and c.contact_type = 'Primary'
      and not c.is_deleted);
