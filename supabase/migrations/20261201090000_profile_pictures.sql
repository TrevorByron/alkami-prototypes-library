-- Lets a member choose their own profile picture.
--
-- The picture lives in a new public "avatars" bucket, under <member id>/, and
-- its link in profiles.custom_avatar_url. avatar_url stays the one column the
-- whole app reads, so nothing else has to change. A trigger keeps it equal to
-- the custom picture whenever one is set, which means signing in again (which
-- rewrites avatar_url from Slack or GitHub) never replaces the member's choice.
-- The sign-in photo is remembered in provider_avatar_url, so removing the
-- custom picture brings it back.
--
-- Safe to re-run. Apply this BEFORE merging the app change that writes the
-- column.

alter table public.profiles
  add column if not exists custom_avatar_url text,
  add column if not exists provider_avatar_url text;

comment on column public.profiles.custom_avatar_url is 'A profile picture the member uploaded; shown instead of their sign-in photo. Not touched by sign-in.';
comment on column public.profiles.provider_avatar_url is 'The photo from Slack or GitHub, kept while a custom picture is set so it can be restored.';

create or replace function public.keep_custom_avatar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.custom_avatar_url is not null then
    if tg_op = 'INSERT' then
      new.provider_avatar_url := new.avatar_url;
    elsif old.custom_avatar_url is null then
      -- First custom picture: remember the photo it replaces.
      new.provider_avatar_url := old.avatar_url;
    elsif new.avatar_url is distinct from old.avatar_url and new.avatar_url is distinct from new.custom_avatar_url then
      -- A sign-in wrote a fresh provider photo; keep it, show the custom one.
      new.provider_avatar_url := new.avatar_url;
    end if;
    new.avatar_url := new.custom_avatar_url;
  elsif tg_op = 'UPDATE' and old.custom_avatar_url is not null then
    -- Custom picture removed: back to the sign-in photo (or initials).
    new.avatar_url := new.provider_avatar_url;
  end if;
  return new;
end;
$$;

drop trigger if exists keep_custom_avatar on public.profiles;
create trigger keep_custom_avatar
  before insert or update on public.profiles
  for each row execute function public.keep_custom_avatar();

-- Public to read (pictures show on comments and prototypes), small files only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 204800, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = true, file_size_limit = 204800, allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

-- Members may add and remove files only inside their own folder.
drop policy if exists "Members can add their own avatar" on storage.objects;
create policy "Members can add their own avatar"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Members can remove their own avatar" on storage.objects;
create policy "Members can remove their own avatar"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
