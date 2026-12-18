import { useEffect, useId, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { ArrowDownUp, Check, ChevronDown, ExternalLink, Eye, Hammer, Info, LayoutGrid, List, ListFilter, MessageSquare, Moon, Pencil, Plus, RotateCcw, Search, Users, X } from "lucide-react";

import { useAuth } from "@/auth/AuthProvider";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AddPrototypeDialog } from "@/components/AddPrototypeDialog";
import { AppMark } from "@/components/AppMark";
import { PlatformPreview } from "@/components/Platform";
import { GithubLinkPrompt } from "@/components/GithubLinkPrompt";
import { CollaboratorAvatars } from "@/components/CollaboratorAvatars";
import { HowItWorks } from "@/components/HowItWorks";
import { InviteBanner } from "@/components/InviteBanner";
import { UpdatesSheet } from "@/components/UpdatesSheet";
import { MantlPreview, NewTabLinks } from "@/components/NewTabLinks";
import { PixelRunner } from "@/components/PixelRunner";
import { ProfileDialog } from "@/components/ProfileDialog";
import { TagButton } from "@/components/TagEditor";
import { ThemeToggle } from "@/components/ThemeToggle";
import { UserAvatar, UserIdentity } from "@/components/UserIdentity";
import { VibeCodeDialog } from "@/components/VibeCodeDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SelectionPill } from "@/components/ui/selection-pill";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { type Contributor, useContributors } from "@/hooks/useContributors";
import { usePrototypes } from "@/hooks/usePrototypes";
import { recordView, startLibraryVisit, unreadCount } from "@/lib/activity";
import { isDemoMode } from "@/lib/demoMode";
import { loadAvatarDirectory } from "@/lib/avatars";
import { loadCollaboration, useCollaboration } from "@/lib/collaborators";
import { isEditor } from "@/lib/permissions";
import { recordEasterEgg, recordVisit } from "@/lib/tracking";
import { detectPlatform, opensInNewTabOnly } from "@/lib/platforms";
import { displayName } from "@/lib/names";
import { prototypeTags, tagInfo } from "@/lib/tags";
import { EditDetailsLauncher } from "@/components/EditDetailsDialog";
import { formatExact, lastUpdatedAt } from "@/lib/lastUpdated";
import { launchUrl } from "@/lib/startPath";
import { thumbnailOf } from "@/lib/thumbnails";
import { isAsleep, sleepHint, sleepLabel } from "@/lib/sleep";
import { cn } from "@/lib/utils";
import type { PrototypeSummary } from "@/lib/types";
import { SignIn } from "@/pages/SignIn";
import { ViewerPage } from "@/pages/ViewerPage";

function App() {
  const { user } = useAuth();
  // One visit per member per day feeds the Habits awards.
  useEffect(() => { if (user) void recordVisit(); }, [user]);
  // Everyone's picture by id, so avatars shown only by id (prototype owners) can show a photo.
  useEffect(() => { if (user) void loadAvatarDirectory(); }, [user]);
  useEffect(() => { if (user) void loadCollaboration(); }, [user]);

  return (
    <div>
      <Routes>
        <Route path="/signin" element={<SignIn />} />
        <Route path="/" element={<ProtectedRoute><Library /></ProtectedRoute>} />
        <Route path="/p/:prototypeId" element={<ProtectedRoute><ViewerPage /></ProtectedRoute>} />
      </Routes>
      <Toaster />
    </div>
  );
}

function TopBar() {
  const { profile, user, signOut } = useAuth();
  const me = profile?.name ?? user?.email ?? "Member";
  const [profileOpen, setProfileOpen] = useState(false);

  return (
    <header className="flex h-16 items-center justify-between border-b-2 border-carbon-2 bg-abyss-0 px-6">
      <div className="flex items-center gap-4">
        <Link to="/" className="flex items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2">
          <AppMark />
          <span className="pixel-cursor whitespace-nowrap font-pixel text-base text-marine-8">Alkami Prototypes</span>
        </Link>
      </div>
      <div className="flex items-center gap-2">
        <UpdatesSheet />
        <ThemeToggle />
        <HowItWorks />
        <Button variant="ghost" className="hidden sm:inline-flex" onClick={() => void signOut()}>Sign out</Button>
        <button type="button" onClick={() => setProfileOpen(true)} className="rounded-sm focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2" aria-label="Open your profile" aria-haspopup="dialog">
          <UserAvatar id={user?.id} name={me} src={profile?.avatar_url} className="transition-transform hover:-translate-y-0.5" />
        </button>
        <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen} />
      </div>
    </header>
  );
}

