-- "Last updated" on prototypes: when one was last re-published, which is not the
-- same as updated_at (that moves on any edit, such as a tag or a thumbnail).
--
-- A new column, last_published_at, kept by a trigger so the app cannot set it:
--   * Prototyping in MANTL: each re-share. The share's own date from
--     source_meta.updated when it has one, else now() when the commit changed.
--   * Added by hand: when its link or its start page is changed. Otherwise the
--     day it was added.
-- Tag, thumbnail, description and other edits never move it.
--
-- The app falls back to updated_at where this column is empty, so it keeps
-- working if this is applied late. Safe to re-run.

alter table public.prototypes
  add column if not exists last_published_at timestamptz;

comment on column public.prototypes.last_published_at is 'When the prototype was last re-published (a MANTL re-share, or a change of link or start page). Set by a trigger.';

create or replace function public.set_last_published_at()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  shared timestamptz;
begin
  if tg_op = 'INSERT' then
    new.last_published_at := coalesce(new.created_at, timezone('utc', now()));
    if new.source = 'mantl' then
      begin
        shared := nullif(new.source_meta ->> 'updated', '')::timestamptz;
      exception when others then
        shared := null;
      end;
      new.last_published_at := coalesce(shared, new.last_published_at);
    end if;
    return new;
  end if;

  -- Always start from the stored value, so a direct write cannot change it.
  new.last_published_at := old.last_published_at;

  if new.source = 'mantl' then
    begin
      shared := nullif(new.source_meta ->> 'updated', '')::timestamptz;
    exception when others then
      shared := null;
    end;
    if shared is not null then
      new.last_published_at := shared;
    elsif (new.source_meta ->> 'commit') is distinct from (old.source_meta ->> 'commit') then
      new.last_published_at := timezone('utc', now());
    end if;
  elsif new.url is distinct from old.url or new.start_path is distinct from old.start_path then
    new.last_published_at := timezone('utc', now());
  end if;

  return new;
end;
$$;

drop trigger if exists prototypes_set_last_published on public.prototypes;
create trigger prototypes_set_last_published
  before insert or update on public.prototypes
  for each row execute function public.set_last_published_at();

-- Rows that exist today: the MANTL share date (updated_at already follows it),
-- or the day a hand-added prototype was added.
update public.prototypes
set last_published_at = case when source = 'mantl' then updated_at else created_at end
where last_published_at is null;
