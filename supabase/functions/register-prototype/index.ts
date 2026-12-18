// Called by Prototyping in MANTL (myfintech/prototyping-in-mantl, workflow
// publish-site.yml) after every publish, once per prototype in its gallery.
// It upserts one row in public.prototypes per shared branch so the prototype
// appears in the library with comments, replies, upvotes and attachments, and
// stores the gallery thumbnail in the prototype-thumbnails bucket.
//
// This is a server-to-server call, not a signed-in member: it is authorised by
// a shared secret (MANTL_REGISTER_SECRET) and must be deployed with
// --no-verify-jwt. Rows are owned by a service account, created on first use.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { json } from "../_shared/auth.ts";
import { timingSafeEqual } from "../_shared/mantl.ts";

type Payload = {
  name: string;
  title: string;
  author: string;
  branch: string;
  commit: string;
  previewUrl: string;
  galleryUrl: string;
  codeUrl: string;
  handoffUrl: string | null;
  pages: number;
  archived: boolean;
  /** The gallery name of the prototype this one was started from, if any. */
  basedOn: string | null;
  /** The zip behind the gallery's "Build on this" (a copy of the branch), if the prototype is live. */
  downloadUrl: string | null;
  thumbnail: { base64: string; contentType: string } | null;
  /** When this prototype was first shared, from its gallery metadata (a date). */
  created: string | null;
  /** When this prototype itself was last shared, from its gallery metadata. */
  updated: string | null;
  /**
   * Sleep for idle previews: true when the sleep workflow took the preview
   * down, false when it is live again (wake or re-share). Left out, the row's
   * sleep state is not touched (every publish re-registers every prototype).
   */
  asleep: boolean | null;
};

const BOT_EMAIL = (Deno.env.get("MANTL_BOT_EMAIL") ?? "prototyping-in-mantl@alkami.com").trim().toLowerCase();
const BOT_NAME = "Prototyping in MANTL";
const THUMBNAIL_BUCKET = "prototype-thumbnails";
const THUMBNAIL_LIMIT = 4 * 1024 * 1024;
// The library's viewer shows its sign-in card for this prefix (ViewerPage.tsx,
// needsSignIn): the Pages site is private to the GitHub organisation.
const EMBED_REASON = "This URL requires sign-in to GitHub (the preview is on a private GitHub Pages site). If the frame stays blank after signing in, open it in a new tab.";

