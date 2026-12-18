import { useSyncExternalStore } from "react";

import { isDemoMode } from "@/lib/demoMode";
import { listDemoCollaborators, listDemoMembers, saveDemoCollaborators } from "@/lib/demoStore";
import { supabase } from "@/lib/supabase";
import type { Collaborator } from "@/lib/types";

export type Member = { id: string; name: string; email: string | null; avatar_url: string | null };
type State = { collaborators: Collaborator[]; members: Member[]; ready: boolean };

// Everyone's invitations and the member list, loaded once and kept here so
// cards, rows and dialogs read the same thing (same pattern as avatars.ts).
let state: State = { collaborators: [], members: [], ready: false };
const listeners = new Set<() => void>();

function update(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function useCollaboration(): State {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => state,
  );
}

export async function loadCollaboration() {
  if (isDemoMode) { update({ collaborators: listDemoCollaborators(), members: listDemoMembers(), ready: true }); return; }
  if (!supabase) return;
  const [rows, people] = await Promise.all([
    supabase.from("prototype_collaborators").select("*"),
    supabase.from("profiles").select("id, name, email, avatar_url").order("name"),
  ]);
  // Until the collaboration migration is applied the table is missing: nobody collaborates yet.
  update({
    collaborators: rows.error ? [] : ((rows.data ?? []) as Collaborator[]),
    members: people.error ? state.members : ((people.data ?? []) as Member[]),
    ready: true,
  });
}

const migrationMessage = "Collaboration is not set up yet: the collaboration Supabase migration must be applied.";
const friendly = (message: string) => (/prototype_collaborators|relation|schema cache/i.test(message) ? migrationMessage : message);

/** Invites a member. Returns an error message, or null when it worked. */
export async function inviteCollaborator(prototypeId: string, profileId: string, invitedBy: string): Promise<string | null> {
  if (isDemoMode) {
    const kept = listDemoCollaborators().filter((row) => !(row.prototype_id === prototypeId && row.profile_id === profileId));
    saveDemoCollaborators([...kept, { prototype_id: prototypeId, profile_id: profileId, invited_by: invitedBy, status: "pending", invited_at: new Date().toISOString(), accepted_at: null }]);
    await loadCollaboration();
    return null;
  }
  if (!supabase) return "Supabase is not configured.";
  // A declined invitation is replaced, so the owner can ask again.
  const removed = await supabase.from("prototype_collaborators").delete().eq("prototype_id", prototypeId).eq("profile_id", profileId);
  if (removed.error) return friendly(removed.error.message);
  const { error } = await supabase.from("prototype_collaborators").insert({ prototype_id: prototypeId, profile_id: profileId, invited_by: invitedBy });
  if (error) return friendly(error.message);
  await loadCollaboration();
  return null;
}

/** Accepts or declines an invitation addressed to profileId (the signed-in member). */
export async function respondToInvite(prototypeId: string, profileId: string, accept: boolean): Promise<string | null> {
  const status = accept ? "accepted" : "declined";
  if (isDemoMode) {
    saveDemoCollaborators(listDemoCollaborators().map((row) => (row.prototype_id === prototypeId && row.profile_id === profileId ? { ...row, status, accepted_at: accept ? new Date().toISOString() : null } : row)));
    await loadCollaboration();
    return null;
  }
  if (!supabase) return "Supabase is not configured.";
  const { error } = await supabase.from("prototype_collaborators").update({ status }).eq("prototype_id", prototypeId).eq("profile_id", profileId);
  if (error) return friendly(error.message);
  await loadCollaboration();
  return null;
}

/** The owner removes a collaborator, or a collaborator leaves. */
export async function removeCollaborator(prototypeId: string, profileId: string): Promise<string | null> {
  if (isDemoMode) {
    saveDemoCollaborators(listDemoCollaborators().filter((row) => !(row.prototype_id === prototypeId && row.profile_id === profileId)));
    await loadCollaboration();
    return null;
  }
  if (!supabase) return "Supabase is not configured.";
  const { error } = await supabase.from("prototype_collaborators").delete().eq("prototype_id", prototypeId).eq("profile_id", profileId);
  if (error) return friendly(error.message);
  await loadCollaboration();
  return null;
}

export const acceptedFor = (collaborators: Collaborator[], prototypeId: string) => collaborators.filter((row) => row.prototype_id === prototypeId && row.status === "accepted");
export const pendingFor = (collaborators: Collaborator[], profileId: string) => collaborators.filter((row) => row.profile_id === profileId && row.status === "pending");
export const memberName = (members: Member[], id: string) => members.find((member) => member.id === id)?.name ?? "Member";
