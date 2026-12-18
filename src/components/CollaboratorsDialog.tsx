import { useState } from "react";
import { Loader2, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserAvatar } from "@/components/UserIdentity";
import { acceptedFor, inviteCollaborator, memberName, removeCollaborator, useCollaboration } from "@/lib/collaborators";
import { displayName } from "@/lib/names";
import { isOwner } from "@/lib/permissions";
import type { PrototypeSummary } from "@/lib/types";

// The viewer's "Collaborators" button. Shown for a prototype shared from
// Prototyping in MANTL to its owner (who invites) and to people already on it.
export function CollaboratorsButton({ prototype }: { prototype: PrototypeSummary }) {
  const { user } = useAuth();
  const { collaborators } = useCollaboration();
  const [open, setOpen] = useState(false);
  if (prototype.source !== "mantl") return null;
  const owner = isOwner(prototype, user?.id);
  const accepted = acceptedFor(collaborators, prototype.id);
  const onIt = accepted.some((row) => row.profile_id === user?.id);
  if (!owner && !onIt) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog"><Users />Collaborators{accepted.length ? ` (${accepted.length})` : ""}</Button>
      {open ? <CollaboratorsDialog prototype={prototype} open onOpenChange={setOpen} /> : null}
    </>
  );
}

function CollaboratorsDialog({ prototype, open, onOpenChange }: { prototype: PrototypeSummary; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth();
  const { collaborators, members } = useCollaboration();
  const owner = isOwner(prototype, user?.id);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const rows = collaborators.filter((row) => row.prototype_id === prototype.id && row.status !== "declined");
  const taken = new Set([prototype.owner_id, prototype.created_by, ...collaborators.filter((row) => row.prototype_id === prototype.id && row.status !== "declined").map((row) => row.profile_id)]);
  const eligible = members.filter((member) => !taken.has(member.id));

  async function invite() {
    if (!user || !choice) return;
    setBusy("invite");
    const error = await inviteCollaborator(prototype.id, choice, user.id);
    setBusy(null);
    if (error) { toast.error(error); return; }
    toast.success(`Invited ${displayName(memberName(members, choice))}`);
    setChoice("");
  }

  async function remove(profileId: string, leaving: boolean) {
    setBusy(profileId);
    const error = await removeCollaborator(prototype.id, profileId);
    setBusy(null);
    if (error) { toast.error(error); return; }
    toast.success(leaving ? "You left this prototype" : "Removed");
    if (leaving) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Collaborators</DialogTitle>
          <DialogDescription>People who can edit {prototype.name}&rsquo;s details with you. Inviting and removing stays with the owner.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          <li className="flex items-center gap-2 text-sm text-abyss-9">
            <UserAvatar id={prototype.owner_id} name={prototype.owner_name} className="h-6 w-6 text-[10px]" />
            <span className="min-w-0 flex-1 truncate">{displayName(prototype.owner_name)}</span>
            <span className="text-xs text-abyss-5">Owner</span>
          </li>
          {rows.map((row) => {
            const name = memberName(members, row.profile_id);
            const mine = row.profile_id === user?.id;
            return (
              <li key={row.profile_id} className="flex items-center gap-2 text-sm text-abyss-9">
                <UserAvatar id={row.profile_id} name={name} className="h-6 w-6 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{displayName(name)}</span>
                <span className="text-xs text-abyss-5">{row.status === "pending" ? "Invited" : "Collaborator"}</span>
                {owner || mine ? (
                  <Button variant="ghost" size="sm" className="min-h-7 px-2" aria-label={mine ? "Leave this prototype" : `Remove ${displayName(name)}`} title={mine ? "Leave" : "Remove"} disabled={busy === row.profile_id} onClick={() => void remove(row.profile_id, mine)}>
                    {busy === row.profile_id ? <Loader2 className="animate-spin" /> : <X />}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {owner ? (
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="collaborator-choice">Invite a member</label>
            <select id="collaborator-choice" value={choice} onChange={(event) => setChoice(event.target.value)} className="h-9 min-w-0 flex-1 rounded border border-carbon-3 bg-abyss-0 px-2 text-sm text-abyss-9">
              <option value="">Choose a member…</option>
              {eligible.map((member) => <option key={member.id} value={member.id}>{displayName(member.name)}{member.email ? ` (${member.email})` : ""}</option>)}
            </select>
            <Button onClick={() => void invite()} disabled={!choice || busy === "invite"}>{busy === "invite" ? <Loader2 className="animate-spin" /> : <UserPlus />}Invite</Button>
          </div>
        ) : null}
        <p className="text-xs text-abyss-5">Syncing code between collaborators arrives in a later update. For now collaborators share the card: name, description, tags, thumbnail and start page.</p>
      </DialogContent>
    </Dialog>
  );
}
