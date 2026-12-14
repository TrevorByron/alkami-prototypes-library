-- Sleep for idle Prototyping in MANTL previews. The shared GitHub Pages site
-- has a 1 GB limit, so a daily workflow there (sleep-idle.yml) takes down the
-- preview of any prototype nobody has opened for 30 days. Opening it again
-- wakes it: the gallery's 404 page asks the wake-prototype Edge Function,
-- which starts the repository's wake.yml (about 15 minutes).
--
--   last_viewed_at     someone opened the preview (record-view, from the Pages
--                      site) or its page here (record_prototype_view).
--   asleep_at          the preview was taken down for being idle; set and
--                      cleared by register-prototype ("asleep" in its payload).
--   wake_requested_at  wake-prototype started wake.yml; it will not start it
--                      again for 20 minutes. Cleared when the preview is back.
--
-- None of these move updated_at or last_published_at: use_mantl_dates and
-- set_last_published_at keep those to the prototype's own share. Safe to re-run.

alter table public.prototypes
  add column if not exists last_viewed_at timestamptz,
  add column if not exists asleep_at timestamptz,
  add column if not exists wake_requested_at timestamptz;

comment on column public.prototypes.last_viewed_at is 'For mantl: when anyone last opened the preview or its page here. The sleep workflow reads it.';
comment on column public.prototypes.asleep_at is 'For mantl: when the preview was taken down for being idle. Null while it is live.';
comment on column public.prototypes.wake_requested_at is 'For mantl: when wake-prototype last started the wake workflow. Null once awake.';

-- A starting point, so existing prototypes are not all put to sleep the first
-- night: the later of their last share and the last time a member opened them.
update public.prototypes p
set last_viewed_at = greatest(
  coalesce(p.last_published_at, p.updated_at),
  (select max(v.viewed_at) from public.prototype_views v where v.prototype_id = p.id)
)
where p.source = 'mantl' and p.last_viewed_at is null;

-- Opening a MANTL prototype's page here counts as a view of its preview.
-- Members cannot update rows they do not own, so this runs as the owner and
-- touches only last_viewed_at. At most one write an hour per prototype.
create or replace function public.record_prototype_view(target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_alkami_member() then
    return;
  end if;
  update public.prototypes
  set last_viewed_at = timezone('utc', now())
  where id = target
    and source = 'mantl'
    and (last_viewed_at is null or last_viewed_at < timezone('utc', now()) - interval '1 hour');
end;
$$;

revoke all on function public.record_prototype_view(uuid) from public;
grant execute on function public.record_prototype_view(uuid) to authenticated;
