import type { Collaborator, PrototypeSummary } from "@/lib/types";

type Owned = Pick<PrototypeSummary, "id" | "owner_id" | "created_by">;

/** The owner, or the member who added it. */
export function isOwner(prototype: Pick<PrototypeSummary, "owner_id" | "created_by">, userId: string | null | undefined) {
  return Boolean(userId && (userId === prototype.owner_id || userId === prototype.created_by));
}

/** The owner, or an accepted collaborator: who may edit the card's details. */
export function isEditor(prototype: Owned, userId: string | null | undefined, collaborators: Collaborator[]) {
  if (isOwner(prototype, userId)) return true;
  return Boolean(userId && collaborators.some((row) => row.prototype_id === prototype.id && row.profile_id === userId && row.status === "accepted"));
}
