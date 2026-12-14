# Alkami Prototypes

Alkami Prototypes is a shared internal review space for hosted prototypes. Teams can sign in with an Alkami email magic link, discover prototypes built by teammates, open a prototype in a controlled viewer, capture screenshot-based feedback, and discuss it in threads. Slack identity and notifications remain optional for a future integration.

## Local setup

Requirements: Node.js 22+ and a Supabase project.

```sh
cp .env.example .env
npm install
npm run dev
```

Set the public browser values in `.env`:

```sh
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<supabase-anon-key>
VITE_ALLOWED_EMAIL_DOMAIN=alkami.com
VITE_SLACK_NOTIFICATIONS_ENABLED=false
```

Open `http://127.0.0.1:5173/#/signin` after starting Vite. Restart Vite after changing environment values.

## Supabase and access setup

1. In Supabase Auth, keep Email enabled for Magic Links and add the local/public app URL to the allowed redirect URLs.
2. Apply the migrations with `supabase db push`, including `20260928170000_email_auth.sql`, `20260929090000_backfill_email_profiles.sql`, and `20260929100000_comment_snapshots.sql`. The auth trigger fails closed when the email domain does not match the configured Alkami domain.
3. The migration defaults to `alkami.com`. If the company domain ever changes, update the `ALLOWED_EMAIL_DOMAIN` Supabase Vault secret used by the database trigger and the matching Edge Function secret. The browser-side `VITE_ALLOWED_EMAIL_DOMAIN` is only a UX convenience; the database trigger is the security boundary.
4. Slack is intentionally optional. When approval is available later, configure these Edge Function secrets and set `VITE_SLACK_NOTIFICATIONS_ENABLED=true`:

   - `ALLOWED_EMAIL_DOMAIN`
   - `APP_ORIGIN` — the origin allowed by `check-embed` for frame ancestor checks
   - `APP_URL` — the public app URL used in Slack deep links
   - `SLACK_BOT_TOKEN`

   The Slack bot needs permission to list users/channels, post messages, reply in threads, and add the `white_check_mark` reaction. Slack-specific profile fields and prototype channel fields remain nullable so Slack can be added later without changing comment ownership.

The `check-embed` Edge Function decides whether a prototype can be shown in the live frame or should open in a new tab. If it has not been deployed yet, the Add prototype dialog falls back safely to new-tab mode so a prototype can still be added.

## Prototypes from Prototyping in Mantl

