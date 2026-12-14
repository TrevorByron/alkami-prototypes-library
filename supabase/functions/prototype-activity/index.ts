// Read by the Prototyping in MANTL daily sleep workflow (sleep-idle.yml): when
// each live prototype was last opened, and which are already asleep. If this
// answers anything but 200, the workflow puts nothing to sleep.
//
// GET with x-register-secret: MANTL_REGISTER_SECRET (the same secret the
// publish workflow sends to register-prototype). Deployed with --no-verify-jwt.
//
// { prototypes: [{ name, last_viewed_at, asleep_at, last_published_at }] }
// Archived prototypes (taken down by their owner) are left out.
import { json } from "../_shared/auth.ts";
import { adminClient, hasRegisterSecret } from "../_shared/mantl.ts";

type Row = { source_key: string; last_viewed_at: string | null; asleep_at: string | null; last_published_at: string | null; updated_at: string };

Deno.serve(async (request) => {
  if (request.method !== "GET") return json({ error: "GET only" }, 405);
  if (!hasRegisterSecret(request)) return json({ error: "Unauthorized" }, 401);

  const admin = adminClient();
  if (!admin) return json({ error: "Supabase is not configured" }, 500);

  const { data, error } = await admin
    .from("prototypes")
    .select("source_key, last_viewed_at, asleep_at, last_published_at, updated_at")
    .eq("source", "mantl")
    .is("archived_at", null)
    .like("source_key", "proto/%")
    .order("source_key");
  if (error) return json({ error: error.message }, 500);

  const prototypes = ((data ?? []) as Row[]).map((row) => ({
    name: row.source_key.slice("proto/".length),
    last_viewed_at: row.last_viewed_at,
    asleep_at: row.asleep_at,
    // A fallback for a prototype nobody has opened yet: idle since it was shared.
    last_published_at: row.last_published_at ?? row.updated_at,
  }));
  return json({ prototypes });
});
