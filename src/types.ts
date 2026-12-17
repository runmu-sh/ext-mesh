/** The `Mesh 1` GMCP package (Torchship), as the extension holds it after normalizing. */

/** Where a post written on the pad is: held (no carrier), sent (on its way, light lag), delivered, bounced. */
export type MeshOutboxStatus = 'held' | 'sent' | 'delivered' | 'bounced';

export interface MeshBoard {
  /** The board's key (`general`, `trade`, `ads`): what `Mesh.List` and `Mesh.Post` take. */
  key: string;
  title: string;
  description: string;
  /** Topics on it. */
  topics: number;
  /** Last activity (unix seconds, 0 when none) and that time in game words. */
  last: number;
  last_when: string;
}

export interface MeshPost {
  /** The topic's board-wide number and the post's row in it (row 1 starts the topic). */
  topic: number;
  row: number;
  board: string;
  board_title: string;
  /** The topic's title. */
  title: string;
  /** The alias the post went out under. */
  handle: string;
  /** The text ("" when taken down); in the feed cut short, with `clipped`. */
  text: string;
  clipped: boolean;
  /** When it went up: unix seconds (for order) and in game words. */
  at: number;
  when: string;
  edited: boolean;
  starter: boolean;
  deleted: boolean;
  /** The reader's own post. */
  mine: boolean;
  /** Someone else's post in a topic the reader started. */
  yours: boolean;
  /** Past the pad's read mark for that topic. */
  new: boolean;
}

export interface MeshOutboxEntry {
  id: number;
  kind: 'start' | 'reply';
  board: string;
  board_title: string;
  /** 0 for a new topic not yet up. */
  topic: number;
  title: string;
  text: string;
  status: MeshOutboxStatus;
  when: string;
  arrives_when: string;
  /** Why it bounced. */
  note: string;
}

/** `Mesh.Feed`. */
export interface MeshFeed {
  /** The carried pad has the Mesh Board app (installed; it may be stopped, see `error`). */
  available: boolean;
  /** The pad reaches the Mesh now; false with `cached` means the pad's last sync. */
  live: boolean;
  /** The alias posts go out under. */
  handle: string;
  /** Why there is no feed (no pad, the app stopped, no carrier and nothing synced…), in the game's words. */
  error?: string;
  /** Off-net: when the pad last synced (unix seconds) and that time in game words. */
  cached?: number;
  cached_when?: string;
  unread: number;
  boards: MeshBoard[];
  posts: MeshPost[];
  outbox: MeshOutboxEntry[];
}

export interface MeshTopicRow {
  topic: number;
  title: string;
  handle: string;
  at: number;
  when: string;
  last: number;
  last_when: string;
  replies: number;
  rows: number;
  new: boolean;
  mine: boolean;
}

/** `Mesh.Board`: one page of a board's topics. */
export interface MeshBoardPage {
  board: string;
  title: string;
  description: string;
  page: number;
  pages: number;
  total: number;
  live: boolean;
  cached?: number;
  error?: string;
  topics: MeshTopicRow[];
}

export interface MeshPending { id: number; status: MeshOutboxStatus; handle: string; text: string; when: string }

/** `Mesh.Topic`: one page of a topic. */
export interface MeshTopic {
  topic: number;
  board: string;
  board_title: string;
  title: string;
  page: number;
  pages: number;
  total: number;
  live: boolean;
  cached?: number;
  error?: string;
  posts: MeshPost[];
  /** The reader's own replies still on the pad (held, on their way, or sent since the sync). */
  pending: MeshPending[];
}

/** `Mesh.Result`: how a write went, in the game's words. */
export interface MeshResult {
  action: 'post' | 'reply' | 'edit' | 'delete' | 'drop' | 'flush' | string;
  ok: boolean;
  text: string;
  status?: 'posted' | 'queued' | 'held';
  topic?: number;
  row?: number;
  gone?: boolean;
  ref?: string | number;
}

/** What the panel is showing over the feed. */
export type MeshView =
  | { kind: 'board'; board: string; title: string; page: number; data: MeshBoardPage | null }
  | { kind: 'topic'; topic: number; title: string; page: number; data: MeshTopic | null }
  | { kind: 'compose'; mode: 'post' | 'reply' | 'edit'; board: string; topic: number; row: number; title: string; body: string; was: string; ref: string; sending: boolean; error: string };

/** Post text the server accepts. */
export const BODY_MAX = 4096;
export const TITLE_MAX = 200;

/** Setting keys (`ext.mesh.<key>`). */
export const SETTINGS = { alerts: 'alerts', mineOnly: 'alerts.mine' } as const;

/** What the extension exports to other extensions. */
export interface MeshApi {
  /** The session's last feed (a copy), or null. */
  feed(sid?: string): MeshFeed | null;
  /** Ask for the feed now. */
  refresh(sid?: string): Promise<boolean>;
  /** Open the panel on a topic. */
  openTopic(topic: number, sid?: string): void;
}
