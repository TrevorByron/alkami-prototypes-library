import type { PrototypeSummary } from "@/lib/types";

/** When a prototype was last re-published. Falls back to updated_at until the migration that adds last_published_at is applied. */
export function lastUpdatedAt(prototype: Pick<PrototypeSummary, "last_published_at" | "updated_at">) {
  return prototype.last_published_at || prototype.updated_at;
}

const exactFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** "Dec 1, 2026, 3:42 PM", for hover text and the prototype's page. */
export function formatExact(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : exactFormat.format(date);
}
