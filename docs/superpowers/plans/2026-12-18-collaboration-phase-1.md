# Prototype Collaboration, Phase 1 (library groundwork) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Owners of MANTL prototypes can invite teammates as collaborators, collaborators can edit the card's details, and a collaborator re-sharing a prototype can no longer take it over.

**Architecture:** A `prototype_collaborators` table with row-level security, an `is_prototype_editor()` function that the existing owner-only guards switch to, and a small client store (`src/lib/collaborators.ts`) that the UI reads through `useSyncExternalStore`, the same pattern as `src/lib/avatars.ts`. The ownership fix lives in the `apply_github_owner` trigger and the `register-prototype` Edge Function.

**Tech Stack:** Supabase (Postgres RLS, Edge Functions on Deno), React 19, TypeScript, Tailwind 3, Radix Dialog, lucide-react, sonner.

**Spec:** `docs/superpowers/specs/2026-12-18-prototype-collaboration-design.md` (Part 2 and build-order phase 1).

## Global Constraints

- This repo has **no test framework** (no vitest, no jest). Verification is `npx tsc -b`, `npx eslint src`, `npx vite build`, a SQL verification script run by the user in the Supabase SQL editor, and a manual walk-through in demo mode (`VITE_DEV_AUTH_BYPASS=true npx vite --port 5196 --strictPort`). Do not add a test framework in this plan.
- The user runs all Supabase SQL themselves. Never run SQL against Supabase; paste it in chat when asked.
- Collaboration UI shows only for `source === "mantl"` prototypes (spec: hand-added prototypes are out of scope).
- Plain-language copy for people using the library, no developer jargon (see `src/lib/updates.ts` header).
- Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Deploy order for the user, stated in the PR: (1) apply the migration, (2) deploy `register-prototype`, (3) merge. Deploying the function before the migration would make every MANTL share fail (it writes the new `last_shared_by` column).
- Every PR adds an entry at the top of `src/lib/updates.ts`.
- Out of scope for phase 1: any change in `myfintech/prototyping-in-mantl`, presence, the GitHub-link prompt on accept, the "Team Player" award, Slack notices. Delete is not changed (see Task 3 note).

---

### Task 1: Migration and SQL verification

**Files:**
- Create: `supabase/migrations/20261218090000_collaboration.sql`
- Create: `supabase/tests/collaboration.sql`

**Interfaces:**
- Produces: table `public.prototype_collaborators(prototype_id, profile_id, invited_by, status, invited_at, accepted_at)`; function `public.is_prototype_editor(uuid) returns boolean`; column `public.prototypes.last_shared_by text`. Later tasks rely on these names.

- [ ] **Step 1: Confirm the current names this migration replaces**

Run: `grep -rn "Authors and owners can update comments\|Owners can add custom thumbnails\|Owners can remove custom thumbnails" supabase/migrations`
Expected: the comments policy only in `20260928130000_core_tables.sql`; the two thumbnail policies in `20261119130000_custom_thumbnails.sql`. If any other migration redefines them, stop and report.

- [ ] **Step 2: Write the migration**

Create `supabase/migrations/20261218090000_collaboration.sql`:

```sql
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
```

- [ ] **Step 3: Write the SQL verification script**

Create `supabase/tests/collaboration.sql`:

```sql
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
```

- [ ] **Step 4: Sanity-check the files**

Run: `ls supabase/migrations | tail -2 && ls supabase/tests && grep -c "is_prototype_owner" supabase/migrations/20261218090000_collaboration.sql`
Expected: the new migration listed last; `collaboration.sql` listed; the count is 3 (invite policy, remove policy, and the editor function). No SQL is run here; the user runs the script after applying the migration.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261218090000_collaboration.sql supabase/tests/collaboration.sql
git commit -m "Add collaborators, editor permission and the ownership fix (migration + SQL checks)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Types, demo store and the collaboration data layer

**Files:**
- Modify: `src/lib/types.ts` (add types and one field)
- Modify: `src/lib/demoStore.ts` (add demo collaborators and members; clear on reset)
- Create: `src/lib/collaborators.ts`
- Create: `src/lib/permissions.ts`

