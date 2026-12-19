// What has changed in the prototyping system itself, newest first, shown in the
// Updates drawer. One entry per merge. Add an entry in the same pull request as
// the change, in plain words for the people using the library (not developer
// notes). The counts in each entry's header are worked out from its changes.

export type UpdateKind = "new" | "improved" | "fixed";
export const updateKindLabels: Record<UpdateKind, string> = { new: "New", improved: "Improved", fixed: "Fixed" };
export const updateKindOrder: UpdateKind[] = ["new", "improved", "fixed"];

export type SystemUpdate = {
  id: string;
  /** "2026-11-23" */
  date: string;
  title: string;
  changes: { kind: UpdateKind; text: string }[];
};

export const systemUpdates: SystemUpdate[] = [
  {
    id: "2026-12-19-dialog-overflow",
    date: "2026-12-19",
    title: "Dialogs no longer scroll sideways",
    changes: [
      { kind: "fixed", text: "The Collaborators dialog could grow wider than its window and scroll sideways when a member had a long name or email. Dialogs now keep to their own width." },
    ],
  },
  {
    id: "2026-12-18-collaborators",
    date: "2026-12-18",
    title: "Collaborators on MANTL prototypes",
    changes: [
      { kind: "new", text: "Owners of a prototype shared from Prototyping in MANTL can invite teammates from its page (the Collaborators button). Invitations show at the top of the library, where you can accept or decline." },
      { kind: "new", text: "Collaborators can edit the prototype’s details, thumbnail and start page, and small avatars after the owner’s name show who is working on it." },
      { kind: "improved", text: "Prototypes you collaborate on no longer count toward Window Shopper, since you are one of their builders." },
      { kind: "fixed", text: "When someone else shares a prototype again from Prototyping in MANTL, it stays with its owner instead of moving to whoever shared last." },
    ],
  },
  {
    id: "2026-12-18-list-view-mid-widths",
    date: "2026-12-18",
    title: "Roomier list view on laptops and tablets",
    changes: [
      { kind: "fixed", text: "On medium-width screens (roughly a small laptop window or a tablet), list rows were squeezed so names were cut to a few letters and the “Updated …” line ran underneath other columns. Names now keep a readable width and long owner names shorten instead of overlapping." },
      { kind: "improved", text: "In list view the tags column now appears on wide screens only, so there is more room for names on smaller ones." },
    ],
  },
  {
    id: "2026-12-10-dark-mode",
    date: "2026-12-10",
    title: "Dark mode and calmer previews",
    changes: [
      { kind: "new", text: "Dark mode. The sun and moon button in the header switches it on or off. Until you pick, the site follows your computer’s light or dark setting." },
      { kind: "improved", text: "Previews, avatars and badges on cards and list rows sit in grayscale until you hover over one, then come into full color and the preview lifts slightly. Buttons stay in color." },
    ],
  },
  {
    id: "2026-12-04-heading-tooltips",
    date: "2026-12-04",
    title: "Tidier group headings",
    changes: [
      { kind: "improved", text: "The explanations under “MANTL vibe codes” and “All other prototypes” now live in an info icon beside each title, so the prototypes sit higher on the page." },
    ],
  },
  {
    id: "2026-12-04-filter-menu",
    date: "2026-12-04",
    title: "Tags are now a Filter menu",
    changes: [
      { kind: "improved", text: "The row of tag buttons is now a single Filter menu, so the library’s controls stay on one line. Tick one or more tags with their counts; ticked tags show beside the button and can be removed with a click." },
    ],
  },
  {
    id: "2026-12-04-view-count",
    date: "2026-12-04",
    title: "Opening a prototype in a new tab now counts",
    changes: [
      { kind: "fixed", text: "Opening a prototype in a new tab straight from its card or list row (its picture or the New tab button) now counts as a view, so it counts toward Window Shopper and the view totals." },
    ],
  },
  {
    id: "2026-12-02-last-updated",
    date: "2026-12-02",
    title: "Last updated on prototypes",
    changes: [
      { kind: "new", text: "Cards and list rows now say “Updated 3 days ago”, with the exact date and time when you hover. A prototype’s page shows the full date and time." },
      { kind: "improved", text: "Last updated means a re-publish: a re-share from MANTL, or a changed link or start page. Editing tags, a thumbnail or a description no longer moves it." },
    ],
  },
  {
    id: "2026-12-02-profile-pictures",
    date: "2026-12-02",
    title: "Choose your profile picture",
    changes: [
      { kind: "new", text: "Open your profile and click the pencil on your avatar to upload a picture, frame it, and save. You can remove it to go back to your sign-in photo or initials." },
      { kind: "improved", text: "Your picture, and everyone else’s, now shows beside the prototypes they own, not only on comments." },
    ],
  },
  {
    id: "2026-11-30-list-view",
    date: "2026-11-30",
    title: "List view for the library",
    changes: [
      { kind: "new", text: "Switch the library between cards and a stacked list with the two icons beside Sort. Your choice is remembered in this browser." },
      { kind: "new", text: "List rows show the preview, name, owner and age, tags, comments and views, and the same Open, handoff, code and edit buttons as the cards." },
    ],
  },
  {
    id: "2026-11-23-start-page",
    date: "2026-11-23",
    title: "Start page for each prototype",
    changes: [
      { kind: "new", text: "Owners can set the page a prototype opens on, from Edit details. Paste an address or a path, and Test it before saving." },
      { kind: "improved", text: "Open, New tab and the in-app viewer take people straight to that page instead of the main link." },
    ],
  },
  {
    id: "2026-11-23-more-awards",
    date: "2026-11-23",
    title: "Four new awards",
    changes: [
      { kind: "new", text: "Hoarder of Tags: put 4 category tags on one prototype." },
      { kind: "new", text: "Thumbnail Perfectionist: set a prototype’s thumbnail twice." },
      { kind: "new", text: "War and Peace: leave a comment over 600 characters." },
      { kind: "new", text: "Don’t Mince Words: leave a comment that is nothing but emoji." },
    ],
  },
  {
    id: "2026-11-19-thumbnails",
    date: "2026-11-19",
    title: "Custom thumbnails and Edit links",
    changes: [
      { kind: "new", text: "Owners can upload their own thumbnail and frame it with a 16:9 crop, zoom and fit." },
      { kind: "new", text: "An Edit link on your prototypes in your profile, and a pencil on their cards in the library." },
      { kind: "improved", text: "A custom thumbnail stays put when the prototype is shared again from Prototyping in MANTL." },
    ],
  },
  {
    id: "2026-11-19-github",
    date: "2026-11-19",
    title: "GitHub sign-in matching and share dates",
    changes: [
      { kind: "new", text: "“Is this you?” prompt links your GitHub login to your Alkami sign-in, so your MANTL prototypes are recognised as yours." },
      { kind: "improved", text: "MANTL cards show when the prototype was last shared." },
      { kind: "fixed", text: "Company GitHub logins now match their owner correctly." },
    ],
  },
  {
    id: "2026-11-18-profile",
    date: "2026-11-18",
    title: "Profiles and awards",
    changes: [
      { kind: "new", text: "A profile with your prototypes, how long you’ve been a member and your activity." },
      { kind: "new", text: "27 awards to earn, from first steps to secrets, with bronze, silver and gold levels." },
      { kind: "new", text: "Mark a prototype as Console or Self-serve." },
    ],
  },
];

export function countChanges(update: SystemUpdate) {
  return updateKindOrder
    .map((kind) => ({ kind, count: update.changes.filter((change) => change.kind === kind).length }))
    .filter((entry) => entry.count > 0);
}
