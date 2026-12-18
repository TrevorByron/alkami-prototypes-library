# Prototype collaboration: design

Status: draft for review. Nothing here is built.
Spans two repos: this library (`TrevorByron/alkami-prototypes-library`) and
`myfintech/prototyping-in-mantl` (the MANTL repo). The team can change both.

## Goal

Two people work on one MANTL prototype at the same time, sometimes on the same
screen, without overwriting each other. It should feel as close to Figma as a
code-based prototype allows. Publishing to the gallery stays a deliberate act.

Out of scope: live cursors or typing (true real-time editing needs a hosted
shared workspace, a different product); enforcing the collaborator list with
GitHub branch rules; collaborators on hand-added link prototypes; Slack invite
notices; a "Team Player" award. These can follow.

## How things work today (verified by reading both repos)

- A MANTL prototype is a git branch, `proto/<name>`, in the MANTL repo. "Share
  this" runs `scripts/publish-prototype.mjs`: it commits everything and pushes
  that branch. A rejected push stops with "pick another name or ask the
  maintainer to help merge", so a second person cannot publish to a branch the
  first one has pushed.
- Each push builds the preview and publishes it to one shared GitHub Pages
  site (`publish-site.yml`, which updates a single-commit `site` branch). Pages
  is near its 1 GB limit, which is why previews now sleep when idle.
- The preview build stamps `author` with `github.actor`. `register-prototype`
  overwrites `owner_name` and `source_meta.author` from it on every share, and
  the `apply_github_owner` trigger hands the row to the member linked to that
  login. A collaborator's publish would therefore take ownership.
- Ownership checks use `is_prototype_owner()` (owner, creator, or Slack-linked
  owner) in the thumbnail and start-page guard triggers and storage policies.
- The library never holds the prototype's code. Git does the merging.

## Principles

1. Integrate often, release on purpose. Small, frequent merges keep conflicts
   small; publishing the gallery preview stays an explicit "share this".
2. Never rewrite shared history: merge, never force-push, never rebase shared
   work. Every sync is a merge commit that can be reverted.
3. Only changes that build are shared.
4. Collaboration is opt-in. A prototype with no collaborator behaves exactly as
   it does today.
5. GitHub write access is the real permission. The collaborator list is the
   invitation and display layer.

## Part 1: MANTL repo

### Branches
- `proto/<name>`: the published branch, as today. Only "share this" updates it.
- `wip/<name>`: the shared working branch. Created when the first collaborator
  joins. Syncs land here. It is outside `proto/`, so saving never starts a
  preview build. (To confirm in the workflows: which branch names trigger
  `build-preview.yml`.)

### Commands
- `join <name>`: gives a collaborator a real clone of the branch with history.
  The "Build on this" zip has no history and cannot be merged back.
- `sync`: see below.
- `share`: sync, merge `wip/<name>` into `proto/<name>`, push, and let the
  existing publish run. If someone shared in between, it fetches and retries.

### Sync
1. Commit the finished task locally. If the prototype does not build
   mid-task, wait for a safe point.
2. Fetch `wip/<name>`.
3. If nobody else pushed: push and finish (the common case).
4. Otherwise merge their work into yours.
5. Run the build and the existing smoke check. A clean text merge can still
   break the prototype. Do not push until both pass.
6. Plain push, never force. If rejected, fetch and repeat, a few tries.
7. Send a presence ping to the library (who, which screens or files changed).

### Conflicts
- Auto-resolve the easy cases (different imports, edits in different parts of
  a file) and say so in one line.
