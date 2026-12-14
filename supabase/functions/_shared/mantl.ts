// Helpers for the functions that Prototyping in MANTL calls without a signed-in
// member: its publish and sleep workflows (a shared secret) and its Pages site
// (record-view and wake-prototype, from the browser of whoever opened it).
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export function timingSafeEqual(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}

// The workflows send MANTL_REGISTER_SECRET in x-register-secret.
export function hasRegisterSecret(request: Request) {
  const secret = Deno.env.get("MANTL_REGISTER_SECRET") ?? "";
  const provided = request.headers.get("x-register-secret") ?? "";
  return Boolean(secret && provided && timingSafeEqual(secret, provided));
}

export function adminClient(): SupabaseClient | null {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

// A prototype's gallery name, the part after proto/ in its branch.
export function isPrototypeName(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(value);
}

// The Pages site's origin (PAGES_ORIGIN; several may be given, comma-separated).
// Browsers on any other origin are refused; callers with no Origin header (a
// script, curl) are not browsers and are let through.
function pagesOrigins() {
  return (Deno.env.get("PAGES_ORIGIN") ?? "").split(",").map((origin) => origin.trim().replace(/\/$/, "")).filter(Boolean);
}

export function pagesCors(request: Request): { headers: Record<string, string>; allowed: boolean } {
  const origin = request.headers.get("Origin");
  const allowedOrigins = pagesOrigins();
  const allowed = !origin || allowedOrigins.includes(origin);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin && allowed) headers["Access-Control-Allow-Origin"] = origin;
  return { headers, allowed };
}

export function pagesJson(cors: Record<string, string>, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

// JSON, sent as application/json by fetch or as text/plain by sendBeacon
// (which cannot set the content type without a CORS preflight).
export async function readName(request: Request) {
  try {
    const body = JSON.parse(await request.text()) as { name?: unknown };
    return isPrototypeName(body?.name) ? body.name : null;
  } catch {
    return null;
  }
}