function Library() {
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const { prototypes, loading, error, refresh, patch } = usePrototypes();
  const { user } = useAuth();
  const [sort, setSort] = useState<LibrarySort>("newest");
  const [mineOnly, setMineOnly] = useState(false);
  const [view, setView] = useLibraryView();
  const isMine = (prototype: PrototypeSummary) => Boolean(user && (prototype.owner_id === user.id || prototype.created_by === user.id));
  const matchesQuery = (prototype: PrototypeSummary) => `${prototype.name} ${prototype.url} ${prototype.owner_name} ${prototype.tags.map((id) => tagInfo(id)?.label ?? "").join(" ")}`.toLowerCase().includes(query.toLowerCase());
  // Selecting several tags shows prototypes that have any of them.
  const visible = prototypes
    .filter((prototype) => matchesQuery(prototype) && (!tagFilter.length || prototype.tags.some((id) => tagFilter.includes(id))) && (!mineOnly || isMine(prototype)))
    .sort(librarySorts[sort].compare);
  const tagCounts = new Map(prototypeTags.map((tag) => [tag.id, prototypes.filter((prototype) => matchesQuery(prototype) && prototype.tags.includes(tag.id)).length]));
  const filtering = Boolean(query || tagFilter.length || mineOnly);
  const contributors = useContributors();
  const builders = builderCount(prototypes);

  return (
    <div className="dot-grid min-h-screen bg-carbon-0">
      <TopBar />
      <main className="mx-auto max-w-7xl px-6 py-8">
        <section className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            {isDemoMode ? <Badge variant="warning" className="mb-2">Local demo mode</Badge> : null}
            <h1 className="text-2xl leading-8 text-marine-8">Prototypes</h1>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <VibeCodeDialog />
            <Button size="lg" className="shrink-0" onClick={() => setAddOpen(true)}><Plus />Add prototype</Button>
          </div>
        </section>

        <InviteBanner prototypes={prototypes} />

        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <StatCard icon={<LayoutGrid />} tone="marine" label="Shared library" value={prototypes.length} unit={prototypes.length === 1 ? "prototype" : "prototypes"} />
          <ContributorsCard contributors={contributors} />
          <StatCard icon={<Hammer />} tone="tiaga" label="Builders" value={builders} unit={builders === 1 ? "person sharing prototypes" : "people sharing prototypes"} />
        </div>

        <div className="mb-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-abyss-5" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search prototypes" className="pl-10" aria-label="Search prototypes" />
            </div>
            <span className="shrink-0 text-xs text-abyss-5">{visible.length} of {prototypes.length}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SelectionPill selected={mineOnly} onClick={() => setMineOnly((value) => !value)} title="Only prototypes you built">Mine</SelectionPill>
            <span className="h-6 w-px bg-carbon-3" aria-hidden />
            <TagFilterMenu selected={tagFilter} counts={tagCounts} onChange={setTagFilter} />
            {tagFilter.map((id) => { const tag = tagInfo(id); return tag ? <SelectionPill key={id} selected title={`Remove the ${tag.label} filter`} aria-label={`Remove the ${tag.label} filter`} onClick={() => setTagFilter((current) => current.filter((item) => item !== id))}><span aria-hidden>{tag.emoji}</span>{tag.label}<X className="h-3 w-3" aria-hidden /></SelectionPill> : null; })}
            {filtering ? <Button variant="ghost" onClick={() => { setQuery(""); setTagFilter([]); setMineOnly(false); }}>Clear filters</Button> : null}
            <div className="ml-auto flex items-center gap-2"><ViewToggle view={view} onChange={setView} /><SortMenu sort={sort} onChange={setSort} /></div>
          </div>
        </div>

        {loading ? <SkeletonGrid /> : error ? <LibraryError message={error} onRetry={() => void refresh()} /> : visible.length ? <LibraryGroups prototypes={visible} view={view} onTagsChange={(id, tags) => patch(id, { tags })} /> : filtering ? <EmptySearch /> : <EmptyLibrary onAdd={() => setAddOpen(true)} />}
      </main>
      <AddPrototypeDialog open={addOpen} onOpenChange={setAddOpen} onCreated={() => void refresh()} />
      {loading ? null : <GithubLinkPrompt prototypes={prototypes} onLinked={() => void refresh()} />}
      <PixelRunner />
    </div>
  );
}

