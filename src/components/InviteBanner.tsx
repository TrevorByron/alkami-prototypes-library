import { useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { memberName, pendingFor, respondToInvite, useCollaboration } from "@/lib/collaborators";
import { displayName } from "@/lib/names";
import type { PrototypeSummary } from "@/lib/types";

// Shown at the top of the library while someone has invited you to collaborate.
export function InviteBanner({ prototypes }: { prototypes: PrototypeSummary[] }) {
  const { user } = useAuth();
  const { collaborators, members } = useCollaboration();
  const [busy, setBusy] = useState<string | null>(null);
  const pending = user ? pendingFor(collaborators, user.id) : [];
  if (!user || !pending.length) return null;

  async function answer(prototypeId: string, accept: boolean) {
    if (!user) return;
    setBusy(prototypeId);
    const error = await respondToInvite(prototypeId, user.id, accept);
    setBusy(null);
    if (error) toast.error(error);
    else toast.success(accept ? "You are now a collaborator" : "Invitation declined");
  }

  return (
    <div className="mb-6 space-y-2">
      {pending.map((row) => {
        const prototype = prototypes.find((candidate) => candidate.id === row.prototype_id);
        if (!prototype) return null;
        return (
          <div key={row.prototype_id} className="pixel-notch flex flex-wrap items-center justify-between gap-3 border-2 border-marine-2 bg-marine-0 p-3 text-sm text-abyss-9">
            <span><strong>{displayName(memberName(members, row.invited_by))}</strong> invited you to collaborate on <strong>{prototype.name}</strong>.</span>
            <span className="flex items-center gap-2">
              <Button size="sm" onClick={() => void answer(row.prototype_id, true)} disabled={busy === row.prototype_id}>Accept</Button>
              <Button size="sm" variant="secondary" onClick={() => void answer(row.prototype_id, false)} disabled={busy === row.prototype_id}>Decline</Button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