**Interfaces:**
- Produces (used by Tasks 3 to 5):
  - `type Collaborator`, `type CollaboratorStatus` (in `types.ts`).
  - `isOwner(prototype, userId): boolean`, `isEditor(prototype, userId, collaborators): boolean` (in `permissions.ts`).
  - `type Member = { id: string; name: string; email: string | null; avatar_url: string | null }`.
  - `useCollaboration(): { collaborators: Collaborator[]; members: Member[]; ready: boolean }`.
  - `loadCollaboration(): Promise<void>`.
  - `inviteCollaborator(prototypeId: string, profileId: string, invitedBy: string): Promise<string | null>`; `respondToInvite(prototypeId: string, profileId: string, accept: boolean): Promise<string | null>`; `removeCollaborator(prototypeId: string, profileId: string): Promise<string | null>` (each returns an error message, or null on success).
  - `acceptedFor(collaborators, prototypeId): Collaborator[]`, `pendingFor(collaborators, profileId): Collaborator[]`, `memberName(members, id): string`.

- [ ] **Step 1: Add the types**

In `src/lib/types.ts`, after the `PrototypeSummary` type (before `export type SlackUser`), add:

```ts
export type CollaboratorStatus = "pending" | "accepted" | "declined";

/** An invitation to collaborate on a prototype, and its answer. */
export type Collaborator = {
  prototype_id: string;
  profile_id: string;
  invited_by: string;
  status: CollaboratorStatus;
  invited_at: string;
  accepted_at: string | null;
};
```

And inside `PrototypeSummary`, directly after the `last_published_at?` field, add:

```ts
  /** For mantl: the GitHub login that last shared it. The owner does not change when someone else shares. */
  last_shared_by?: string | null;
```

- [ ] **Step 2: Add the demo collaborators**

In `src/lib/demoStore.ts`: change the type import line to include `Collaborator`:

```ts
import type { Collaborator, CommentAuthor, CommentRecord, PrototypeSummary, ReplyRecord, SlackChannel, SlackDirectory, SlackUser, Viewport } from "@/lib/types";
```

After the line `const githubKey = "commentor:demo:github";` add:

```ts
const collaboratorsKey = "commentor:demo:collaborators";
```

Replace the `clearDemoData` function with:

```ts
export function clearDemoData() {
  [prototypesKey, commentsKey, repliesKey, upvotesKey, collaboratorsKey].forEach((key) => window.localStorage.removeItem(key));
}
```

After `export function isDemoUser...` (the line `export function isDemoUser(userId: string) { return userId === demoProfile.id; }`), add:

```ts
// Collaboration in demo mode. The first time a prototype owned by "Demo owner"
// exists, one pending invitation for the demo member is added, so the accept
// flow can be tried without a second account.
export function listDemoCollaborators(): Collaborator[] {
  if (window.localStorage.getItem(collaboratorsKey) === null) {
    const target = read<PrototypeSummary>(prototypesKey).find((prototype) => prototype.owner_id === "demo-owner");
    if (!target) return [];
    write<Collaborator>(collaboratorsKey, [{ prototype_id: target.id, profile_id: demoProfile.id, invited_by: "demo-owner", status: "pending", invited_at: now(), accepted_at: null }]);
  }
  return read<Collaborator>(collaboratorsKey);
}

export function saveDemoCollaborators(rows: Collaborator[]) { write<Collaborator>(collaboratorsKey, rows); }

export function listDemoMembers() {
  return [
    { id: demoProfile.id, name: demoProfile.name, email: demoProfile.email, avatar_url: null as string | null },
    ...demoDirectory.users.map((person) => ({ id: person.id, name: person.name, email: null as string | null, avatar_url: person.avatar_url })),
  ];
}
```

- [ ] **Step 3: Write the permission helpers**

Create `src/lib/permissions.ts`:

```ts
import type { Collaborator, PrototypeSummary } from "@/lib/types";

type Owned = Pick<PrototypeSummary, "id" | "owner_id" | "created_by">;

/** The owner, or the member who added it. */
export function isOwner(prototype: Pick<PrototypeSummary, "owner_id" | "created_by">, userId: string | null | undefined) {
  return Boolean(userId && (userId === prototype.owner_id || userId === prototype.created_by));
}

/** The owner, or an accepted collaborator: who may edit the card's details. */
export function isEditor(prototype: Owned, userId: string | null | undefined, collaborators: Collaborator[]) {
  if (isOwner(prototype, userId)) return true;
  return Boolean(userId && collaborators.some((row) => row.prototype_id === prototype.id && row.profile_id === userId && row.status === "accepted"));
}
```

- [ ] **Step 4: Write the data layer**

Create `src/lib/collaborators.ts`:

```ts
import { useSyncExternalStore } from "react";

import { isDemoMode } from "@/lib/demoMode";
import { listDemoCollaborators, listDemoMembers, saveDemoCollaborators } from "@/lib/demoStore";
import { supabase } from "@/lib/supabase";
import type { Collaborator } from "@/lib/types";

export type Member = { id: string; name: string; email: string | null; avatar_url: string | null };
type State = { collaborators: Collaborator[]; members: Member[]; ready: boolean };

// Everyone's invitations and the member list, loaded once and kept here so
// cards, rows and dialogs read the same thing (same pattern as avatars.ts).
let state: State = { collaborators: [], members: [], ready: false };
const listeners = new Set<() => void>();

function update(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function useCollaboration(): State {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => state,
  );
}

export async function loadCollaboration() {
  if (isDemoMode) { update({ collaborators: listDemoCollaborators(), members: listDemoMembers(), ready: true }); return; }
  if (!supabase) return;
  const [rows, people] = await Promise.all([
    supabase.from("prototype_collaborators").select("*"),
    supabase.from("profiles").select("id, name, email, avatar_url").order("name"),
  ]);
  // Until the collaboration migration is applied the table is missing: nobody collaborates yet.
  update({
    collaborators: rows.error ? [] : ((rows.data ?? []) as Collaborator[]),
    members: people.error ? state.members : ((people.data ?? []) as Member[]),
    ready: true,
  });
}

const migrationMessage = "Collaboration is not set up yet: the collaboration Supabase migration must be applied.";
const friendly = (message: string) => (/prototype_collaborators|relation|schema cache/i.test(message) ? migrationMessage : message);

/** Invites a member. Returns an error message, or null when it worked. */
export async function inviteCollaborator(prototypeId: string, profileId: string, invitedBy: string): Promise<string | null> {
  if (isDemoMode) {
    const kept = listDemoCollaborators().filter((row) => !(row.prototype_id === prototypeId && row.profile_id === profileId));
    saveDemoCollaborators([...kept, { prototype_id: prototypeId, profile_id: profileId, invited_by: invitedBy, status: "pending", invited_at: new Date().toISOString(), accepted_at: null }]);
    await loadCollaboration();
    return null;
  }
  if (!supabase) return "Supabase is not configured.";
  // A declined invitation is replaced, so the owner can ask again.
  const removed = await supabase.from("prototype_collaborators").delete().eq("prototype_id", prototypeId).eq("profile_id", profileId);
  if (removed.error) return friendly(removed.error.message);
  const { error } = await supabase.from("prototype_collaborators").insert({ prototype_id: prototypeId, profile_id: profileId, invited_by: invitedBy });
  if (error) return friendly(error.message);
  await loadCollaboration();
  return null;
}

/** Accepts or declines an invitation addressed to profileId (the signed-in member). */
export async function respondToInvite(prototypeId: string, profileId: string, accept: boolean): Promise<string | null> {
  const status = accept ? "accepted" : "declined";
  if (isDemoMode) {
    saveDemoCollaborators(listDemoCollaborators().map((row) => (row.prototype_id === prototypeId && row.profile_id === profileId ? { ...row, status, accepted_at: accept ? new Date().toISOString() : null } : row)));
    await loadCollaboration();
    return null;
  }
  if (!supabase) return "Supabase is not configured.";
  const { error } = await supabase.from("prototype_collaborators").update({ status }).eq("prototype_id", prototypeId).eq("profile_id", profileId);
  if (error) return friendly(error.message);
  await loadCollaboration();
  return null;
}

/** The owner removes a collaborator, or a collaborator leaves. */
export async function removeCollaborator(prototypeId: string, profileId: string): Promise<string | null> {
  if (isDemoMode) {
    saveDemoCollaborators(listDemoCollaborators().filter((row) => !(row.prototype_id === prototypeId && row.profile_id === profileId)));
    await loadCollaboration();
    return null;
  }
  if (!supabase) return "Supabase is not configured.";
  const { error } = await supabase.from("prototype_collaborators").delete().eq("prototype_id", prototypeId).eq("profile_id", profileId);
  if (error) return friendly(error.message);
  await loadCollaboration();
  return null;
}

export const acceptedFor = (collaborators: Collaborator[], prototypeId: string) => collaborators.filter((row) => row.prototype_id === prototypeId && row.status === "accepted");
export const pendingFor = (collaborators: Collaborator[], profileId: string) => collaborators.filter((row) => row.profile_id === profileId && row.status === "pending");
export const memberName = (members: Member[], id: string) => members.find((member) => member.id === id)?.name ?? "Member";
```

- [ ] **Step 5: Typecheck and lint**

Run: `npx tsc -b && npx eslint src`
Expected: no output (both pass). Unused-export warnings do not exist here, so the new files compiling is the check.

