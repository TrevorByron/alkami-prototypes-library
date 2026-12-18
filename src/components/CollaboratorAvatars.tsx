import { UserAvatar } from "@/components/UserIdentity";
import { acceptedFor, memberName, useCollaboration } from "@/lib/collaborators";
import { displayName } from "@/lib/names";

// A "+" and up to three small avatars after the owner's name on a card or row.
export function CollaboratorAvatars({ prototypeId }: { prototypeId: string }) {
  const { collaborators, members } = useCollaboration();
  const people = acceptedFor(collaborators, prototypeId);
  if (!people.length) return null;
  const names = people.map((row) => displayName(memberName(members, row.profile_id)));
  return (
    <span className="flex shrink-0 items-center" title={`With ${names.join(", ")}`}>
      <span aria-hidden className="mr-1">+</span>
      {people.slice(0, 3).map((row) => <UserAvatar key={row.profile_id} id={row.profile_id} name={memberName(members, row.profile_id)} className="-ml-1 h-5 w-5 text-[10px] ring-2 ring-abyss-0 first:ml-0" />)}
      {people.length > 3 ? <span className="ml-1">+{people.length - 3}</span> : null}
    </span>
  );
}
