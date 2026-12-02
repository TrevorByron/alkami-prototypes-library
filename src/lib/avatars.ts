import { useSyncExternalStore } from "react";

import { isDemoMode } from "@/lib/demoMode";
import { clampFraming, drawFraming, type Framing } from "@/lib/thumbnails";
import { supabase } from "@/lib/supabase";

// Member-set profile pictures. The picture goes in the public avatars bucket
// under <member id>/ and its link in profiles.custom_avatar_url; a trigger keeps
// profiles.avatar_url equal to it (migration 20261201090000_profile_pictures.sql).

const bucket = "avatars";
/** Stored pictures are square and this many pixels across: sharp at 75px on a dense screen. */
export const avatarSize = 256;
/** Matches the bucket's limit. */
export const avatarMaxBytes = 200 * 1024;
const avatarFrame = { width: avatarSize, height: avatarSize };
const demoKey = "commentor:demo:avatar";

function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Keeps the picture from being dragged off the square. */
export function clampAvatarFraming(bitmap: ImageBitmap, framing: Framing): Framing {
  return clampFraming(bitmap, { ...framing, fit: false }, avatarFrame);
}

/** Draws the framed picture onto a square canvas. The preview and the saved file both use this. */
export function drawAvatar(canvas: HTMLCanvasElement, bitmap: ImageBitmap, framing: Framing) {
  drawFraming(canvas, bitmap, clampAvatarFraming(bitmap, framing));
}

/** Renders the framed picture to a small square WebP (JPEG where WebP is unavailable). */
export async function renderAvatar(bitmap: ImageBitmap, framing: Framing): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = avatarSize;
  canvas.height = avatarSize;
  drawAvatar(canvas, bitmap, framing);
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    let blob = await encode(canvas, "image/webp", quality);
    if (blob && blob.type !== "image/webp") blob = await encode(canvas, "image/jpeg", quality);
    if (blob && blob.size <= avatarMaxBytes) return blob;
  }
  throw new Error("That image is too detailed to shrink to a profile picture. Try a simpler one.");
}

/** Uploads a new picture and returns its public link. Each upload gets its own file name, so a changed picture is never served from cache. */
export async function uploadAvatar(userId: string, blob: Blob) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const extension = blob.type === "image/jpeg" ? "jpg" : "webp";
  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" });
  if (error) {
    if (/bucket not found|row-level security|policy/i.test(error.message)) throw new Error("Could not save the picture. The profile-pictures Supabase migration must be applied.");
    throw new Error(error.message);
  }
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/** Removes the file behind an old custom picture. Quiet on failure: a leftover file is harmless. */
export async function deleteAvatar(url: string | null | undefined) {
  if (!supabase || !url) return;
  const marker = `/${bucket}/`;
  const at = url.indexOf(marker);
  if (at < 0) return;
  const path = decodeURIComponent(url.slice(at + marker.length).split("?")[0]);
  await supabase.storage.from(bucket).remove([path]);
}

/** The member's own picture link, or null. Null too when the migration has not been applied yet. */
export async function readCustomAvatar(userId: string): Promise<string | null> {
  if (isDemoMode) { try { return localStorage.getItem(demoKey); } catch { return null; } }
  if (!supabase) return null;
  const { data, error } = await supabase.from("profiles").select("custom_avatar_url").eq("id", userId).maybeSingle();
  return error ? null : (data?.custom_avatar_url as string | null | undefined) ?? null;
}

/** Saves (or, with null, clears) the member's picture and returns the avatar_url they now show. */
export async function saveCustomAvatar(userId: string, url: string | null): Promise<string | null> {
  if (isDemoMode) {
    try { if (url) localStorage.setItem(demoKey, url); else localStorage.removeItem(demoKey); } catch { /* not remembered */ }
    return url; // demo members have no sign-in photo to fall back to
  }
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.from("profiles").update({ custom_avatar_url: url }).eq("id", userId).select("avatar_url").single();
  if (error) {
    if (/custom_avatar_url|column/i.test(error.message)) throw new Error("Could not save the picture. The profile-pictures Supabase migration must be applied.");
    throw new Error(error.message);
  }
  return (data?.avatar_url as string | null) ?? null;
}

/** Demo mode keeps the member's picture across reloads. */
export function demoAvatar(): string | null {
  try { return localStorage.getItem(demoKey); } catch { return null; }
}

// Everyone's current picture by member id, loaded once, so an avatar shown only
// by id (the owner of a prototype, say) can show a photo too.
const directory = new Map<string, string>();
const listeners = new Set<() => void>();

function notify() { for (const listener of listeners) listener(); }

export function setAvatarInDirectory(id: string, url: string | null) {
  if (url) directory.set(id, url); else directory.delete(id);
  notify();
}

export async function loadAvatarDirectory() {
  if (!supabase || isDemoMode) return;
  const { data, error } = await supabase.from("profiles").select("id, avatar_url");
  if (error) return;
  directory.clear();
  for (const row of data ?? []) if (row.avatar_url) directory.set(row.id as string, row.avatar_url as string);
  notify();
}

/** The member's picture from the directory, or null (initials show instead). */
export function useAvatarFor(id: string | null | undefined): string | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => (id ? directory.get(id) ?? null : null),
  );
}