- [ ] **Step 6: Commit**

```bash
git add src/lib/types.ts src/lib/demoStore.ts src/lib/collaborators.ts src/lib/permissions.ts
git commit -m "Add the collaboration data layer and permission helpers

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Collaborators can edit details (UI permission)

**Files:**
- Modify: `src/App.tsx` (the `owned` flag becomes `canEdit`; load collaboration)
- Modify: `src/components/EditDetailsDialog.tsx` (`isBuilder` includes collaborators)

**Interfaces:**
- Consumes: `isEditor`, `useCollaboration`, `loadCollaboration` from Task 2.

Note: the viewer's Actions menu (Edit details, tags, link, delete) is already open to every member today, and the database lets any member edit or delete a prototype row. Phase 1 does not change that. It only widens the two owner-guarded columns (thumbnail, start page) and the gallery pencil.

- [ ] **Step 1: Switch the gallery's edit flag to owner-or-collaborator**

In `src/App.tsx`, add imports next to the other `@/lib` imports (keep alphabetical order where the file does):

```ts
import { loadCollaboration, useCollaboration } from "@/lib/collaborators";
import { isEditor } from "@/lib/permissions";
```

In `usePrototypeFacts`, replace:

```ts
  // Owners (and the member who added it) can edit details straight from the gallery.
  const owned = Boolean(user && (user.id === prototype.owner_id || user.id === prototype.created_by));
```

with:

```ts
  // Owners, the member who added it, and accepted collaborators can edit details straight from the gallery.
  const { collaborators } = useCollaboration();
  const canEdit = isEditor(prototype, user?.id, collaborators);
