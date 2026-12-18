-- Collaboration, phase 1. The owner of a prototype shared from Prototyping in
-- MANTL can invite other members as collaborators. An accepted collaborator
-- may edit the card's details (name, description, tags, thumbnail, start page).
-- Inviting and removing stay with the owner; a collaborator can leave.
--
-- Also: a share by someone else no longer takes the prototype. Ownership is set
-- when a prototype is first claimed and stays put; who published last is kept
-- separately in last_shared_by. Safe to re-run.
--
-- Apply this BEFORE deploying the register-prototype function that writes
-- last_shared_by.

create table if not exists public.prototype_collaborators (
  prototype_id uuid not null references public.prototypes(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  invited_at timestamptz not null default timezone('utc', now()),
  accepted_at timestamptz,
  primary key (prototype_id, profile_id)
);

create index if not exists prototype_collaborators_profile_idx on public.prototype_collaborators(profile_id);

alter table public.prototype_collaborators enable row level security;

drop policy if exists "Members can read collaborators" on public.prototype_collaborators;
create policy "Members can read collaborators"
  on public.prototype_collaborators for select to authenticated
  using (public.is_alkami_member());

drop policy if exists "Owners can invite collaborators" on public.prototype_collaborators;
create policy "Owners can invite collaborators"
  on public.prototype_collaborators for insert to authenticated
  with check (
    public.is_alkami_member()
    and invited_by = auth.uid()
    and status = 'pending'
    and profile_id <> auth.uid()
    and public.is_prototype_owner(prototype_id)
  );

drop policy if exists "Invitees can answer an invitation" on public.prototype_collaborators;
create policy "Invitees can answer an invitation"
  on public.prototype_collaborators for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid() and status in ('accepted', 'declined'));

drop policy if exists "Owners can remove and invitees can leave" on public.prototype_collaborators;
create policy "Owners can remove and invitees can leave"
  on public.prototype_collaborators for delete to authenticated
  using (profile_id = auth.uid() or public.is_prototype_owner(prototype_id));

-- An answer may change only the status; the time is set here, not by the client.
create or replace function public.guard_collaborator_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.prototype_id := old.prototype_id;
  new.profile_id := old.profile_id;
  new.invited_by := old.invited_by;
  new.invited_at := old.invited_at;
  new.accepted_at := case when new.status = 'accepted' then coalesce(old.accepted_at, timezone('utc', now())) else null end;
  return new;
end;
$$;

drop trigger if exists guard_collaborator_update on public.prototype_collaborators;
create trigger guard_collaborator_update
  before update on public.prototype_collaborators
  for each row execute function public.guard_collaborator_update();

-- The owner, or an accepted collaborator.
create or replace function public.is_prototype_editor(prototype_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_prototype_owner(prototype_uuid)
      or exists (
        select 1
          from public.prototype_collaborators collaborator
         where collaborator.prototype_id = prototype_uuid
           and collaborator.profile_id = auth.uid()
           and collaborator.status = 'accepted'
      );
$$;

revoke all on function public.is_prototype_editor(uuid) from public;
grant execute on function public.is_prototype_editor(uuid) to authenticated;

-- Thumbnail and start page: owner OR collaborator (was owner only).
create or replace function public.guard_custom_thumbnail()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.custom_thumbnail_url is distinct from old.custom_thumbnail_url
     and auth.uid() is not null
     and not public.is_prototype_editor(old.id) then
    raise exception 'Only the owner or a collaborator of a prototype can change its thumbnail';
  end if;
  return new;
end;
$$;

create or replace function public.guard_start_path()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.start_path is distinct from old.start_path
     and auth.uid() is not null
     and not public.is_prototype_editor(old.id) then
    raise exception 'Only the owner or a collaborator of a prototype can change its start page';
  end if;
  return new;
end;
$$;

drop policy if exists "Owners can add custom thumbnails" on storage.objects;
create policy "Owners can add custom thumbnails"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'prototype-thumbnails'
    and (storage.foldername(name))[1] = 'custom'
    and case when (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             then public.is_prototype_editor(((storage.foldername(name))[2])::uuid) else false end
  );

drop policy if exists "Owners can remove custom thumbnails" on storage.objects;
create policy "Owners can remove custom thumbnails"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'prototype-thumbnails'
    and (storage.foldername(name))[1] = 'custom'
    and case when (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             then public.is_prototype_editor(((storage.foldername(name))[2])::uuid) else false end
  );

-- A collaborator can edit the owner's pinned description comment and resolve
-- comments, as the owner can.
drop policy if exists "Authors and owners can update comments" on public.comments;
drop policy if exists "Authors and editors can update comments" on public.comments;
create policy "Authors and editors can update comments"
  on public.comments for update to authenticated
  using (author_id = auth.uid() or public.is_prototype_editor(prototype_id))
  with check (public.is_alkami_member());

-- Who published last (their GitHub login). Written by register-prototype.
alter table public.prototypes
  add column if not exists last_shared_by text;

comment on column public.prototypes.last_shared_by is 'For mantl: the GitHub login that last shared it. The owner does not change when someone else shares.';

-- Ownership is settled once a MANTL prototype has an owner: a later share (by
-- the owner or a collaborator) leaves owner_id and owner_name alone. Only an
-- explicit change of owner_id (link_github_login, below) or an unowned row
-- goes through the lookup.
create or replace function public.apply_github_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  member record;
begin
  if tg_op = 'UPDATE' and new.source = 'mantl' and old.owner_id is not null and new.owner_id is not distinct from old.owner_id then
    new.owner_name := old.owner_name;
    return new;
  end if;
  if new.source = 'mantl' and coalesce(new.source_meta ->> 'author', '') <> '' then
    select profile.id, profile.name
      into member
      from public.github_identities identity
      join public.profiles profile on profile.id = identity.profile_id
     where identity.login = lower(new.source_meta ->> 'author')
       and identity.linked
     limit 1;
    if found then
      new.owner_id := member.id;
      new.owner_name := member.name;
    end if;
  end if;
  return new;
end;
$$;

-- "Yes, that's me" now claims only prototypes nobody owns yet (or that are
-- already this member's), so a collaborator who shared someone else's
-- prototype cannot take it by linking their login.
create or replace function public.link_github_login(github_login text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized text := lower(btrim(coalesce(github_login, '')));
  moved integer;
begin
  if auth.uid() is null or not public.is_alkami_member() then
    raise exception 'Only Alkami members can link a GitHub login';
  end if;
  if normalized = '' then
    raise exception 'GitHub login is missing';
  end if;
  if exists (select 1 from public.github_identities where login = normalized and linked and profile_id <> auth.uid()) then
    raise exception 'That GitHub login is already linked to another member';
  end if;

  insert into public.github_identities (profile_id, login, linked)
  values (auth.uid(), normalized, true)
  on conflict (profile_id, login) do update set linked = true, decided_at = timezone('utc', now());

  perform set_config('app.keep_updated_at', 'on', true);
  update public.prototypes
     set owner_id = auth.uid()
   where source = 'mantl'
     and lower(source_meta ->> 'author') = normalized
     and (owner_id is null or owner_id = auth.uid());
  get diagnostics moved = row_count;
  perform set_config('app.keep_updated_at', '', true);
  return moved;
end;
$$;

revoke all on function public.link_github_login(text) from public;
grant execute on function public.link_github_login(text) to authenticated;
