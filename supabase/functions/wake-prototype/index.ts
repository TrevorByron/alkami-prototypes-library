// Called by the Prototyping in MANTL gallery's 404 page when someone opens a
// prototype whose preview was put to sleep. The Pages site is static and
// cannot hold a GitHub token, so it asks here, and this starts the
// repository's wake.yml workflow, which rebuilds the preview (about 15 min).
// POST {"name": "<gallery name>"} → { status: "waking" | "already-waking" | "awake" }.
//
// Nobody is signed in here, so this is deployed with --no-verify-jwt. Browsers
// are limited to the PAGES_ORIGIN origin. It starts the workflow only for a
// prototype that is asleep, and at most once every 20 minutes per prototype;
// register-prototype clears both once the preview is back.
//
// Secrets: GITHUB_ACTIONS_TOKEN, a fine-grained token on that one repository
// with Actions: write. MANTL_REPOSITORY overrides the repository name.
import { adminClient, pagesCors, pagesJson, readName } from "../_shared/mantl.ts";

const REPOSITORY = (Deno.env.get("MANTL_REPOSITORY") ?? "myfintech/prototyping-in-mantl").trim();
const WORKFLOW = "wake.yml";
const RETRY_MS = 20 * 60 * 1000;

Deno.serve(async (request) => {
  const { headers, allowed } = pagesCors(request);
  if (request.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
  if (request.method !== "POST") return pagesJson(headers, { error: "POST only" }, 405);
  if (!allowed) return pagesJson(headers, { error: "Not allowed from this site" }, 403);

  const name = await readName(request);
  if (!name) return pagesJson(headers, { error: "name must be a lowercase slug" }, 400);

  const token = Deno.env.get("GITHUB_ACTIONS_TOKEN")?.trim();
  if (!token) return pagesJson(headers, { error: "Waking is not set up yet (no GITHUB_ACTIONS_TOKEN)." }, 503);

  const admin = adminClient();
  if (!admin) return pagesJson(headers, { error: "Supabase is not configured" }, 500);

  const sourceKey = `proto/${name}`;
  const now = new Date();
  const retryBefore = new Date(now.getTime() - RETRY_MS).toISOString();

  // Claim the wake in one statement, so two visitors at once start it once.
  const { data: claimed, error: claimError } = await admin
    .from("prototypes")
    .update({ wake_requested_at: now.toISOString() })
    .eq("source", "mantl")
    .eq("source_key", sourceKey)
    .is("archived_at", null)
    .not("asleep_at", "is", null)
    .or(`wake_requested_at.is.null,wake_requested_at.lt."${retryBefore}"`)
    .select("id")
    .maybeSingle();
  if (claimError) return pagesJson(headers, { error: claimError.message }, 500);

  if (!claimed) {
    const { data: row, error } = await admin
      .from("prototypes")
      .select("asleep_at, archived_at, wake_requested_at")
      .eq("source", "mantl")
      .eq("source_key", sourceKey)
      .maybeSingle();
    if (error) return pagesJson(headers, { error: error.message }, 500);
    if (!row || row.archived_at) return pagesJson(headers, { error: "There is no such prototype." }, 404);
    if (!row.asleep_at) return pagesJson(headers, { status: "awake" });
    return pagesJson(headers, { status: "already-waking", requested_at: row.wake_requested_at });
  }

  const dispatch = await fetch(`https://api.github.com/repos/${REPOSITORY}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "alkami-prototypes",
    },
    body: JSON.stringify({ ref: "main", inputs: { name } }),
  });
  if (!dispatch.ok) {
    // Let the next visitor try again straight away.
    await admin.from("prototypes").update({ wake_requested_at: null }).eq("id", claimed.id);
    return pagesJson(headers, { error: `GitHub refused to start the wake workflow (HTTP ${dispatch.status}).` }, 502);
  }
  return pagesJson(headers, { status: "waking", requested_at: now.toISOString() });
});