function text(value: unknown, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function httpsUrl(value: unknown) {
  const candidate = text(value, 2000);
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function parse(body: unknown): Payload | string {
  const input = (body ?? {}) as Record<string, unknown>;
  const name = text(input.name, 60);
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(name)) return "name must be a lowercase slug";
  const branch = text(input.branch, 120);
  if (!branch.startsWith("proto/")) return "branch must start with proto/";
  const previewUrl = httpsUrl(input.previewUrl);
  const galleryUrl = httpsUrl(input.galleryUrl);
  const codeUrl = httpsUrl(input.codeUrl);
  if (!previewUrl || !galleryUrl || !codeUrl) return "previewUrl, galleryUrl and codeUrl must be https addresses";
  const author = text(input.author, 80) || "Unknown";
  let thumbnail: Payload["thumbnail"] = null;
  const image = input.thumbnail as Record<string, unknown> | null | undefined;
  if (image && typeof image.base64 === "string" && image.base64.length > 0) {
    const contentType = text(image.contentType, 40) || "image/png";
    if (!/^image\/(png|jpeg|webp)$/.test(contentType)) return "thumbnail.contentType must be png, jpeg or webp";
    if (image.base64.length > THUMBNAIL_LIMIT * 1.4) return "thumbnail is too large";
    thumbnail = { base64: image.base64, contentType };
  }
  return {
    name,
    title: text(input.title, 120) || name,
    author,
    branch,
    commit: text(input.commit, 40),
    previewUrl,
    galleryUrl,
    codeUrl,
    handoffUrl: httpsUrl(input.handoffUrl),
    pages: Number.isFinite(Number(input.pages)) ? Math.max(0, Math.floor(Number(input.pages))) : 0,
    archived: input.archived === true,
    basedOn: /^[a-z0-9][a-z0-9-]{0,59}$/.test(text(input.basedOn, 60)) ? text(input.basedOn, 60) : null,
    downloadUrl: httpsUrl(input.downloadUrl),
    thumbnail,
    created: isoDate(input.created),
    updated: isoDate(input.updated),
    asleep: typeof input.asleep === "boolean" ? input.asleep : null,
  };
}

// A date or date-time the gallery wrote (2026-11-03 or 2026-11-18T19:56:54.000Z),
// normalised to ISO; anything else is dropped.
function isoDate(value: unknown) {
  const candidate = text(value, 40);
  if (!/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(candidate)) return null;
  const date = new Date(candidate);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function decodeBase64(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// The service account that owns registered rows. created_by must be an auth
// user; creating it here runs the same profile trigger as a real sign-in.
async function botUserId(admin: ReturnType<typeof createClient>) {
  const { data: profile } = await admin.from("profiles").select("id").eq("email", BOT_EMAIL).maybeSingle();
  if (profile?.id) return profile.id as string;
  const { data, error } = await admin.auth.admin.createUser({ email: BOT_EMAIL, email_confirm: true, user_metadata: { name: BOT_NAME } });
  if (error || !data.user) throw new Error(`Could not create the service account: ${error?.message ?? "unknown error"}`);
  return data.user.id;
}

async function storeThumbnail(admin: ReturnType<typeof createClient>, supabaseUrl: string, payload: Payload) {
  if (!payload.thumbnail) return null;
  const bytes = decodeBase64(payload.thumbnail.base64);
  if (bytes.length > THUMBNAIL_LIMIT) return null;
  const extension = payload.thumbnail.contentType.replace("image/", "").replace("jpeg", "jpg");
  // One file per prototype, overwritten on every share, so the bucket stays small.
  const path = `${payload.name}/thumbnail.${extension}`;
  const { error } = await admin.storage.from(THUMBNAIL_BUCKET).upload(path, bytes, { contentType: payload.thumbnail.contentType, upsert: true, cacheControl: "300" });
  if (error) throw new Error(`Could not store the thumbnail: ${error.message}`);
  // The commit in the query string makes the browser fetch the new picture after a re-share.
  return `${supabaseUrl}/storage/v1/object/public/${THUMBNAIL_BUCKET}/${path}?v=${payload.commit.slice(0, 7) || Date.now()}`;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "POST only" }, 405);

  const secret = Deno.env.get("MANTL_REGISTER_SECRET") ?? "";
  const provided = request.headers.get("x-register-secret") ?? "";
  if (!secret || !provided || !timingSafeEqual(secret, provided)) return json({ error: "Unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Supabase is not configured" }, 500);
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });

  let payload: Payload | string;
  try {
    payload = parse(await request.json());
  } catch {
    payload = "body must be JSON";
  }
  if (typeof payload === "string") return json({ error: payload }, 400);

  try {
    const { data: existing, error: lookupError } = await admin
      .from("prototypes")
      .select("id, archived_at, thumbnail_url, asleep_at, owner_id, source_meta")
      .eq("source", "mantl")
      .eq("source_key", payload.branch)
      .maybeSingle();
    if (lookupError) throw lookupError;

    const thumbnailUrl = payload.archived ? (existing?.thumbnail_url as string | null) ?? null : await storeThumbnail(admin, supabaseUrl, payload) ?? (existing?.thumbnail_url as string | null) ?? null;
    const description = [
      `Shared from Prototyping in MANTL by ${payload.author}.`,
      payload.pages ? `${payload.pages} recorded page${payload.pages === 1 ? "" : "s"}.` : null,
      "Pages open and interact; nothing saves.",
    ].filter(Boolean).join(" ");
    // Once a prototype has an owner, a later share (by a collaborator, say)
    // does not change its author: the owner stays the owner. Who shared this
    // time goes in last_shared_by.
    const previousAuthor = (existing?.source_meta as { author?: string } | null | undefined)?.author;
    const author = existing?.owner_id && previousAuthor ? previousAuthor : payload.author;
    const fields = {
      name: payload.title,
      url: payload.previewUrl,
      description,
      owner_name: payload.author,
      last_shared_by: payload.author,
      embed_mode: "live",
      embed_reason: EMBED_REASON,
      favicon_url: null,
      thumbnail_url: thumbnailUrl,
      source: "mantl",
      source_key: payload.branch,
      source_meta: {
        name: payload.name,
        branch: payload.branch,
        commit: payload.commit,
        author,
        gallery_url: payload.galleryUrl,
        code_url: payload.codeUrl,
        handoff_url: payload.handoffUrl,
        pages: payload.pages,
        based_on: payload.basedOn,
        download_url: payload.downloadUrl,
        // The use_mantl_dates trigger turns these into created_at and
        // updated_at: every publish re-registers every prototype, so the row's
        // own times would otherwise all read as the latest publish.
        created: payload.created,
        updated: payload.updated,
        registered_at: new Date().toISOString(),
      },
      archived_at: payload.archived ? new Date().toISOString() : null,
      // Asleep: keep the time it first went to sleep. Awake: also forget any
      // wake request, so wake-prototype can start the next one at once.
      ...(payload.asleep === true ? { asleep_at: (existing?.asleep_at as string | null) ?? new Date().toISOString() } : {}),
      ...(payload.asleep === false ? { asleep_at: null, wake_requested_at: null } : {}),
    };

    let id: string;
    if (existing) {
      // Keep the original archive time if it is being archived again.
      const archivedAt = payload.archived ? (existing.archived_at as string | null) ?? fields.archived_at : null;
      const { error } = await admin.from("prototypes").update({ ...fields, archived_at: archivedAt }).eq("id", existing.id);
      if (error) throw error;
      id = existing.id as string;
    } else {
      const createdBy = await botUserId(admin);
      const { data, error } = await admin
        .from("prototypes")
        .insert({ ...fields, owner_id: null, owner_slack_id: null, slack_channel_id: null, slack_channel_name: null, tags: ["exploratory"], created_by: createdBy })
        .select("id")
        .single();
      if (error || !data) throw error ?? new Error("insert returned no row");
      id = data.id as string;
      // The library pins a prototype's first comment by its builder; this one
      // carries the links a reviewer needs.
      const intro = [
        `${payload.author} shared this from Prototyping in MANTL${payload.pages ? ` (${payload.pages} recorded page${payload.pages === 1 ? "" : "s"})` : ""}.`,
        payload.handoffUrl ? `Handoff notes: ${payload.handoffUrl}` : null,
        `Code: ${payload.codeUrl}`,
        `Gallery: ${payload.galleryUrl}`,
      ].filter(Boolean).join("\n");
      await admin.from("comments").insert({ prototype_id: id, author_id: createdBy, body: intro });
    }

    const appUrl = Deno.env.get("APP_URL")?.replace(/\/$/, "");
    return json({ ok: true, id, created: !existing, archived: payload.archived, asleep: payload.asleep, thumbnail: Boolean(thumbnailUrl), url: appUrl ? `${appUrl}/#/p/${id}` : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return json({ error: message }, 500);
  }
});