```

Change the return line `return { owned, platform, ...` to `return { canEdit, platform, ...` (same fields otherwise). In `PrototypeCard` and `PrototypeRow` change the destructuring `const { owned, ...` to `const { canEdit, ...`, and the two uses `owned || newTabOnly ?` / `{owned ? <Button` to `canEdit || newTabOnly ?` / `{canEdit ? <Button`.

Run: `grep -n "\bowned\b" src/App.tsx`
Expected: no matches.

- [ ] **Step 2: Load the collaboration data once signed in**

In `App()` in `src/App.tsx`, directly after the line `useEffect(() => { if (user) void loadAvatarDirectory(); }, [user]);` add:

```ts
  useEffect(() => { if (user) void loadCollaboration(); }, [user]);
```

- [ ] **Step 3: Let collaborators change the thumbnail and start page**

In `src/components/EditDetailsDialog.tsx`, add imports:

```ts
import { useCollaboration } from "@/lib/collaborators";
import { isEditor } from "@/lib/permissions";
```

Replace:

```ts
  const isBuilder = Boolean(user && (user.id === prototype.owner_id || user.id === prototype.created_by));
```

with:

```ts
  // "Builder" here is the owner or an accepted collaborator: the ones who may change the thumbnail and start page.
  const { collaborators } = useCollaboration();
  const isBuilder = isEditor(prototype, user?.id, collaborators);
```

- [ ] **Step 4: Typecheck, lint, build**

Run: `npx tsc -b && npx eslint src && npx vite build 2>&1 | tail -1`
Expected: no tsc or eslint output; the build prints `built in ...`.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/components/EditDetailsDialog.tsx
git commit -m "Collaborators can edit a prototype's details from the gallery

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Invite, accept, manage, and show collaborators

**Files:**
- Create: `src/components/CollaboratorsDialog.tsx` (exports `CollaboratorsButton`)
- Create: `src/components/CollaboratorAvatars.tsx`
- Create: `src/components/InviteBanner.tsx`
- Modify: `src/pages/ViewerPage.tsx` (add the button before the Actions menu)
- Modify: `src/App.tsx` (avatars on card and row; banner on the library)

**Interfaces:**
- Consumes: everything produced by Task 2.
- Produces: `CollaboratorsButton({ prototype })`, `CollaboratorAvatars({ prototypeId })`, `InviteBanner({ prototypes })`.

- [ ] **Step 1: Write the collaborators dialog**

Create `src/components/CollaboratorsDialog.tsx`:

```tsx
import { useState } from "react";
import { Loader2, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserAvatar } from "@/components/UserIdentity";
import { acceptedFor, inviteCollaborator, memberName, removeCollaborator, useCollaboration } from "@/lib/collaborators";
import { displayName } from "@/lib/names";
import { isOwner } from "@/lib/permissions";
import type { PrototypeSummary } from "@/lib/types";

// The viewer's "Collaborators" button. Shown for a prototype shared from
// Prototyping in MANTL to its owner (who invites) and to people already on it.
export function CollaboratorsButton({ prototype }: { prototype: PrototypeSummary }) {
  const { user } = useAuth();
  const { collaborators } = useCollaboration();
  const [open, setOpen] = useState(false);
  if (prototype.source !== "mantl") return null;
  const owner = isOwner(prototype, user?.id);
  const accepted = acceptedFor(collaborators, prototype.id);
  const onIt = accepted.some((row) => row.profile_id === user?.id);
  if (!owner && !onIt) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog"><Users />Collaborators{accepted.length ? ` (${accepted.length})` : ""}</Button>
      {open ? <CollaboratorsDialog prototype={prototype} open onOpenChange={setOpen} /> : null}
    </>
  );
}

function CollaboratorsDialog({ prototype, open, onOpenChange }: { prototype: PrototypeSummary; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth();
  const { collaborators, members } = useCollaboration();
  const owner = isOwner(prototype, user?.id);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const rows = collaborators.filter((row) => row.prototype_id === prototype.id && row.status !== "declined");
  const taken = new Set([prototype.owner_id, prototype.created_by, ...collaborators.filter((row) => row.prototype_id === prototype.id && row.status !== "declined").map((row) => row.profile_id)]);
  const eligible = members.filter((member) => !taken.has(member.id));

  async function invite() {
    if (!user || !choice) return;
    setBusy("invite");
    const error = await inviteCollaborator(prototype.id, choice, user.id);
    setBusy(null);
    if (error) { toast.error(error); return; }
    toast.success(`Invited ${displayName(memberName(members, choice))}`);
    setChoice("");
  }

  async function remove(profileId: string, leaving: boolean) {
    setBusy(profileId);
    const error = await removeCollaborator(prototype.id, profileId);
    setBusy(null);
    if (error) { toast.error(error); return; }
    toast.success(leaving ? "You left this prototype" : "Removed");
    if (leaving) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Collaborators</DialogTitle>
          <DialogDescription>People who can edit {prototype.name}&rsquo;s details with you. Inviting and removing stays with the owner.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          <li className="flex items-center gap-2 text-sm text-abyss-9">
            <UserAvatar id={prototype.owner_id} name={prototype.owner_name} className="h-6 w-6 text-[10px]" />
            <span className="min-w-0 flex-1 truncate">{displayName(prototype.owner_name)}</span>
            <span className="text-xs text-abyss-5">Owner</span>
          </li>
          {rows.map((row) => {
            const name = memberName(members, row.profile_id);
            const mine = row.profile_id === user?.id;
            return (
              <li key={row.profile_id} className="flex items-center gap-2 text-sm text-abyss-9">
                <UserAvatar id={row.profile_id} name={name} className="h-6 w-6 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{displayName(name)}</span>
                <span className="text-xs text-abyss-5">{row.status === "pending" ? "Invited" : "Collaborator"}</span>
                {owner || mine ? (
                  <Button variant="ghost" size="sm" className="min-h-7 px-2" aria-label={mine ? "Leave this prototype" : `Remove ${displayName(name)}`} title={mine ? "Leave" : "Remove"} disabled={busy === row.profile_id} onClick={() => void remove(row.profile_id, mine)}>
                    {busy === row.profile_id ? <Loader2 className="animate-spin" /> : <X />}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {owner ? (
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="collaborator-choice">Invite a member</label>
            <select id="collaborator-choice" value={choice} onChange={(event) => setChoice(event.target.value)} className="h-9 min-w-0 flex-1 rounded border border-carbon-3 bg-abyss-0 px-2 text-sm text-abyss-9">
              <option value="">Choose a member…</option>
              {eligible.map((member) => <option key={member.id} value={member.id}>{displayName(member.name)}{member.email ? ` (${member.email})` : ""}</option>)}
            </select>
            <Button onClick={() => void invite()} disabled={!choice || busy === "invite"}>{busy === "invite" ? <Loader2 className="animate-spin" /> : <UserPlus />}Invite</Button>
          </div>
        ) : null}
        <p className="text-xs text-abyss-5">Syncing code between collaborators arrives in a later update. For now collaborators share the card: name, description, tags, thumbnail and start page.</p>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Write the avatar stack**

Create `src/components/CollaboratorAvatars.tsx`:

```tsx
import { UserAvatar } from "@/components/UserIdentity";
import { acceptedFor, memberName, useCollaboration } from "@/lib/collaborators";
import { displayName } from "@/lib/names";

// A "+" and up to three small avatars after the owner's name on a card or row.
export function CollaboratorAvatars({ prototypeId }: { prototypeId: string }) {
  const { collaborators, members } = useCollaboration();
  const people = acceptedFor(collaborators, prototypeId);
  if (!people.length) return null;
  const names = people.map((row) => displayName(memberName(members, row.profile_id)));
  return (
    <span className="flex shrink-0 items-center" title={`With ${names.join(", ")}`}>
      <span aria-hidden className="mr-1">+</span>
      {people.slice(0, 3).map((row) => <UserAvatar key={row.profile_id} id={row.profile_id} name={memberName(members, row.profile_id)} className="-ml-1 h-5 w-5 text-[10px] ring-2 ring-abyss-0 first:ml-0" />)}
      {people.length > 3 ? <span className="ml-1">+{people.length - 3}</span> : null}
    </span>
  );
}
```

- [ ] **Step 3: Write the invitation banner**

Create `src/components/InviteBanner.tsx`:

```tsx
import { useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { memberName, pendingFor, respondToInvite, useCollaboration } from "@/lib/collaborators";
import { displayName } from "@/lib/names";
import type { PrototypeSummary } from "@/lib/types";

// Shown at the top of the library while someone has invited you to collaborate.
export function InviteBanner({ prototypes }: { prototypes: PrototypeSummary[] }) {
  const { user } = useAuth();
  const { collaborators, members } = useCollaboration();
  const [busy, setBusy] = useState<string | null>(null);
  const pending = user ? pendingFor(collaborators, user.id) : [];
  if (!user || !pending.length) return null;

  async function answer(prototypeId: string, accept: boolean) {
    if (!user) return;
    setBusy(prototypeId);
    const error = await respondToInvite(prototypeId, user.id, accept);
    setBusy(null);
    if (error) toast.error(error);
    else toast.success(accept ? "You are now a collaborator" : "Invitation declined");
  }

  return (
    <div className="mb-6 space-y-2">
      {pending.map((row) => {
        const prototype = prototypes.find((candidate) => candidate.id === row.prototype_id);
        if (!prototype) return null;
        return (
          <div key={row.prototype_id} className="pixel-notch flex flex-wrap items-center justify-between gap-3 border-2 border-marine-2 bg-marine-0 p-3 text-sm text-abyss-9">
            <span><strong>{displayName(memberName(members, row.invited_by))}</strong> invited you to collaborate on <strong>{prototype.name}</strong>.</span>
            <span className="flex items-center gap-2">
              <Button size="sm" onClick={() => void answer(row.prototype_id, true)} disabled={busy === row.prototype_id}>Accept</Button>
              <Button size="sm" variant="secondary" onClick={() => void answer(row.prototype_id, false)} disabled={busy === row.prototype_id}>Decline</Button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 4: Wire the three pieces into the app**

In `src/pages/ViewerPage.tsx`, add the import `import { CollaboratorsButton } from "@/components/CollaboratorsDialog";` and, using the unique text `<PrototypeActionsMenu prototype={prototype}`, put the button directly before it so it reads `<CollaboratorsButton prototype={prototype} /><PrototypeActionsMenu prototype={prototype}`. (The line is very long; do the replacement with a script, not by hand:)

```bash
python3 - <<'EOF'
p='src/pages/ViewerPage.tsx'
s=open(p).read()
a='<PrototypeActionsMenu prototype={prototype}'
assert s.count(a)==1
s=s.replace(a,'<CollaboratorsButton prototype={prototype} />'+a,1)
imp='import { PrototypeActionsMenu } from "@/components/PrototypeActionsMenu";'
assert s.count(imp)==1
s=s.replace(imp,'import { CollaboratorsButton } from "@/components/CollaboratorsDialog";\n'+imp,1)
open(p,'w').write(s)
EOF
```

In `src/App.tsx`, add imports `import { CollaboratorAvatars } from "@/components/CollaboratorAvatars";` and `import { InviteBanner } from "@/components/InviteBanner";`, then:

```bash
python3 - <<'EOF'
p='src/App.tsx'
s=open(p).read()
owner='<span className="truncate" title={prototype.source === "mantl" && prototype.source_meta?.author ? `Shared from GitHub as ${prototype.source_meta.author}` : undefined}>{displayName(prototype.owner_name)}</span>'
assert s.count(owner)==2, s.count(owner)
s=s.replace(owner, owner+'\n          <CollaboratorAvatars prototypeId={prototype.id} />')
banner='<div className="mb-6 grid gap-4 sm:grid-cols-3">'
assert s.count(banner)==1
s=s.replace(banner,'<InviteBanner prototypes={prototypes} />\n\n        '+banner,1)
open(p,'w').write(s)
EOF
```

- [ ] **Step 5: Typecheck, lint, build**

Run: `npx tsc -b && npx eslint src && npx vite build 2>&1 | tail -1`
Expected: no tsc or eslint output; `built in ...`.

- [ ] **Step 6: Try it in demo mode**

Run: `VITE_DEV_AUTH_BYPASS=true npx vite --port 5196 --strictPort` and open http://localhost:5196/. Check:
1. A banner reads "Demo owner invited you to collaborate on …" with Accept and Decline.
2. Click Accept: the banner goes away; that prototype's card shows a small "+" and your avatar after "Demo owner"; its thumbnail/pencil now appear for you.
3. Open that prototype (it must be a `source: mantl` one; the demo seeds may be manual, in which case set one with `localStorage` or skip to step 4 using a MANTL demo row). Expected: a "Collaborators (1)" button before Actions.
4. As owner of a MANTL demo prototype, open Collaborators, invite "Demo reviewer", see "Invited", remove them.
If no demo prototype has `source: "mantl"`, note that in the PR as "viewer button not exercised in demo" and do not fake it.

- [ ] **Step 7: Commit**

```bash
git add src/components/CollaboratorsDialog.tsx src/components/CollaboratorAvatars.tsx src/components/InviteBanner.tsx src/pages/ViewerPage.tsx src/App.tsx
git commit -m "Invite, accept and manage collaborators; show them on cards

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Window Shopper skips prototypes you collaborate on

**Files:**
- Modify: `src/lib/awards.ts:191-206` (`computeMemberStats`)
- Modify: `src/components/ProfileDialog.tsx:69`

**Interfaces:**
- Consumes: `useCollaboration` from Task 2.
- Changes: `computeMemberStats(userId, prototypes, activity, joinedAt?, now = Date.now(), collaborating: ReadonlySet<string> = new Set())`.

- [ ] **Step 1: Add the parameter and use it**

In `src/lib/awards.ts`, change the signature line to:

```ts
export function computeMemberStats(userId: string | undefined, prototypes: PrototypeSummary[], activity: MemberActivity, joinedAt?: string, now = Date.now(), collaborating: ReadonlySet<string> = new Set()): MemberStats {
```

and replace the `othersViewed` line with:

```ts
    othersViewed: new Set(activity.viewedPrototypeIds.filter((id) => !ownedIds.has(id) && !collaborating.has(id))).size,
```

- [ ] **Step 2: Pass the collaborating ids from the profile**

In `src/components/ProfileDialog.tsx`, add `import { useCollaboration } from "@/lib/collaborators";`. In `ProfileBody`, replace the `statuses` line:

```ts
  const statuses = useMemo(() => evaluateAwards(computeMemberStats(user?.id, prototypes, activity, user?.created_at)), [prototypes, activity, user?.id]);
```

with:

```ts
  const { collaborators } = useCollaboration();
  // Prototypes you collaborate on are not "built by someone else", so opening them does not count for Window Shopper.
  const collaborating = useMemo(() => new Set(collaborators.filter((row) => row.profile_id === user?.id && row.status === "accepted").map((row) => row.prototype_id)), [collaborators, user?.id]);
  const statuses = useMemo(() => evaluateAwards(computeMemberStats(user?.id, prototypes, activity, user?.created_at, Date.now(), collaborating)), [prototypes, activity, user?.id, user?.created_at, collaborating]);
```

- [ ] **Step 3: Typecheck, lint**

Run: `npx tsc -b && npx eslint src`
Expected: no output.

- [ ] **Step 4: Commit**

```bash
git add src/lib/awards.ts src/components/ProfileDialog.tsx
git commit -m "Window Shopper skips prototypes you collaborate on

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: register-prototype keeps the owner and records who shared

**Files:**
- Modify: `supabase/functions/register-prototype/index.ts` (the lookup `select`, `source_meta.author`, a new `last_shared_by` field)

**Interfaces:**
- Consumes: migration column `last_shared_by` (Task 1). Deploy only after the migration.

- [ ] **Step 1: Read the owner and author of an existing row**

Replace the lookup select:

```ts
      .select("id, archived_at, thumbnail_url, asleep_at")
```

with:

```ts
      .select("id, archived_at, thumbnail_url, asleep_at, owner_id, source_meta")
```

- [ ] **Step 2: Keep the original author, record the sharer**

Just above `const fields = {`, add:

```ts
    // Once a prototype has an owner, a later share (by a collaborator, say)
    // does not change its author: the owner stays the owner. Who shared this
    // time goes in last_shared_by.
    const previousAuthor = (existing?.source_meta as { author?: string } | null | undefined)?.author;
    const author = existing?.owner_id && previousAuthor ? previousAuthor : payload.author;
```

In `fields`, change `author: payload.author,` inside `source_meta` to `author,` and add a top-level `last_shared_by: payload.author,` directly after `owner_name: payload.author,`.

- [ ] **Step 3: Confirm the edit reads correctly**

Run: `grep -n "last_shared_by\|previousAuthor\|owner_id, source_meta" supabase/functions/register-prototype/index.ts`
Expected: four matches: the select, `previousAuthor`, the `author` constant use, and `last_shared_by`.

There is no Deno in this repo's tooling; the function is not type-checked locally (as with the existing functions). Say so in the PR.

- [ ] **Step 4: Commit**

```bash
git add supabase/functions/register-prototype/index.ts
git commit -m "register-prototype: keep the owner on a later share and record who shared

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Updates entry, final checks, pull request

**Files:**
- Modify: `src/lib/updates.ts` (new entry at the top of `systemUpdates`)

- [ ] **Step 1: Add the Updates entry**

In `src/lib/updates.ts`, insert as the first element of `systemUpdates`:

```ts
  {
    id: "2026-12-18-collaborators",
    date: "2026-12-18",
    title: "Collaborators on MANTL prototypes",
    changes: [
      { kind: "new", text: "Owners of a prototype shared from Prototyping in MANTL can invite teammates from its page (the Collaborators button). Invitations show at the top of the library, where you can accept or decline." },
      { kind: "new", text: "Collaborators can edit the prototype’s details, thumbnail and start page, and small avatars after the owner’s name show who is working on it." },
      { kind: "improved", text: "Prototypes you collaborate on no longer count toward Window Shopper, since you are one of their builders." },
      { kind: "fixed", text: "When someone else shares a prototype again from Prototyping in MANTL, it stays with its owner instead of moving to whoever shared last." },
    ],
  },
```

- [ ] **Step 2: Full checks from a fresh clone of the branch**

```bash
git add src/lib/updates.ts && git commit -m "Add the collaborators entry to the Updates drawer

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git push -u origin HEAD
cd .. && rm -rf chk-collab && gh repo clone TrevorByron/alkami-prototypes-library chk-collab -- -q -b "$(git -C spec branch --show-current)" && cd chk-collab && npm ci --silent && node_modules/.bin/tsc -b && node_modules/.bin/eslint src && node_modules/.bin/vite build 2>&1 | grep -E "built in|rror"
```
Expected: no tsc or eslint output; `built in ...`. If any fails, stop and fix before opening the PR.

- [ ] **Step 3: Open the pull request**

Title: "Collaborators on MANTL prototypes (phase 1)". Body must list, in order: what it does; **Deploy order** (1. apply `20261218090000_collaboration.sql`, 2. run `supabase/tests/collaboration.sql` in the SQL editor and confirm seven PASS notices, 3. deploy `register-prototype`, 4. merge); what was verified (tsc, eslint, build from a fresh clone, the demo-mode walk-through) and what was not (the SQL script and Edge Function have not been run against Supabase; the viewer button needs a real MANTL prototype); the spec link; and end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Open with `gh pr create`, then bind it with the `ccd_pr` tools as in earlier PRs.

---

## Spec coverage check

| Spec requirement (Part 2 / phase 1) | Task |
|---|---|
| Collaborators table with pending, accepted, declined; RLS as specified | 1 |
| `is_prototype_editor`; thumbnail and start-page guards and storage policies switched to it | 1 |
| Editor can edit details; delete, invite, remove stay with the owner | 1, 3 (delete unchanged, see Task 3 note) |
| Ownership fix: owner set once; `last_shared_by`; link flow still works | 1, 6 |
| Invite dialog, collaborators section, avatars on card and row, invite banner, Leave | 4 |
| Window Shopper skips collaborated prototypes | 5 |
| Pinned description comment editable by a collaborator | 1 (comments policy) |
| Accepting prompts for a GitHub link | Deferred to phase 2 (it matters only once syncing pushes code) |
| Presence table, `collab-activity`, the card's "synced" line | Phase 3 |

Known gaps, stated rather than hidden: the viewer's Actions menu and the database already let any member edit or delete any prototype; this plan does not tighten that (it would be a separate change). `owner_name` no longer refreshes on a later share if the owner renames themself in their profile.
