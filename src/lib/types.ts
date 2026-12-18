export type EmbedMode = "live" | "new_tab";

export type PrototypeSummary = {
  id: string;
  name: string;
  url: string;
  description: string | null;
  owner_id: string | null;
  owner_slack_id: string | null;
  owner_name: string;
  slack_channel_id: string | null;
  slack_channel_name: string | null;
  embed_mode: EmbedMode;
  embed_reason: string | null;
  favicon_url: string | null;
  /** Category ids from src/lib/tags.ts. */
  tags: string[];
  /** Console or Self-serve (src/lib/surfaces.ts); unset until the owner picks one. */
  surface?: "console" | "self_serve" | null;
  /** "manual" when added in the app, "mantl" when registered by Prototyping in MANTL. */
  source: "manual" | "mantl";
  /** For mantl: the proto/<name> branch. */
  source_key: string | null;
  source_meta: { name?: string; branch?: string; commit?: string; author?: string; gallery_url?: string; code_url?: string; handoff_url?: string | null; pages?: number; based_on?: string | null; download_url?: string | null; created?: string | null; updated?: string | null } | null;
  /** Set when the preview was taken down at the source; comments stay. */
  archived_at: string | null;
  /** For mantl: a public copy of the gallery thumbnail. */
  thumbnail_url: string | null;
  /** A thumbnail a member uploaded; shown in preference to thumbnail_url and never replaced by a MANTL share. */
  custom_thumbnail_url?: string | null;
  /** How many times a custom thumbnail has been set (kept by a database trigger). */
  thumbnail_changes?: number;
  /** When the prototype was last re-published; unset until the last-published migration is applied. */
  last_published_at?: string | null;
  /** For mantl: the GitHub login that last shared it. The owner does not change when someone else shares. */
  last_shared_by?: string | null;
  /** Added to url when launching, so people land on the prototype (see startPath.ts). */
  start_path?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  open_comment_count: number;
  /** When each comment on it was posted; the library counts the unread ones. */
  comment_times?: string[];
  /** For mantl: when anyone last opened the preview (the sleep workflow reads it). */
  last_viewed_at?: string | null;
  /** For mantl: set while the preview is asleep (taken down after 30 idle days). */
  asleep_at?: string | null;
  /** For mantl: when waking it was last started (the rebuild takes about 15 minutes). */
  wake_requested_at?: string | null;
  /** How many members have opened it (prototype_views). */
  view_count?: number;
};

export type CollaboratorStatus = "pending" | "accepted" | "declined";

/** An invitation to collaborate on a prototype, and its answer. */
export type Collaborator = {
  prototype_id: string;
  profile_id: string;
  invited_by: string;
  status: CollaboratorStatus;
  invited_at: string;
  accepted_at: string | null;
};

export type SlackUser = {
  id: string;
  name: string;
  avatar_url: string | null;
};

export type SlackChannel = {
  id: string;
  name: string;
  is_private: boolean;
};

export type SlackDirectory = {
  users: SlackUser[];
  channels: SlackChannel[];
};

export type EmbedCheck = {
  embeddable: boolean;
  reason: string;
  final_url: string;
  title: string | null;
  favicon_url: string | null;
  requires_sign_in: boolean;
};

export type Viewport = 1440 | 768 | 390;

export type CommentAuthor = {
  id: string;
  name: string;
  avatar_url: string | null;
  email?: string | null;
};

export type ReplyRecord = {
  id: string;
  comment_id: string;
  author_id: string;
  body: string;
  slack_ts: string | null;
  created_at: string;
  author?: CommentAuthor;
};

export type CommentRecord = {
  id: string;
  prototype_id: string;
  author_id: string;
  body: string;
  page_url: string | null;
  status: "open" | "resolved";
  screen_label: string | null;
  viewport: Viewport | null;
  x_pct: number | null;
  y_pct: number | null;
  selector: string | null;
  scroll_y: number | null;
  snapshot_url: string | null;
  slack_ts: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
  author?: CommentAuthor;
  replies: ReplyRecord[];
  /** Profile ids of the members who upvoted this comment. */
  upvoters: string[];
};
