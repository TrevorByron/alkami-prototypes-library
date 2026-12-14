// Called by the Prototyping in MANTL Pages site whenever someone opens a
// prototype's preview (navigator.sendBeacon from its snapshot shim), so the
// daily sleep workflow there knows which previews are still being looked at.
// POST {"name": "<gallery name>"}, as application/json or text/plain.
//
// Nobody is signed in here, so this is deployed with --no-verify-jwt. Browsers
// are limited to the PAGES_ORIGIN origin. It only ever moves last_viewed_at
// forward, at most once an hour per prototype, so a stray call costs nothing.
import { adminClient, pagesCors, readName } from "../_shared/mantl.ts";

const THROTTLE_MS = 60 * 60 * 1000;

Deno.serve(async (request) => {
  const { headers, allowed } = pagesCors(request);
  if (request.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
  if (request.method !== "POST") return new Response(null, { status: 405, headers });
  if (!allowed) return new Response(null, { status: 403, headers });

  const name = await readName(request);
  if (!name) return new Response(null, { status: 400, headers });

  const admin = adminClient();
  if (!admin) return new Response(null, { status: 500, headers });

  const { data: row, error } = await admin
    .from("prototypes")
    .select("id, last_viewed_at")
    .eq("source", "mantl")
    .eq("source_key", `proto/${name}`)
    .maybeSingle();
  if (error) return new Response(null, { status: 500, headers });
  if (!row) return new Response(null, { status: 404, headers });

  const last = row.last_viewed_at ? Date.parse(row.last_viewed_at as string) : 0;
  if (Date.now() - last >= THROTTLE_MS) {
    const { error: updateError } = await admin.from("prototypes").update({ last_viewed_at: new Date().toISOString() }).eq("id", row.id);
    if (updateError) return new Response(null, { status: 500, headers });
  }
  return new Response(null, { status: 204, headers });
});
