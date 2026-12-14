import type { PrototypeSummary } from "@/lib/types";

// Prototyping in MANTL puts a preview to sleep after 30 days without a view
// (its Pages site has a size limit). Opening it goes to the gallery's 404
// page, which asks the wake-prototype Edge Function to rebuild it.

const WAKE_MS = 20 * 60 * 1000;

export function isAsleep(prototype: Pick<PrototypeSummary, "source" | "asleep_at">) {
  return prototype.source === "mantl" && Boolean(prototype.asleep_at);
}

// A wake was started in the last 20 minutes (the rebuild takes about 15).
export function isWaking(prototype: Pick<PrototypeSummary, "source" | "asleep_at" | "wake_requested_at">) {
  if (!isAsleep(prototype) || !prototype.wake_requested_at) return false;
  return Date.now() - Date.parse(prototype.wake_requested_at) < WAKE_MS;
}

export function sleepLabel(prototype: Pick<PrototypeSummary, "source" | "asleep_at" | "wake_requested_at">) {
  return isWaking(prototype) ? "Waking up" : "Asleep";
}

export function sleepHint(prototype: Pick<PrototypeSummary, "source" | "asleep_at" | "wake_requested_at">) {
  return isWaking(prototype)
    ? "Waking up: back in about 15 min"
    : "Asleep: opening wakes it (about 15 min)";
}