Prototypes shared from [myfintech/prototyping-in-mantl](https://github.com/myfintech/prototyping-in-mantl) (`pnpm share`) appear here on their own. Its `publish-site.yml` workflow calls the `register-prototype` Edge Function after each publish; the function upserts one row per shared branch (`source = 'mantl'`, `source_key = proto/<name>`), so re-sharing updates the same prototype and keeps its comments, and archiving sets `archived_at` instead of deleting. Rows are owned by a service account (`prototyping-in-mantl@alkami.com`, created on first use). The previews live on a private GitHub Pages site, so the viewer shows its sign-in card first.

Setup, once:

1. Apply `20261023100000_mantl_source.sql`.
2. Deploy the function **without JWT verification**: `npx supabase functions deploy register-prototype --no-verify-jwt --project-ref <ref>` (the CI job does this too).
3. Add the Edge Function secret `MANTL_REGISTER_SECRET` (any long random string) and make sure `APP_URL` is set.
4. In the GitHub repository, add the secrets `ALKAMI_PROTOTYPES_REGISTER_URL` (`https://<ref>.supabase.co/functions/v1/register-prototype`) and `ALKAMI_PROTOTYPES_REGISTER_SECRET` (the same string).

GitHub logins and Alkami sign-ins are linked by the members themselves. Shared prototypes only carry the GitHub login that pushed them (`source_meta.author`), so when a login looks like the signed-in member's name (Trevor Borden and `TrevorByron`), the library asks "Is this you?" once. Yes calls `link_github_login`, which hands that login's prototypes to the member, and the `apply_github_owner` trigger does the same for everything it shares later (their name on the card, under Mine, theirs to edit). No is remembered in `github_identities` and never asked again. The guess lives in `src/lib/githubMatch.ts`. Apply `20261119090000_github_identities.sql` to turn it on; until then the prompt never shows.

Downloads from that repository (the template zip and each prototype's "Build on this" copy) go through the `download-asset` Edge Function, so any signed-in member can download them without a GitHub account: the repository is internal to the GitHub organisation, and its release links answer "Not Found" to anyone else. The function asks GitHub for a short-lived signed link with a read-only token and the browser downloads from GitHub directly.

5. Deploy `download-asset` normally (JWT verification on): `npx supabase functions deploy download-asset --project-ref <ref>`.
6. Add the Edge Function secret `GITHUB_ASSET_TOKEN`: a GitHub token that can read that repository's releases. A fine-grained personal access token limited to `myfintech/prototyping-in-mantl` with Contents: read is enough; `MANTL_REPOSITORY` overrides the repository name. Without the secret the buttons fall back to the plain GitHub links.

### Sleep for idle previews

The repository's GitHub Pages site has a 1 GB limit, so a preview nobody has opened for 30 days is put to sleep (taken down; its row, comments, handoff notes and code stay). Opening it wakes it in about 15 minutes. The Pages site is static and cannot hold a GitHub token, so the waking goes through here. Three more Edge Functions, all deployed **without JWT verification** (nobody is signed in when they are called):

| Function | Called by | What it does |
|---|---|---|
| `record-view` | the Pages site, on every preview open (`navigator.sendBeacon`) | `POST {"name"}` (JSON or `text/plain`) moves `last_viewed_at` forward, at most once an hour. 204, or 404 for an unknown name. Browsers only from `PAGES_ORIGIN`. |
| `prototype-activity` | the daily `sleep-idle.yml` workflow | `GET` with `x-register-secret: MANTL_REGISTER_SECRET` returns `{ prototypes: [{ name, last_viewed_at, asleep_at, last_published_at }] }` for live (not archived) MANTL prototypes. If it does not answer 200, the workflow sleeps nothing. |
| `wake-prototype` | the gallery's 404 page | `POST {"name"}` starts the repository's `wake.yml` (`workflow_dispatch` on `main`, input `name`) if the prototype is asleep and no wake was started in the last 20 minutes. Answers `{ status: "waking" \| "already-waking" \| "awake" }`. Browsers only from `PAGES_ORIGIN`. |

`register-prototype` takes an optional `asleep` boolean: `true` (from the sleep workflow) sets `asleep_at`, `false` (after a wake or a re-share) clears `asleep_at` and `wake_requested_at`. Left out, it changes neither, so ordinary publishes leave the sleep state alone. Opening a MANTL prototype's page here also counts as a view (the `record_prototype_view` RPC, called from `recordView`), and its card, list row and page say "Asleep: opening wakes it (about 15 min)", or "Waking up" for 20 minutes after a wake.

7. Apply `20261211090000_prototype_sleep.sql` (adds `last_viewed_at`, `asleep_at` and `wake_requested_at`, starts every MANTL row's `last_viewed_at` at its last share or last view, and adds `record_prototype_view`).
8. Add the Edge Function secrets:
   - `PAGES_ORIGIN`: the Pages site's origin, scheme and host only, no path (for example `https://<id>.pages.github.io`). Several may be given, comma-separated.
   - `GITHUB_ACTIONS_TOKEN`: a fine-grained personal access token limited to `myfintech/prototyping-in-mantl` with **Actions: read and write** and nothing else. `MANTL_REPOSITORY` overrides the repository name here too.
9. Deploy (and redeploy `register-prototype`, which now accepts `asleep`):

   ```bash
   npx supabase functions deploy register-prototype --no-verify-jwt --project-ref <ref>
   npx supabase functions deploy record-view --no-verify-jwt --project-ref <ref>
   npx supabase functions deploy prototype-activity --no-verify-jwt --project-ref <ref>
   npx supabase functions deploy wake-prototype --no-verify-jwt --project-ref <ref>
   ```
10. In the GitHub repository, the sleep workflow reads `https://<ref>.supabase.co/functions/v1/prototype-activity` with the existing `ALKAMI_PROTOTYPES_REGISTER_SECRET`; the Pages site calls `record-view` and `wake-prototype` at the same base URL.

## Deploying to GitLab Pages

The default branch publishes the Vite build through the `pages` job. The Vite base path is derived from `CI_PAGES_URL`, so project Pages URLs work without a SPA fallback.

Add these GitLab CI variables before deploying:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_PROJECT_REF`
- `SUPABASE_ACCESS_TOKEN`

The `deploy-functions` job is manual and deploys every Edge Function: `check-embed`, `slack-directory`, `notify-slack` and `download-asset` with JWT verification, and `register-prototype`, `record-view`, `prototype-activity` and `wake-prototype` without it. Function secrets are configured in Supabase, never in GitLab source files.

## Review flow

- Add a URL and blur the field to run `check-embed`.
- `example.com` should be eligible for a live frame; sites that reject framing, such as GitHub, are marked new-tab-only.
- The comments panel is visible by default with a general comment composer at the top and a scrollable YouTube-style conversation below. Replies stay nested under the comment they belong to.
- A comment can include an optional image attachment. Reviewers can use the attachment button or drag an image onto the comment input; it previews before posting and appears inline with the comment afterward.
- Attachments upload to a private Supabase Storage bucket; no screen-sharing permission, iframe bridge, or DOM access is involved.
- General comments can be posted from the persistent comments panel. They have no screenshot or page association and remain visible across the prototype.
- Replies, resolve/reopen, and Slack notifications are non-blocking follow-up actions after the database write succeeds.

## Known limits

- Images must be selected by the reviewer and are limited to 10 MB in the composer.
- Some SSO prototypes cannot be authenticated inside an iframe. The viewer provides a popup sign-in flow and a new-tab fallback.
- Safari and Firefox may still require opening SSO-heavy prototypes in a new tab.
- The iframe sandbox intentionally does not allow top-level navigation.
- No prototype-side bridge, selector tagging, or DOM inspection is required.

- Automatic screen capture, drawing tools, @mentions, email, per-prototype permissions, and Slack interactive buttons are out of scope for this MVP.
- Slack failures show a toast after the review write; they do not roll back the comment, reply, or status change.