// Category tags as a menu instead of a row of pills, so the filter row stays
// short however many tags there are. Several can be ticked (prototypes with any
// of them show); the ticked ones also sit beside the button as removable chips.
function TagFilterMenu({ selected, counts, onChange }: { selected: string[]; counts: Map<string, number>; onChange: (tags: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={selected.length ? `Filter by tag, ${selected.length} selected` : "Filter by tag"}>
          <ListFilter />Filter{selected.length ? <span className="pixel-notch bg-marine-5 px-1 text-[10px] leading-4 text-abyss-0">{selected.length}</span> : null}<ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1">
        <div role="group" aria-label="Filter by tag">
          <p className="px-2 pb-1 pt-2 text-xs text-abyss-5">Show prototypes tagged</p>
          {prototypeTags.map((tag) => {
            const checked = selected.includes(tag.id);
            return (
              <button key={tag.id} type="button" role="menuitemcheckbox" aria-checked={checked} title={tag.hint} onClick={() => toggle(tag.id)} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-abyss-9 hover:bg-carbon-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2 [&_svg]:h-4 [&_svg]:w-4">
                <Check className={checked ? "text-marine-5" : "invisible"} />
                <span aria-hidden>{tag.emoji}</span>
                <span className="flex-1">{tag.label}</span>
                <span className="text-xs text-abyss-5">{counts.get(tag.id) ?? 0}</span>
              </button>
            );
          })}
        </div>
        {selected.length ? <div className="mt-1 border-t border-carbon-2 pt-1"><button type="button" onClick={() => onChange([])} className="w-full rounded px-2 py-2 text-left text-sm text-marine-5 hover:bg-carbon-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2">Clear tags</button></div> : null}
      </PopoverContent>
    </Popover>
  );
}

type LibraryView = "grid" | "list";
const libraryViewKey = "pim:library-view";

// Cards or a stacked list, remembered in this browser. Storage can be blocked,
// so reading and writing it never throws.
function useLibraryView(): [LibraryView, (view: LibraryView) => void] {
  const [view, setView] = useState<LibraryView>(() => {
    try { return localStorage.getItem(libraryViewKey) === "list" ? "list" : "grid"; } catch { return "grid"; }
  });
  const change = (next: LibraryView) => {
    setView(next);
    try { localStorage.setItem(libraryViewKey, next); } catch { /* not remembered */ }
  };
  return [view, change];
}

// Two adjacent icon buttons that switch every group between cards and rows.
function ViewToggle({ view, onChange }: { view: LibraryView; onChange: (view: LibraryView) => void }) {
  const options: { id: LibraryView; label: string; icon: React.ReactNode }[] = [{ id: "grid", label: "Card view", icon: <LayoutGrid /> }, { id: "list", label: "List view", icon: <List /> }];
  return (
    <div className="flex" role="group" aria-label="Layout">
      {options.map((option, index) => {
        const selected = view === option.id;
        return <button key={option.id} type="button" aria-pressed={selected} aria-label={option.label} title={option.label} onClick={() => onChange(option.id)} className={cn("inline-flex h-8 w-8 items-center justify-center border text-abyss-9 outline-none transition-colors focus-visible:z-10 focus-visible:ring-4 focus-visible:ring-marine-2 [&_svg]:h-4 [&_svg]:w-4", index === 0 ? "rounded-l border-r-0" : "rounded-r", selected ? "border-marine-5 bg-marine-0 text-marine-5" : "border-carbon-5 bg-abyss-0 hover:bg-carbon-1")}>{option.icon}</button>;
      })}
    </div>
  );
}

type LibrarySort = "discussed" | "newest";

// The library's sort orders; each group (MANTL vibe codes, all others) keeps it.
// The library's sort order, picked from a small menu at the end of the filter
// row. The button shows a short label so the row stays on one line.
function SortMenu({ sort, onChange }: { sort: LibrarySort; onChange: (sort: LibrarySort) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" size="sm" aria-label={`Sort: ${librarySorts[sort].label}`}><ArrowDownUp />{librarySorts[sort].short}<ChevronDown /></Button></PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1">
        <div role="menu" aria-label="Sort prototypes">
          {(Object.keys(librarySorts) as LibrarySort[]).map((key) => (
            <button key={key} type="button" role="menuitemradio" aria-checked={key === sort} onClick={() => { onChange(key); setOpen(false); }} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-abyss-9 hover:bg-carbon-0 [&_svg]:h-4 [&_svg]:w-4">
              <Check className={key === sort ? "text-marine-5" : "invisible"} />{librarySorts[key].label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const librarySorts: Record<LibrarySort, { label: string; short: string; compare: (left: PrototypeSummary, right: PrototypeSummary) => number }> = {
  discussed: { label: "Most discussed", short: "Discussed", compare: (left, right) => (right.comment_times?.length ?? 0) - (left.comment_times?.length ?? 0) || right.updated_at.localeCompare(left.updated_at) },
  newest: { label: "Newest", short: "Newest", compare: (left, right) => right.created_at.localeCompare(left.created_at) },
};

// The previous library visit in this browser, read once per page load, so
// prototypes added since then get a "New" badge. Null on a first visit.
let visitCutoff: string | null | undefined;
function libraryVisitCutoff() {
  if (visitCutoff === undefined) visitCutoff = startLibraryVisit();
  return visitCutoff;
}

const statTones = {
  marine: "bg-marine-0 text-marine-5",
  desert: "bg-desert-0 text-desert-8",
  tiaga: "bg-tiaga-0 text-tiaga-8",
};

function StatCard({ icon, tone, label, value, unit }: { icon: React.ReactNode; tone: keyof typeof statTones; label: string; value: number; unit: string }) {
  return <Card className="flex items-center gap-4 px-6 py-4 shadow-pixel"><div className={`pixel-notch flex h-10 w-10 shrink-0 items-center justify-center [&_svg]:h-5 [&_svg]:w-5 ${statTones[tone]}`}>{icon}</div><div className="min-w-0"><p className="text-xs text-abyss-5">{label}</p><p className="truncate text-sm text-abyss-7"><span className="text-xl font-bold leading-6 text-abyss-9">{value}</span> {unit}</p></div></Card>;
}

// Looks exactly like the other stat cards (no hover state) on purpose: clicking
// it is a small easter egg that lists everyone who has signed in.
function ContributorsCard({ contributors }: { contributors: Contributor[] }) {
  return (
    <Popover onOpenChange={(open) => { if (open) void recordEasterEgg("contributors"); }}>
      <PopoverTrigger asChild>
        <button type="button" className="cursor-default rounded-lg text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2" aria-label={`${contributors.length} contributors. Show who has signed in`}>
          <StatCard icon={<Users />} tone="desert" label="Contributors" value={contributors.length} unit={contributors.length === 1 ? "person has signed in" : "people have signed in"} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 p-0">
        <div className="border-b border-carbon-3 px-4 py-3"><p className="text-sm font-medium text-abyss-9">Everyone who’s signed in</p><p className="text-xs text-abyss-5">{contributors.length} {contributors.length === 1 ? "person has" : "people have"} explored the library</p></div>
        <ul className="max-h-80 divide-y divide-carbon-2 overflow-y-auto">{contributors.map((person) => <li key={person.id} className="px-4 py-2"><UserIdentity id={person.id} name={person.name} src={person.avatar_url} email={person.email} /></li>)}</ul>
      </PopoverContent>
    </Popover>
  );
}

// The library card is the preview, who built it, its comments (with how many
// are new to you) and views, and the ways in. The description, tags and
// delete live in the viewer.
// Prototypes from Prototyping in MANTL behave a little differently (they open
// in a new tab with handoff and code links, and are archived at the source),
// so they get their own group above everything added by hand.
function LibraryGroups({ prototypes, view, onTagsChange }: { prototypes: PrototypeSummary[]; view: LibraryView; onTagsChange: (id: string, tags: string[]) => void }) {
  const mantl = prototypes.filter((prototype) => prototype.source === "mantl");
  const others = prototypes.filter((prototype) => prototype.source !== "mantl");
  return (
    <div className="space-y-10">
      {mantl.length ? <LibraryGroup view={view} descriptionAsTip title="MANTL vibe codes" count={mantl.length} mark={<img src="/mantl-mark.svg" alt="" className="h-8 w-8 [image-rendering:pixelated]" />} onTagsChange={onTagsChange} description="Built in the real Console with Claude Code and shared from Prototyping in MANTL. Each preview is a clickable recording on a private GitHub site, so it opens in a new tab, beside its handoff notes and code." prototypes={mantl} /> : null}
      {others.length ? <LibraryGroup view={view} descriptionAsTip onTagsChange={onTagsChange} title={mantl.length ? "All other prototypes" : "Prototypes"} count={others.length} description="Hosted prototypes added by hand: Claude artifacts, Replit apps and anything else with a link." prototypes={others} /> : null}
    </div>
  );
}

// A small info icon whose explanation shows on hover, keyboard focus or tap, in
// the same tooltip style as the keycap buttons.
function InfoTip({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <span className="group/tip relative inline-flex">
      <button type="button" aria-label={label} aria-describedby={id} className="inline-grid h-6 w-6 place-items-center rounded text-abyss-5 transition-colors hover:text-marine-5 focus-visible:text-marine-5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2 [&_svg]:h-4 [&_svg]:w-4"><Info /></button>
      <span id={id} role="tooltip" className="pixel-notch pointer-events-none absolute left-0 top-full z-20 mt-2 w-72 max-w-[calc(100vw-3rem)] bg-carbon-9 px-3 py-2 text-xs font-normal leading-4 text-abyss-0 opacity-0 transition-opacity group-hover/tip:opacity-100 group-focus-within/tip:opacity-100">{children}</span>
    </span>
  );
}

function LibraryGroup({ title, count, description, descriptionAsTip = false, mark, prototypes, view, onTagsChange }: { view: LibraryView; title: string; count: number; description: string; descriptionAsTip?: boolean; mark?: React.ReactNode; prototypes: PrototypeSummary[]; onTagsChange: (id: string, tags: string[]) => void }) {
  return (
    <section aria-label={title}>
      <div className={cn("mb-4 flex gap-3 border-b-2 border-carbon-2 pb-3", descriptionAsTip ? "items-center" : "items-start")}>
        {mark ? <div className="pixel-notch flex h-10 w-10 shrink-0 items-center justify-center bg-marine-0">{mark}</div> : null}
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base text-abyss-9">{title}<span className="text-xs font-normal text-abyss-5">{count}</span>{descriptionAsTip ? <InfoTip label={`About ${title}`}>{description}</InfoTip> : null}</h2>
          {descriptionAsTip ? null : <p className="mt-0.5 text-sm text-abyss-5">{description}</p>}
        </div>
      </div>
      {view === "list"
        ? <Card className="divide-y-2 divide-carbon-2">{prototypes.map((prototype) => <PrototypeRow key={prototype.id} prototype={prototype} related={prototypes} onTagsChange={(tags) => onTagsChange(prototype.id, tags)} />)}</Card>
        : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{prototypes.map((prototype) => <PrototypeCard key={prototype.id} prototype={prototype} related={prototypes} onTagsChange={(tags) => onTagsChange(prototype.id, tags)} />)}</div>}
    </section>
  );
}

// What a library card and a list row both need to know about a prototype.
function usePrototypeFacts(prototype: PrototypeSummary, related: PrototypeSummary[]) {
  const { user } = useAuth();
  // Owners, the member who added it, and accepted collaborators can edit details straight from the gallery.
  const { collaborators } = useCollaboration();
  const canEdit = isEditor(prototype, user?.id, collaborators);
  const platform = detectPlatform(prototype.url, prototype.embed_mode);
  const viewerUrl = `/p/${prototype.id}`;
  const comments = prototype.comment_times?.length ?? prototype.open_comment_count;
  const unread = unreadCount(prototype.id, prototype.comment_times);
  const views = prototype.view_count ?? 0;
  // New since this browser's last visit, unless you added it yourself.
  const cutoff = libraryVisitCutoff();
  const isNew = Boolean(cutoff && prototype.created_at > cutoff && user?.id !== prototype.owner_id && user?.id !== prototype.created_by);
  // A MANTL prototype started from another one (pnpm start-from) says so,
  // linking to that one's page here when it is in the library, else to the gallery.
  const basedOn = prototype.source === "mantl" ? prototype.source_meta?.based_on ?? null : null;
  const parent = basedOn ? related.find((candidate) => candidate.source === "mantl" && candidate.source_meta?.name === basedOn) ?? null : null;
  const parentUrl = parent ? `/p/${parent.id}` : basedOn && prototype.source_meta?.gallery_url ? `${prototype.source_meta.gallery_url}${basedOn}/` : null;
  // Prototypes from Prototyping in MANTL and other private GitHub Pages sites
  // can't be framed: their preview is the gallery thumbnail, the card opens the
  // site, its handoff notes and its code in new tabs, and its name and
  // comments link lead to its page for the conversation.
  const newTabOnly = opensInNewTabOnly(prototype);
  // Prototyping in MANTL took the preview down after 30 idle days; opening it wakes it.
  const asleep = isAsleep(prototype);
  return { canEdit, platform, viewerUrl, comments, unread, views, isNew, basedOn, parent, parentUrl, newTabOnly, asleep };
}

function PrototypeCard({ prototype, related = [], onTagsChange }: { prototype: PrototypeSummary; related?: PrototypeSummary[]; onTagsChange: (tags: string[]) => void }) {
  const [editOpen, setEditOpen] = useState(false);
  const { canEdit, platform, viewerUrl, comments, unread, views, isNew, basedOn, parent, parentUrl, newTabOnly, asleep } = usePrototypeFacts(prototype, related);
  // The card no longer clips (its keycaps' tooltips rise above it), so the preview rounds its own top corners.
  const previewClass = "tone preview-lift relative block h-44 overflow-hidden rounded-t-[6px] border-b-2 border-carbon-2 bg-carbon-1 focus-visible:outline-none";
  const preview = <>
    {isNew ? <span className="pixel-notch absolute left-3 top-3 z-10 bg-tiaga-6 px-2 py-0.5 font-pixel text-xs text-abyss-0">New</span> : null}
    {asleep ? <span className="pixel-notch absolute right-3 top-3 z-10 flex items-center gap-1 bg-carbon-9 px-2 py-0.5 font-pixel text-xs text-abyss-0" title={sleepHint(prototype)}><Moon className="h-3 w-3" />{sleepLabel(prototype)}</span> : null}
    <div className="h-full w-full">{thumbnailOf(prototype) ? <img src={thumbnailOf(prototype) ?? ""} alt="" loading="lazy" className={cn("h-full w-full object-cover", prototype.custom_thumbnail_url ? "object-center" : "object-left-top")} /> : platform?.external ? <PlatformPreview platform={platform} /> : prototype.embed_mode === "live" && !newTabOnly ? <div className="pointer-events-none absolute left-0 top-0 h-[720px] w-[1280px] origin-top-left scale-[0.3] bg-abyss-0"><iframe title={`${prototype.name} preview`} src={prototype.url} loading="lazy" tabIndex={-1} className="h-full w-full border-0" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" /></div> : newTabOnly ? <MantlPreview prototype={prototype} /> : <div className="flex h-full items-center justify-center text-xs text-abyss-5">Opens in a new tab</div>}</div>
  </>;

  return (
    <Card className="tone-on-hover pixel-lift group flex flex-col hover:border-marine-2 focus-within:border-marine-2">
      {newTabOnly
        ? <a href={launchUrl(prototype)} target="_blank" rel="noopener noreferrer" onClick={() => void recordView(prototype.id)} className={previewClass} aria-label={`Open ${prototype.name} in a new tab`}>{preview}</a>
        : <Link to={viewerUrl} className={previewClass} aria-label={`Open ${prototype.name}`}>{preview}</Link>}
      <div className="flex flex-1 flex-col gap-1.5 px-5 pb-4 pt-3">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h3 className="truncate text-base leading-5 text-abyss-9">{newTabOnly ? <Link to={viewerUrl} className="hover:text-marine-5 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2">{prototype.name}</Link> : prototype.name}</h3>
          {canEdit || newTabOnly ? <div className="flex shrink-0 items-center gap-1 [&_button]:min-h-7 [&_button]:px-2 [&_svg]:!h-4 [&_svg]:!w-4">{canEdit ? <Button variant="ghost" size="sm" aria-label={`Edit details for ${prototype.name}`} title="Edit details" onClick={() => setEditOpen(true)}><Pencil /></Button> : null}{newTabOnly ? <TagButton prototypeId={prototype.id} tags={prototype.tags} onChange={onTagsChange} /> : null}</div> : null}
        </div>
        <div className="tone flex min-w-0 items-center gap-1.5 text-xs text-abyss-5">
          <UserAvatar id={prototype.owner_id} name={prototype.owner_name} className="h-5 w-5 text-[10px]" />
          <span className="truncate" title={prototype.source === "mantl" && prototype.source_meta?.author ? `Shared from GitHub as ${prototype.source_meta.author}` : undefined}>{displayName(prototype.owner_name)}</span>
          <CollaboratorAvatars prototypeId={prototype.id} />
          <span aria-hidden>·</span>
          <span className="shrink-0" title={`Last updated ${formatExact(lastUpdatedAt(prototype))}`}>Updated {formatRelativeTime(lastUpdatedAt(prototype))}</span>
          {comments || newTabOnly ? <><span aria-hidden>·</span><Link to={viewerUrl} className="flex shrink-0 items-center gap-1 hover:text-marine-5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2" aria-label={`${comments} comments${unread ? `, ${unread} new` : ""}`}><MessageSquare className="h-3.5 w-3.5" />{comments}{unread ? <span className="pixel-notch bg-marine-5 px-1 text-[10px] leading-4 text-abyss-0">{unread} new</span> : null}</Link></> : null}
          {views ? <><span aria-hidden>·</span><span className="flex shrink-0 items-center gap-1" title={`${views} ${views === 1 ? "person has" : "people have"} opened this`}><Eye className="h-3.5 w-3.5" />{views}</span></> : null}
        </div>
        {asleep ? <p className="tone flex items-center gap-1 text-xs text-abyss-5"><Moon className="h-3.5 w-3.5 shrink-0" />{sleepHint(prototype)}</p> : null}
        {basedOn ? <p className="tone text-xs text-abyss-5">Based on {parent ? <Link to={parentUrl!} className="text-marine-5 hover:underline">{parent.name}</Link> : parentUrl ? <a href={parentUrl} target="_blank" rel="noopener noreferrer" className="text-marine-5 hover:underline">{basedOn}</a> : basedOn}</p> : null}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2 [&_svg]:!h-4 [&_svg]:!w-4">
          {newTabOnly ? <NewTabLinks prototype={prototype} /> : <>
            <Button asChild><Link to={viewerUrl}>Open</Link></Button>
            <Button asChild variant="outline"><a href={launchUrl(prototype)} target="_blank" rel="noopener noreferrer" onClick={() => void recordView(prototype.id)}><ExternalLink />New tab</a></Button>
          </>}
        </div>
      </div>
      <EditDetailsLauncher prototype={prototype} open={editOpen} onOpenChange={setEditOpen} />
    </Card>
  );
}

// The same prototype as a row, for scanning many at once: a small preview, the
// name with who and when, its tags, activity, and the same ways in as the card.
// The thumbnail is a still image or a plain tile (never a live frame), so a long
// list stays light. The tags hide first (below xl), then the counts, then the actions wrap below.
function PrototypeRow({ prototype, related = [], onTagsChange }: { prototype: PrototypeSummary; related?: PrototypeSummary[]; onTagsChange: (tags: string[]) => void }) {
  const [editOpen, setEditOpen] = useState(false);
  const { canEdit, viewerUrl, comments, unread, views, isNew, basedOn, parent, parentUrl, newTabOnly, asleep } = usePrototypeFacts(prototype, related);
  const thumbnail = thumbnailOf(prototype);
  const thumbClass = "tone preview-lift relative block h-[58px] w-[104px] shrink-0 overflow-hidden rounded-md border-2 border-carbon-2 bg-carbon-1 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2";
  const thumb = <>
    {isNew ? <span className="pixel-notch absolute left-1 top-1 z-10 bg-tiaga-6 px-1 font-pixel text-[10px] leading-4 text-abyss-0">New</span> : null}
    <div className="h-full w-full">{thumbnail ? <img src={thumbnail} alt="" loading="lazy" className={cn("h-full w-full object-cover", prototype.custom_thumbnail_url ? "object-center" : "object-left-top")} /> : <div className={cn("flex h-full w-full items-center justify-center", prototype.source === "mantl" ? "canvas-dark" : "text-abyss-5")}>{prototype.source === "mantl" ? <img src="/mantl-mark.svg" alt="" className="h-6 w-6 [image-rendering:pixelated]" /> : <LayoutGrid className="h-5 w-5" />}</div>}</div>
  </>;
  const tags = prototype.tags.map((id) => tagInfo(id)).filter((tag): tag is NonNullable<ReturnType<typeof tagInfo>> => Boolean(tag));

  return (
    <div className="tone-on-hover group flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:flex-nowrap hover:bg-carbon-0 focus-within:bg-carbon-0">
      {newTabOnly
        ? <a href={launchUrl(prototype)} target="_blank" rel="noopener noreferrer" onClick={() => void recordView(prototype.id)} className={thumbClass} aria-label={`Open ${prototype.name} in a new tab`}>{thumb}</a>
        : <Link to={viewerUrl} className={thumbClass} aria-label={`Open ${prototype.name}`}>{thumb}</Link>}
      <div className="flex min-w-0 flex-1 basis-32 flex-col gap-0.5 sm:basis-48">
        <h3 className="truncate text-base leading-5 text-abyss-9"><Link to={viewerUrl} className="hover:text-marine-5 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2">{prototype.name}</Link></h3>
        <div className="tone flex min-w-0 items-center gap-1.5 text-xs text-abyss-5">
          <UserAvatar id={prototype.owner_id} name={prototype.owner_name} className="h-5 w-5 text-[10px]" />
          <span className="truncate" title={prototype.source === "mantl" && prototype.source_meta?.author ? `Shared from GitHub as ${prototype.source_meta.author}` : undefined}>{displayName(prototype.owner_name)}</span>
          <CollaboratorAvatars prototypeId={prototype.id} />
          <span aria-hidden>·</span>
          <span className="min-w-0 truncate" title={`Last updated ${formatExact(lastUpdatedAt(prototype))}`}>Updated {formatRelativeTime(lastUpdatedAt(prototype))}</span>
        </div>
        {asleep ? <p className="tone flex min-w-0 items-center gap-1 text-xs text-abyss-5"><Moon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{sleepHint(prototype)}</span></p> : null}
        {basedOn ? <p className="tone truncate text-xs text-abyss-5">Based on {parent ? <Link to={parentUrl!} className="text-marine-5 hover:underline">{parent.name}</Link> : parentUrl ? <a href={parentUrl} target="_blank" rel="noopener noreferrer" className="text-marine-5 hover:underline">{basedOn}</a> : basedOn}</p> : null}
      </div>
      <div className="tone hidden w-52 shrink-0 flex-col items-start gap-1 xl:flex" aria-label={tags.length ? "Tags" : undefined}>
        {tags.slice(0, 2).map((tag, index) => <div key={tag.id} className="flex max-w-full items-center gap-1">
          <span className="inline-flex h-6 min-w-0 items-center gap-1 whitespace-nowrap rounded border border-carbon-5 bg-abyss-0 px-2 text-xs text-abyss-9" title={tag.hint}><span aria-hidden>{tag.emoji}</span>{tag.label}</span>
          {index === 1 && tags.length > 2 ? <span tabIndex={0} className="inline-flex h-6 shrink-0 items-center rounded border border-carbon-5 bg-carbon-1 px-2 text-xs text-abyss-5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2" title={tags.slice(2).map((tag) => tag.label).join(", ")} aria-label={`${tags.length - 2} more tags: ${tags.slice(2).map((tag) => tag.label).join(", ")}`}>+{tags.length - 2}</span> : null}
        </div>)}
      </div>
      <div className="tone hidden shrink-0 flex-col gap-1 text-xs text-abyss-5 max-sm:flex md:flex md:w-28">
        {comments || newTabOnly ? <Link to={viewerUrl} className="flex items-center gap-1 hover:text-marine-5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2" aria-label={`${comments} comments${unread ? `, ${unread} new` : ""}`}><MessageSquare className="h-3.5 w-3.5" />{comments}{unread ? <span className="pixel-notch bg-marine-5 px-1 text-[10px] leading-4 text-abyss-0">{unread} new</span> : null}</Link> : <span className="invisible flex items-center gap-1" aria-hidden><MessageSquare className="h-3.5 w-3.5" />0</span>}
        {views ? <span className="hidden items-center gap-1 md:flex" title={`${views} ${views === 1 ? "person has" : "people have"} opened this`}><Eye className="h-3.5 w-3.5" />{views}</span> : <span className="invisible hidden items-center gap-1 md:flex" aria-hidden><Eye className="h-3.5 w-3.5" />0</span>}
      </div>
      <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:pl-[120px] sm:ml-auto sm:justify-end md:w-[17rem] lg:w-[19rem] xl:w-[22rem] [&_svg]:!h-4 [&_svg]:!w-4">
        {canEdit ? <Button variant="ghost" size="sm" className="min-h-7 px-2" aria-label={`Edit details for ${prototype.name}`} title="Edit details" onClick={() => setEditOpen(true)}><Pencil /></Button> : null}
        {newTabOnly ? <span className="[&_button]:min-h-7 [&_button]:px-2"><TagButton prototypeId={prototype.id} tags={prototype.tags} onChange={onTagsChange} /></span> : null}
        {newTabOnly ? <NewTabLinks prototype={prototype} /> : <>
          <Button asChild><Link to={viewerUrl}>Open</Link></Button>
          <Button asChild variant="outline"><a href={launchUrl(prototype)} target="_blank" rel="noopener noreferrer" onClick={() => void recordView(prototype.id)}><ExternalLink />New tab</a></Button>
        </>}
      </div>
      <EditDetailsLauncher prototype={prototype} open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}

function EmptyState({ icon, title, children, action }: { icon: React.ReactNode; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <Card className="flex min-h-64 flex-col items-center justify-center border-dashed border-carbon-3 px-6 py-8 text-center"><div className="pixel-notch mb-4 flex h-10 w-10 items-center justify-center bg-marine-0 text-marine-5 [&_svg]:h-5 [&_svg]:w-5">{icon}</div><h2 className="text-base text-abyss-9">{title}</h2><p className="mt-1 max-w-sm text-sm text-abyss-5">{children}</p>{action ? <div className="mt-4">{action}</div> : null}</Card>;
}

function EmptySearch() {
  return <EmptyState icon={<Search />} title="No prototypes found">Try a different search term or tag.</EmptyState>;
}

function EmptyLibrary({ onAdd }: { onAdd: () => void }) {
  return <EmptyState icon={<LayoutGrid />} title="Your library is empty" action={<Button size="lg" onClick={onAdd}><Plus />Add your first prototype</Button>}>Add a hosted prototype to give your team a shared place for focused feedback.</EmptyState>;
}

function SkeletonGrid() {
  return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((item) => <Card key={item} className="overflow-hidden"><Skeleton className="h-44 rounded-none" /><div className="space-y-2 px-6 py-4"><Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-56" /><Skeleton className="mt-4 h-8 w-28" /></div></Card>)}</div>;
}

function LibraryError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <EmptyState icon={<RotateCcw />} title="We couldn’t load your prototypes" action={<Button variant="secondary" size="lg" onClick={onRetry}>Try again</Button>}>{message}</EmptyState>;
}

function formatRelativeTime(value: string) {
  const age = Date.now() - new Date(value).getTime();
  const minutes = Math.max(1, Math.round(age / 60000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function builderCount(prototypes: PrototypeSummary[]) {
  return new Set(prototypes.map((prototype) => prototype.owner_id ?? prototype.created_by ?? prototype.owner_slack_id).filter(Boolean)).size;
}

export default App;