- Real conflicts: Claude reads both sides' changes and commit messages, merges
  them, and explains in plain language ("Dana added a term slider and
  relabelled the rate; you moved the summary card; I kept both"). The person
  confirms in the local preview before anything is pushed.
- If Claude cannot tell what each side meant, it asks.
- Regenerate the lockfile instead of merging it. For binary files, ask which to
  keep. For a delete-versus-edit, ask.

### Drift rules (in the repo's Claude instructions)
- Sync at the start of a session and before each new task; sync after each
  finished task.
- "Behind" means the other person pushed since your last sync. With nothing to
  merge, nothing is forced.
- Allow up to 2 finished tasks or about an hour behind. On the next task, or at
  the hour, force a sync.
- Overlap tightens it: if their changes touch files you are about to edit,
  sync first with no grace period.
- One snooze ("not now"); the second request is forced.
- Never force a merge mid-task, and never pull in changes that do not build.

### Failure handling
- GitHub unreachable: keep working locally; the counter keeps counting; the
  forced sync is skipped with a warning.
- Build keeps failing after a merge: stop, say what and where, push nothing.
- `check-template-boundary` may block a sync that touches protected paths. To
  confirm how it applies before building.

### Solo prototypes
The sync check ("does anyone else work on this?") must return no and change
nothing. A test proves solo sharing is untouched.

## Part 2: this library

### Data
- `prototype_collaborators(prototype_id, profile_id, invited_by, status,
  invited_at, accepted_at)`; status is pending, accepted or declined; unique on
  (prototype, profile). RLS: members read; the owner invites and removes; the
  invitee accepts, declines or leaves.
- `is_prototype_editor(uuid)`: the owner or an accepted collaborator. Used for
  the card's details: name, description, tags, thumbnail, start page. Delete,
  invite, remove and awards stay owner-only.
  Changing the thumbnail and start-page guard triggers and the storage
  policies from `is_prototype_owner` to the editor check needs care: each is
  re-verified, because an earlier migration mistake deleted files from main.
- `prototypes.last_shared_by`: who last published.
- `prototype_presence(prototype_id, profile_id, summary, areas, synced_at)`:
  one row per person.

### Ownership fix
`apply_github_owner` and `register-prototype` set the owner and
`source_meta.author` only on first claim. Later shares record `last_shared_by`
and leave the owner alone. The "link your GitHub login and get your earlier
prototypes" path (`link_github_login`, which updates rows whose owner is null)
is tested explicitly.

### Presence function
`collab-activity` accepts a sync ping from a laptop. Laptops cannot hold the
shared secret, so the function verifies the sender's GitHub token, checks write
access to the MANTL repo, maps the login to a linked member, and checks that
member is the owner or an accepted collaborator. It upserts their presence
row.

### Interface
Invite dialog on the prototype page (owner); a collaborators section; avatars
on the card and row; "Sam synced 2 min ago, loan screen" from recent presence;
an invite banner for pending invites; Leave. Accepting prompts for a GitHub
link when there is none. "Last updated" keeps moving only on real publishes.

### Awards
Window Shopper skips prototypes you collaborate on. Owner-only credit stays.

## Build order
1. Library groundwork: ownership fix and `last_shared_by`, collaborators table,
   invite and accept UI, avatars, editor permission, the Window Shopper
   change. Needs no MANTL change and is useful alone.
2. MANTL: `join`, `sync`, `wip/<name>`, the Claude rules, the solo no-op test.
3. Presence: `collab-activity` and the card line.
4. Later: branch-rule enforcement, Slack invites, hand-added collaborators,
   "Team Player".

## Testing
- Phase 1: demo mode plus SQL checks of each permission rule.
- Phase 2: a scratch repo with two clones, scripted: no conflict; clean merge
  that breaks the build; same-line conflict; push race; binary file; solo
  prototype.
- Deploy steps for the user: a Supabase migration (phase 1) and an edge
  function deploy (phase 3).

## Risks
- Build churn is contained by separating saving from publishing.
- AI conflict resolution can pick the wrong side: mitigated by build and smoke
  checks, a plain-language summary, local preview, and undo.
- The collaborator list is advisory until branch rules enforce it.
- Pages size grows with the number of prototypes, not collaborators. Repo size
  can grow if large binaries are committed repeatedly: cap synced file size.
- The publish workflow updates one shared branch with limited retries; a
  burst of publishes could queue, which separate saving avoids.
- Not verified: actual repo size and Actions usage.

## Open questions
- Which branch patterns trigger `build-preview.yml`.
- How `check-template-boundary` treats synced files.
- Whether a collaborator may also share (publish), or only the owner.
