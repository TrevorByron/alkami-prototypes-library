-- Verifies collaboration phase 1. Run in the Supabase SQL editor AFTER applying
-- 20261218090000_collaboration.sql. Everything runs in one transaction that is
-- rolled back at the end, so nothing is kept. Needs at least two members.
-- Each check prints "PASS ..." (a notice) or raises an exception and stops.
begin;

do $$
declare
  owner_id uuid;
  other_id uuid;
  proto uuid;
  mantl uuid;
  unowned uuid;
  denied boolean;
  found_owner uuid;
  found_name text;
begin
  select id into owner_id from public.profiles order by created_at limit 1;
  select id into other_id from public.profiles where id <> owner_id order by created_at limit 1;
  if owner_id is null or other_id is null then raise exception 'Needs two members (profiles)'; end if;

  insert into public.prototypes (name, url, owner_id, owner_name, created_by, embed_mode, tags)
  values ('collab test', 'https://example.test', owner_id, 'Owner', owner_id, 'live', '{}')
  returning id into proto;

  -- 1. A non-owner cannot invite.
  perform set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  denied := false;
  begin
    insert into public.prototype_collaborators (prototype_id, profile_id, invited_by) values (proto, other_id, other_id);
  exception when others then denied := true;
  end;
  reset role;
  if not denied then raise exception 'FAIL 1: a non-owner could invite'; end if;
  raise notice 'PASS 1: a non-owner cannot invite';

  -- 2. The owner can invite.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.prototype_collaborators (prototype_id, profile_id, invited_by) values (proto, other_id, owner_id);
  reset role;
  raise notice 'PASS 2: the owner can invite';

  -- 3. A pending invitee is not an editor and cannot change the start page.
  perform set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.is_prototype_editor(proto) then reset role; raise exception 'FAIL 3: pending invitee counted as editor'; end if;
  denied := false;
  begin
    update public.prototypes set start_path = '/x' where id = proto;
  exception when others then denied := true;
  end;
  reset role;
  if not denied then raise exception 'FAIL 3: pending invitee changed the start page'; end if;
  raise notice 'PASS 3: a pending invitee is not an editor';

  -- 4. Accepting makes them an editor, who can now change the start page.
  perform set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.prototype_collaborators set status = 'accepted' where prototype_id = proto and profile_id = other_id;
  if not public.is_prototype_editor(proto) then reset role; raise exception 'FAIL 4: accepted collaborator is not an editor'; end if;
  update public.prototypes set start_path = '/x' where id = proto;
  reset role;
  if not exists (select 1 from public.prototype_collaborators where prototype_id = proto and profile_id = other_id and accepted_at is not null) then
    raise exception 'FAIL 4: accepted_at was not set';
  end if;
  raise notice 'PASS 4: an accepted collaborator is an editor';

  -- 5. A collaborator can leave.
  perform set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from public.prototype_collaborators where prototype_id = proto and profile_id = other_id;
  reset role;
  if exists (select 1 from public.prototype_collaborators where prototype_id = proto) then raise exception 'FAIL 5: leave did nothing'; end if;
  raise notice 'PASS 5: a collaborator can leave';

  -- 6. A share by someone else does not change the owner of a MANTL prototype.
  insert into public.prototypes (name, url, owner_id, owner_name, created_by, embed_mode, tags, source, source_key, source_meta)
  values ('mantl test', 'https://example.test/m', owner_id, 'Owner', owner_id, 'new_tab', '{}', 'mantl', 'proto/collab-test-' || gen_random_uuid(), '{"author":"first-author"}'::jsonb)
  returning id into mantl;
  update public.prototypes set owner_name = 'second-author', source_meta = '{"author":"second-author"}'::jsonb where id = mantl;
  select prototypes.owner_id, prototypes.owner_name into found_owner, found_name from public.prototypes where id = mantl;
  if found_owner is distinct from owner_id or found_name <> 'Owner' then raise exception 'FAIL 6: a later share changed the owner (% / %)', found_owner, found_name; end if;
  raise notice 'PASS 6: a later share leaves the owner alone';

  -- 7. Linking a login claims only unowned prototypes.
  insert into public.prototypes (name, url, owner_id, owner_name, created_by, embed_mode, tags, source, source_key, source_meta)
  values ('unowned test', 'https://example.test/u', null, 'second-author', owner_id, 'new_tab', '{}', 'mantl', 'proto/collab-test-' || gen_random_uuid(), '{"author":"second-author"}'::jsonb)
  returning id into unowned;
  perform set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.link_github_login('second-author');
  reset role;
  select prototypes.owner_id into found_owner from public.prototypes where id = mantl;
  if found_owner is distinct from owner_id then raise exception 'FAIL 7: linking a login took an owned prototype'; end if;
  select prototypes.owner_id into found_owner from public.prototypes where id = unowned;
  if found_owner is distinct from other_id then raise exception 'FAIL 7: linking a login did not claim an unowned prototype'; end if;
  raise notice 'PASS 7: linking claims only unowned prototypes';
end;
$$;

rollback;
