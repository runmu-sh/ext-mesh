/**
 * Mesh (@runmu.sh/ext-mesh): the in-character Mesh boards of Torchship (General, Buy / Sell, Advertisements) in a
 * panel, as the Mesh Board app on the character's wristpad sees them. Only the IC boards; the OOC @forums are not here.
 *
 * The game sends GMCP `Mesh.Feed` (on login and Core.Supports, whenever a post lands, is edited or taken down, when
 * the pad's outbox or read marks change, and when the pad gains or loses its carrier): the newest posts, the boards,
 * the outbox, or the reason there is no feed (no wristpad, the app not installed or stopped, no carrier and nothing
 * synced). Off-net it carries `cached` (the pad's last sync) and the panel says NO CARRIER · LAST SYNC <when>.
 * `Mesh.List` / `Mesh.Read` ask for a board's topics (`Mesh.Board`) and a topic's posts (`Mesh.Topic`, which marks the
 * pad read); `Mesh.Post`, `Reply`, `Edit`, `Delete` and `Drop` write, each answered by `Mesh.Result` in the words the
 * =board app prints (posted, on its way with light lag, or held on the pad until a sync). Every id is the board-wide
 * topic number and row the =board app shows; the extension never sees an object or character id.
 *
 * The panel: a status line (LIVE · as <alias>, or NO CARRIER · LAST SYNC <when>) with [ REFRESH ]; FEED | BOARDS tabs
 * and [ NEW TOPIC ]. FEED: ┤OUTBOX├ (posts held or on their way, [ DROP ] for a held one) and ┤LATEST├ (newest first,
 * NEW / YOURS / REPLY TO YOU tags), [ MARK ALL READ ]. BOARDS: each board with its topic count and last activity. A
 * board opens its topics (paged), a post or topic opens the topic: every post with EDIT and TAKE DOWN on your own
 * (live only), your replies still on the pad, and a reply box (Ctrl+Enter). NEW TOPIC and EDIT open a compose view.
 *
 * The badge is the feed's unread count. New posts by others raise a toast (grouped, with READ), and a reply to a topic
 * you started a mention, on the effect owner only and never on replay; Settings can limit alerts to replies to you.
 * The panel is always listed in Views, and added on its own the first time a session's pad has the app. When it can't
 * show the boards it says why, as Spacebook does: DISCONNECTED (no session, or the link is down), WAITING FOR THE MESH
 * (connected, no feed yet), or NO SIGNAL over the game's reason (no wristpad, no app, the app stopped, no carrier and
 * nothing synced).
 * Activation is `onGmcp:Mesh`. Like Spacebook, a connected session without a feed asks (`Mesh.Get`) on a backoff and
 * re-declares `Mesh 1` from the second step, never disposing a declaration early.
 */
import { defineExtension, h, type Dispose, type Mu, type PanelMountCtx } from '@muclient/sdk';
import { COPY } from './copy';
import { BODY_MAX, SETTINGS, TITLE_MAX, type MeshApi, type MeshBoard, type MeshBoardPage, type MeshFeed, type MeshOutboxEntry, type MeshPending, type MeshPost, type MeshResult, type MeshTopic, type MeshTopicRow, type MeshView } from './types';

export type { MeshApi, MeshBoard, MeshBoardPage, MeshFeed, MeshOutboxEntry, MeshOutboxStatus, MeshPending, MeshPost, MeshResult, MeshTopic, MeshTopicRow, MeshView } from './types';
export { BODY_MAX, SETTINGS, TITLE_MAX } from './types';
export { COPY } from './copy';

const ID = 'mesh';
const PKG = 'Mesh.Feed';
/** What `mu.gmcp.supports` declares (the manifest's package, re-declared at runtime to heal a lost declaration). */
export const SUPPORTS = ['Mesh 1'];
/** Synced per world: posts already announced, as "topic:row" (the last 500). */
const SEEN_KEY = 'seen.posts';

/** The `Mesh.Get` schedule while a connected session holds no feed, in ms (as Spacebook's). Mutable for tests. */
export const RETRY: { delays: number[]; redeclareFrom: number; redeclareMax: number; redeclareGap: number; refreshGap: number } =
  { delays: [2_000, 6_000, 15_000, 40_000, 90_000], redeclareFrom: 1, redeclareMax: 24, redeclareGap: 30_000, refreshGap: 5_000 };
export const retryDelay = (step: number) => RETRY.delays[Math.min(step, RETRY.delays.length - 1)] ?? 90_000;
export const DECLARE_MAX = 1000;

/** A relative time: `then` in unix seconds, `now` in ms. */
export function agoOf(then: number, now = Date.now()): string {
  const s = Math.max(0, Math.round(now / 1000 - then));
  if (s < 10) return COPY.ago.now;
  if (s < 60) return COPY.ago.s(s);
  const m = Math.round(s / 60);
  if (m < 60) return COPY.ago.min(m);
  const hh = Math.round(m / 60);
  if (hh < 48) return COPY.ago.h(hh);
  return COPY.ago.d(Math.round(hh / 24));
}

// ─── normalizing what the server sends ─────────────────────────────────────────────────────────────────────────
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0);
const bool = (v: unknown) => v === true || v === 1;
const arr = <T>(v: unknown, f: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(f).filter((x): x is T => x !== null) : []);
const STATUSES = new Set(['held', 'sent', 'delivered', 'bounced']);

export function postOf(v: unknown): MeshPost | null {
  const d = obj(v);
  if (!d || int(d.topic) <= 0 || int(d.row) <= 0) return null;
  return {
    topic: int(d.topic), row: int(d.row), board: str(d.board), board_title: str(d.board_title) || 'Mesh', title: str(d.title), handle: str(d.handle) || 'someone',
    text: str(d.text), clipped: bool(d.clipped), at: int(d.at), when: str(d.when), edited: bool(d.edited), starter: bool(d.starter), deleted: bool(d.deleted),
    mine: bool(d.mine), yours: bool(d.yours), new: bool(d.new),
  };
}
export function boardOf(v: unknown): MeshBoard | null {
  const d = obj(v);
  if (!d || !str(d.key)) return null;
  return { key: str(d.key), title: str(d.title) || str(d.key), description: str(d.description), topics: int(d.topics), last: int(d.last), last_when: str(d.last_when) };
}
export function entryOf(v: unknown): MeshOutboxEntry | null {
  const d = obj(v);
  if (!d || !STATUSES.has(str(d.status))) return null;
  return {
    id: int(d.id), kind: str(d.kind) === 'start' ? 'start' : 'reply', board: str(d.board), board_title: str(d.board_title) || 'Mesh', topic: int(d.topic), title: str(d.title),
    text: str(d.text), status: str(d.status) as MeshOutboxEntry['status'], when: str(d.when), arrives_when: str(d.arrives_when), note: str(d.note),
  };
}
/** A `Mesh.Feed` payload, or null when it is not one. Exported for tests. */
export function feedOf(data: unknown): MeshFeed | null {
  const d = obj(data);
  if (!d || !('available' in d)) return null;
  const f: MeshFeed = {
    available: bool(d.available), live: bool(d.live), handle: str(d.handle), unread: int(d.unread),
    boards: arr(d.boards, boardOf), posts: arr(d.posts, postOf), outbox: arr(d.outbox, entryOf),
  };
  const error = str(d.error).trim();
  if (error) f.error = error;
  if (int(d.cached) > 0) { f.cached = int(d.cached); f.cached_when = str(d.cached_when); }
  return f;
}
const topicRowOf = (v: unknown): MeshTopicRow | null => {
  const d = obj(v);
  if (!d || int(d.topic) <= 0) return null;
  return { topic: int(d.topic), title: str(d.title), handle: str(d.handle) || 'someone', at: int(d.at), when: str(d.when), last: int(d.last), last_when: str(d.last_when), replies: int(d.replies), rows: int(d.rows), new: bool(d.new), mine: bool(d.mine) };
};
/** A `Mesh.Board` payload. Exported for tests. */
export function boardPageOf(data: unknown): MeshBoardPage | null {
  const d = obj(data);
  if (!d || !str(d.board)) return null;
  const p: MeshBoardPage = { board: str(d.board), title: str(d.title) || str(d.board), description: str(d.description), page: Math.max(1, int(d.page)), pages: Math.max(1, int(d.pages)), total: int(d.total), live: bool(d.live), topics: arr(d.topics, topicRowOf) };
  if (str(d.error)) p.error = str(d.error);
  if (int(d.cached) > 0) p.cached = int(d.cached);
  return p;
}
const pendingOf = (v: unknown): MeshPending | null => {
  const d = obj(v);
  if (!d || !STATUSES.has(str(d.status))) return null;
  return { id: int(d.id), status: str(d.status) as MeshPending['status'], handle: str(d.handle), text: str(d.text), when: str(d.when) };
};
/** A `Mesh.Topic` payload. Exported for tests. */
export function topicOf(data: unknown): MeshTopic | null {
  const d = obj(data);
  if (!d || int(d.topic) <= 0) return null;
  const t: MeshTopic = {
    topic: int(d.topic), board: str(d.board), board_title: str(d.board_title) || 'Mesh', title: str(d.title), page: Math.max(1, int(d.page)), pages: Math.max(1, int(d.pages)),
    total: int(d.total), live: bool(d.live), posts: arr(d.posts, postOf), pending: arr(d.pending, pendingOf),
  };
  if (str(d.error)) t.error = str(d.error);
  if (int(d.cached) > 0) t.cached = int(d.cached);
  if (int(d.first) > 1) (t as MeshTopic & { first?: number }).first = int(d.first);
  return t;
}
/** A `Mesh.Result` payload. Exported for tests. */
export function resultOf(data: unknown): MeshResult | null {
  const d = obj(data);
  if (!d || !str(d.action) || !str(d.text)) return null;
  const r: MeshResult = { action: str(d.action), ok: bool(d.ok), text: str(d.text) };
  if (str(d.status)) r.status = str(d.status) as MeshResult['status'];
  if (int(d.topic) > 0) r.topic = int(d.topic);
  if (int(d.row) > 0) r.row = int(d.row);
  if (bool(d.gone)) r.gone = true;
  if (typeof d.ref === 'string' || typeof d.ref === 'number') r.ref = d.ref;
  return r;
}

/** The posts of a feed that should raise an alert: by someone else, past the read mark, not yet announced. */
export function freshPosts(feed: MeshFeed, seen: Set<string>, mineOnly: boolean): MeshPost[] {
  return feed.posts.filter((p) => p.new && !p.mine && !p.deleted && !seen.has(`${p.topic}:${p.row}`) && (!mineOnly || p.yours));
}

/** Text the server accepts: the length in characters (code points), as the counter shows it. */
export const lengthOf = (s: string) => [...s].length;

// ─── style ─────────────────────────────────────────────────────────────────────────────────────────────────────
const R = `.ext-panel[data-ext="${ID}"] .mu-mesh`;
/** Theme tokens only, every rule under the panel root; Spacebook's row and section metrics. */
export const MESH_CSS = `
${R} { height: 100%; display: flex; flex-direction: column; background: var(--bg); color: var(--fg); font-family: var(--font-mono); font-size: .9rem; box-sizing: border-box; }
${R} *, ${R} *::before, ${R} *::after { box-sizing: border-box; }
${R}:focus { outline: none; }
${R} .stat { display: flex; align-items: center; gap: 6px; padding: 3px 8px; font-size: .62rem; letter-spacing: .14em; text-transform: uppercase; color: var(--fg-faint); border-bottom: 1px solid var(--border); }
${R} .stat .lamp { width: 7px; height: 7px; background: var(--fg-faint); flex: none; }
${R} .stat.live .lamp { background: var(--ok, var(--accent-bright)); box-shadow: 0 0 6px var(--ok, var(--accent-bright)); }
${R} .stat.off .lamp { background: var(--gold); }
${R} .stat .lbl { color: var(--fg-dim); }
${R} .stat .who { text-transform: none; letter-spacing: .04em; color: var(--fg-dim); }
${R} .stat .refresh { margin-left: auto; }
${R} .bar { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; padding: 4px 8px; background: var(--bg-elev); border-bottom: 1px solid var(--accent); }
${R} .bar .grow { flex: 1; }
${R} .bar .vtitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .78rem; letter-spacing: .08em; text-transform: uppercase; color: var(--fg-dim); }
${R} .tab { border: 0; background: none; color: var(--fg-faint); font: inherit; font-size: .7rem; letter-spacing: .14em; text-transform: uppercase; padding: 2px 4px; border-bottom: 1px solid transparent; transition: color .12s ease, border-color .12s ease; }
${R} .tab[aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent-bright); }
${R} .tab:hover { color: var(--fg); }
${R} .scroll { flex: 1; overflow-y: auto; padding: 0 10px 8px; }
${R} .reason { margin: .9rem 0 0; display: flex; flex-direction: column; gap: 4px; }
${R} .reason .lbl { font-size: .64rem; letter-spacing: .14em; text-transform: uppercase; color: var(--fg-faint); }
${R} .reason .why { font-size: .82rem; color: var(--fg-dim); }
${R} .sec-head { margin: .9rem 0 .4rem; }
${R} .row { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 7px 6px 7px 2.4ch; border: 0; border-bottom: 1px solid var(--border); background: none; color: inherit; text-align: left; position: relative; font: inherit; transition: background-color .12s ease; }
${R} .row::before { content: "▸"; position: absolute; left: .6ch; top: 7px; color: transparent; transition: color .12s ease; }
${R} .row:hover, ${R} .row:focus-visible { background: var(--tint-row); }
${R} .row:hover::before, ${R} .row:focus-visible::before { color: var(--accent-bright); }
${R} .row.unread::before { color: var(--gold); }
${R} .row:focus-visible { outline: 2px solid var(--accent-bright); outline-offset: -2px; }
${R} .l1 { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
${R} .l1 .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); }
${R} .l1 .bd { font-size: .62rem; letter-spacing: .12em; text-transform: uppercase; color: var(--accent-bright); white-space: nowrap; }
${R} .l2 { font-size: .68rem; color: var(--fg-faint); letter-spacing: .04em; display: flex; flex-wrap: wrap; gap: 0 .8ch; }
${R} .l2 .h { color: var(--fg-dim); }
${R} .l3 { font-size: .8rem; color: var(--fg-dim); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; white-space: pre-wrap; overflow-wrap: anywhere; }
${R} .l3.gone { font-style: italic; color: var(--fg-faint); }
${R} .tag { font-size: .58rem; letter-spacing: .12em; text-transform: uppercase; white-space: nowrap; }
${R} .acts { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 0 2px; }
${R} .acts .grow { flex: 1; }
${R} .ob { display: flex; flex-direction: column; gap: 2px; padding: 6px 0 6px 2.4ch; border-bottom: 1px solid var(--border); position: relative; }
${R} .ob::before { content: "◇"; position: absolute; left: .6ch; top: 6px; color: var(--gold); }
${R} .ob .l3 { -webkit-line-clamp: 2; }
${R} .ob .bn { font-size: .7rem; color: var(--alert, var(--gold)); }
${R} .topic-head { padding: 8px 0 4px; font-size: .95rem; color: var(--fg); overflow-wrap: anywhere; }
${R} .post { padding: 8px 0 8px 2.4ch; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 4px; position: relative; }
${R} .post.unread::before { content: "▸"; position: absolute; left: .6ch; top: 8px; color: var(--gold); }
${R} .post .ph { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0 .9ch; font-size: .7rem; color: var(--fg-faint); }
${R} .post .ph .n { color: var(--fg-dim); }
${R} .post .ph .h { color: var(--accent-bright); }
${R} .post .tx { font-size: .84rem; color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere; }
${R} .post .tx.gone { font-style: italic; color: var(--fg-faint); }
${R} .post .pa { display: flex; gap: 6px; }
${R} .post.pending { opacity: .8; }
${R} .post.pending::before { content: "◇"; position: absolute; left: .6ch; top: 8px; color: var(--gold); }
${R} .pager { display: flex; align-items: center; gap: 8px; padding: 6px 0; font-size: .66rem; letter-spacing: .12em; text-transform: uppercase; color: var(--fg-faint); }
${R} .pager .grow { flex: 1; text-align: center; }
${R} .ed { display: flex; flex-direction: column; gap: 5px; padding: 8px 0; }
${R} .ed label { font-size: .62rem; letter-spacing: .14em; text-transform: uppercase; color: var(--fg-faint); }
${R} .ed textarea { width: 100%; min-height: 6em; resize: vertical; font-family: var(--font-mono); }
${R} .ed.reply textarea { min-height: 3.5em; }
${R} .ed input, ${R} .ed select { width: 100%; font-family: var(--font-mono); }
${R} .ed .ln { display: flex; align-items: center; gap: 6px; }
${R} .ed .len { flex: 1; font-size: .62rem; letter-spacing: .1em; color: var(--fg-faint); }
${R} .ed .len.over { color: var(--alert, var(--gold)); }
${R} .ed .err { font-size: .76rem; color: var(--alert, var(--gold)); }
${R} .ed .hint { font-size: .7rem; color: var(--fg-faint); }
${R} .note { margin: .6rem 0; font-size: .72rem; color: var(--fg-faint); }
`;

// ─── the extension ─────────────────────────────────────────────────────────────────────────────────────────────

/** An open panel's hooks for answers routed to it. */
interface PanelAnswer {
  board(p: MeshBoardPage): void;
  topic(t: MeshTopic): void;
  result(r: MeshResult): boolean;
  feed(): void;
  /** The session's link changed: redraw. */
  state(): void;
  openTopic(topic: number): void;
}

let refSeq = 0;
const nextRef = () => `m${Date.now().toString(36)}${(++refSeq).toString(36)}`;

export default defineExtension({
  activate(ctx) {
    const mu: Mu = ctx.mu;
    mu.ui.style(MESH_CSS);
    const css = mu.ui.css;

    const declare = () => { ctx.subscriptions.push(mu.gmcp.supports(SUPPORTS)); };
    declare();

    mu.settings.define({
      title: COPY.settingsTitle,
      items: [
        { key: SETTINGS.alerts, label: COPY.settingAlerts, default: true, kind: 'toggle', scope: 'world', hint: COPY.settingAlertsHint },
        { key: SETTINGS.mineOnly, label: COPY.settingMine, default: false, kind: 'toggle', scope: 'world', hint: COPY.settingMineHint },
      ],
    });

    const feeds = new Map<string, MeshFeed>();
    const panelAnswers = new Map<string, Set<PanelAnswer>>();
    const answersOf = (sid: string) => [...(panelAnswers.get(sid) ?? [])];
    const worldOf = (sid: string) => mu.sessions.list().find((s) => s.id === sid)?.worldId ?? null;
    const send = (sid: string, pkg: string, data: unknown) => mu.gmcp.send(pkg, data, sid);

    /** The badge, and alerts for posts not yet announced (the first feed of a world only fills the seen set). */
    const announce = (sid: string, feed: MeshFeed, replay: boolean) => {
      mu.panels.badge(ID, !feed.error && feed.unread > 0 ? { count: feed.unread } : null, sid);
      if (feed.error) return;
      const store = mu.storage.world(worldOf(sid), { sync: true });
      const had = store.get<string[] | null>(SEEN_KEY, null);
      const seen = new Set(had ?? []);
      const mineOnly = mu.settings.get<boolean>(SETTINGS.mineOnly, { sid }) === true;
      const fresh = had === null ? [] : freshPosts(feed, seen, false);
      const keys = (had === null ? feed.posts : fresh).map((p) => `${p.topic}:${p.row}`);
      if (had === null || keys.length) store.set(SEEN_KEY, [...seen, ...keys].slice(-500));
      if (replay || !mu.effects.owner(sid) || mu.settings.get<boolean>(SETTINGS.alerts, { sid }) === false) return;
      for (const p of fresh) {
        if (mineOnly && !p.yours) continue;
        const read = { label: COPY.read, run: () => openTopic(p.topic, sid) };
        if (p.yours) void mu.notify.mention({ sid, title: COPY.alertReplyTitle(p.handle, p.title), body: p.text, key: `mesh:${p.topic}:${p.row}` });
        else mu.ui.toast(COPY.alertTitle(p.handle, p.board_title), `${p.title}: ${p.text}`, { kind: COPY.resultKind, group: 'mesh-posts', action: read });
      }
    };

    // ─── asking for the feed (as Spacebook) ───
    const waits = new Map<string, { timer: ReturnType<typeof setTimeout> | null; step: number; redeclared: number }>();
    let lastDeclare = 0, declared = 0;
    const redeclare = (w: { redeclared: number } | null, minGap: number) => {
      const now = Date.now();
      if (declared >= DECLARE_MAX || now - lastDeclare < minGap || (w && w.redeclared >= RETRY.redeclareMax)) return false;
      if (w) w.redeclared++;
      declared++; lastDeclare = now; declare();
      return true;
    };
    const stopAsking = (sid: string) => { const w = waits.get(sid); if (w?.timer) { clearTimeout(w.timer); w.timer = null; } };
    const connected = (sid: string) => mu.sessions.list().find((s) => s.id === sid)?.state === 'connected';
    const askLater = (sid: string) => {
      const w = waits.get(sid);
      if (!w || feeds.has(sid) || !connected(sid)) { stopAsking(sid); return; }
      if (w.timer) clearTimeout(w.timer);
      w.timer = setTimeout(() => {
        w.timer = null;
        if (feeds.has(sid) || !connected(sid)) return;
        if (!mu.gmcp.negotiated(sid)) { askLater(sid); return; }
        if (w.step >= RETRY.redeclareFrom) redeclare(w, RETRY.redeclareGap);
        void send(sid, 'Mesh.Get', {});
        w.step++;
        askLater(sid);
      }, retryDelay(w.step));
    };
    const askFresh = (sid: string) => { const w = waits.get(sid); if (!w) return; stopAsking(sid); w.step = 0; w.redeclared = 0; askLater(sid); };
    const refreshNow = async (sid: string) => { redeclare(null, RETRY.refreshGap); return (await send(sid, 'Mesh.Get', {})) === true; };

    const openTopic = (topic: number, sid: string) => {
      const open = answersOf(sid);
      if (open.length) { open[0]!.openTopic(topic); mu.panels.open(ID, undefined, { sid }); return; }
      mu.panels.open(ID, undefined, { sid });
      queueMicrotask(() => answersOf(sid)[0]?.openTopic(topic));
    };

    const mount = (hostEl: HTMLElement, pc: PanelMountCtx): Dispose => {
      const root = h('section', { class: 'mu-mesh', 'aria-label': COPY.title, 'data-focus-region': ID, tabindex: '-1', 'data-testid': 'mesh' });
      hostEl.append(root);
      const sid = pc.sid;
      let tab: 'feed' | 'boards' = 'feed';
      const views: MeshView[] = [];
      /** Reply drafts by topic, kept across redraws and views. */
      const drafts = new Map<number, { text: string; ref: string; error: string; sending: boolean }>();
      const draftOf = (t: number) => drafts.get(t) ?? drafts.set(t, { text: '', ref: '', error: '', sending: false }).get(t)!;
      const feed = () => (sid ? feeds.get(sid) ?? null : null);
      /** No session, or its link is not up: the Disconnected screen, whatever feed is held. */
      const offline = () => !sid || !connected(sid);
      const top = () => views[views.length - 1];

      const push = (v: MeshView) => { views.push(v); if (views.length > 20) views.shift(); draw(true); };
      const back = () => { views.pop(); draw(true); };
      const list = (board: string, page = 1) => { if (sid) void send(sid, 'Mesh.List', { board, page }); };
      const read = (topic: number, page = 0) => { if (sid) void send(sid, 'Mesh.Read', page ? { topic, page } : { topic }); };
      const openBoard = (b: { key: string; title: string }) => { push({ kind: 'board', board: b.key, title: b.title, page: 1, data: null }); list(b.key); };
      const openT = (topic: number, title = '') => {
        const v = top();
        if (v?.kind === 'topic' && v.topic === topic) { read(topic); return; }
        push({ kind: 'topic', topic, title, page: 0, data: null }); read(topic);
      };
      const compose = (mode: 'post' | 'edit', o: { board?: string; topic?: number; row?: number; title?: string; body?: string } = {}) => {
        const f = feed();
        push({ kind: 'compose', mode, board: o.board || (f?.boards[0]?.key ?? ''), topic: o.topic ?? 0, row: o.row ?? 0, title: o.title ?? '', body: o.body ?? '', was: o.body ?? '', ref: '', sending: false, error: '' });
      };

      const answer: PanelAnswer = {
        board: (p) => {
          const v = [...views].reverse().find((x): x is Extract<MeshView, { kind: 'board' }> => x.kind === 'board' && x.board === p.board);
          if (!v) return;
          v.data = p; v.page = p.page; v.title = p.title || v.title;
          if (top() === v) draw();
        },
        topic: (t) => {
          const v = [...views].reverse().find((x): x is Extract<MeshView, { kind: 'topic' }> => x.kind === 'topic' && x.topic === t.topic);
          if (!v) return;
          v.data = t; v.page = t.page; v.title = t.title || v.title;
          if (top() === v) draw();
        },
        result: (r) => {
          // A write this panel sent: the compose view or a reply draft with that ref.
          const v = views.find((x): x is Extract<MeshView, { kind: 'compose' }> => x.kind === 'compose' && !!x.ref && x.ref === r.ref);
          if (v) {
            v.sending = false;
            if (!r.ok) { v.error = r.text; if (top() === v) draw(); return true; }
            views.splice(views.indexOf(v), 1);
            mu.ui.toast(COPY.title, r.text, { kind: COPY.resultKind });
            const t = top();
            if (v.mode === 'edit' && t?.kind === 'topic') read(t.topic, t.page);
            else if (v.mode === 'post' && r.status === 'posted' && r.topic) { push({ kind: 'topic', topic: r.topic, title: v.title, page: 0, data: null }); read(r.topic); return true; }
            else if (t?.kind === 'board') list(t.board, t.page);
            draw(true);
            return true;
          }
          for (const [topic, d] of drafts) {
            if (!d.ref || d.ref !== r.ref) continue;
            d.sending = false; d.ref = '';
            if (!r.ok) { d.error = r.text; draw(); return true; }
            d.text = ''; d.error = '';
            mu.ui.toast(COPY.title, r.text, { kind: COPY.resultKind });
            const t = top();
            if (t?.kind === 'topic' && t.topic === topic) read(topic);
            draw();
            return true;
          }
          if (r.action === 'delete' && r.ok) {
            const t = top();
            if (t?.kind === 'topic' && t.topic === r.topic) { if (r.gone) back(); else read(t.topic, t.page); }
          }
          return false;
        },
        feed: () => {
          // A live update: refresh an open topic or board the feed shows something newer for.
          const f = feed();
          const v = top();
          if (f && !f.error && v?.kind === 'topic' && v.data && !v.data.error && v.data.page === v.data.pages) {
            const shown = Math.max(0, ...v.data.posts.map((p) => p.row));
            const newest = Math.max(0, ...f.posts.filter((p) => p.topic === v.topic).map((p) => p.row));
            const edited = f.posts.some((p) => p.topic === v.topic && v.data!.posts.some((q) => q.row === p.row && (q.text !== p.text && !p.clipped || q.deleted !== p.deleted)));
            if (newest > shown || edited || v.data.live !== f.live) read(v.topic, v.page);
          } else if (f && !f.error && v?.kind === 'board' && v.data && !v.data.error) {
            const b = f.boards.find((x) => x.key === v.board);
            const last = Math.max(0, ...v.data.topics.map((t) => t.last));
            if ((b && b.last > last) || v.data.live !== f.live || (b && b.topics !== v.data.total)) list(v.board, v.page);
          }
          draw();
        },
        state: () => draw(),
        openTopic: (topic) => { views.length = 0; openT(topic); },
      };

      // ─── drawing ───
      const statusLine = (f: MeshFeed | null) => {
        const refresh = h('button', { class: `${css.cmd} refresh`, type: 'button', 'data-testid': 'mesh-refresh', title: COPY.refresh, onclick: () => { if (sid) void refreshNow(sid); } }, COPY.refresh);
        if (offline()) return h('div', { class: 'stat', 'data-testid': 'mesh-stat' }, h('span', { class: 'lamp' }), h('span', { class: 'lbl' }, COPY.disconnected));
        if (!f || f.error) return h('div', { class: 'stat', 'data-testid': 'mesh-stat' }, h('span', { class: 'lamp' }), h('span', { class: 'lbl' }, f ? COPY.noSignal : COPY.awaiting), refresh);
        if (f.live) return h('div', { class: 'stat live', 'data-testid': 'mesh-stat' }, h('span', { class: 'lamp' }), h('span', { class: 'lbl' }, COPY.live), f.handle ? h('span', { class: 'who' }, COPY.as(f.handle)) : null, refresh);
        return h('div', { class: 'stat off', 'data-testid': 'mesh-stat' }, h('span', { class: 'lamp' }), h('span', { class: 'lbl' }, COPY.noCarrier), f.cached_when ? h('span', { class: 'who', 'data-testid': 'mesh-cached' }, COPY.lastSync(f.cached_when)) : null, refresh);
      };
      const head = (label: string, n?: number) => h('div', { class: css.secHead, role: 'heading', 'aria-level': '3' }, n === undefined ? label : `${label} (${n})`, h('span', { class: css.secClose, 'aria-hidden': 'true' }));
      const empty = (text: string, testid = 'mesh-empty') => h('p', { class: `${css.empty} awaiting`, 'data-testid': testid }, text);
      const reason = (why: string, label: string = COPY.noSignal, testid = 'mesh-reason') => h('div', { class: 'reason', 'data-testid': testid, role: 'status' }, h('span', { class: 'lbl' }, label), h('span', { class: 'why' }, why));
      /** The screen for a panel with no session or a link that is down. */
      const disconnectedScreen = () => [statusLine(null), h('div', { class: 'scroll' }, reason(sid ? COPY.disconnectedWhy : COPY.noSessionWhy, COPY.disconnected, 'mesh-disconnected'))];
      const plate = (text: string, mod: string, testid = 'mesh-tag') => h('span', { class: `${css.plate} ${mod} tag`, 'data-testid': testid }, text);
      const tagsOf = (p: { new: boolean; mine: boolean; yours?: boolean }) => [
        p.new ? plate(COPY.tagNew, css.hot) : null,
        p.mine ? plate(COPY.tagMine, css.dim) : null,
        p.yours && p.new ? plate(COPY.tagToYou, css.ok) : null,
      ];
      const sep = (bits: (string | HTMLElement | null)[]) => bits.filter(Boolean) as (string | HTMLElement)[];

      const postRow = (p: MeshPost) => h('button', { class: `row${p.new ? ' unread' : ''}`, type: 'button', 'data-testid': 'mesh-post', 'data-topic': String(p.topic), 'data-row': String(p.row), title: COPY.open, onclick: () => openT(p.topic, p.title) },
        h('div', { class: 'l1' }, h('span', { class: 'bd' }, p.board_title), h('span', { class: 't' }, p.title), ...tagsOf(p)),
        h('div', { class: 'l2' }, ...sep([h('span', { class: 'h' }, p.handle), p.when, p.starter ? null : COPY.postNo(p.row), p.edited ? COPY.tagEdited : null])),
        p.deleted ? h('div', { class: 'l3 gone' }, COPY.tagDeleted) : h('div', { class: 'l3' }, p.clipped ? `${p.text}…` : p.text));

      const outboxRows = (f: MeshFeed, live: boolean) => {
        const open = f.outbox.filter((e) => e.status !== 'delivered');
        if (!open.length) return [];
        const statusMod = (s: string) => (s === 'held' ? css.hot : s === 'bounced' ? 'alert' : css.dim);
        return [head(COPY.outbox, open.length), ...open.map((e) => h('div', { class: 'ob', 'data-testid': 'mesh-outbox', 'data-id': String(e.id), 'data-status': e.status },
          h('div', { class: 'l1' }, h('span', { class: 'bd' }, e.board_title), h('span', { class: 't' }, e.kind === 'start' ? e.title : COPY.composeReply(e.title)), plate(COPY.status[e.status] ?? e.status, statusMod(e.status), 'mesh-outbox-status')),
          h('div', { class: 'l2' }, ...sep([e.when, e.status === 'sent' && e.arrives_when ? COPY.arrives(e.arrives_when) : null, e.status === 'held' && !live ? COPY.heldNote : null])),
          h('div', { class: 'l3' }, e.text),
          e.status === 'bounced' && e.note ? h('div', { class: 'bn' }, e.note) : null,
          e.status === 'held' ? h('div', { class: 'acts' }, h('button', { class: `${css.cmd} danger`, type: 'button', 'data-testid': 'mesh-drop', onclick: () => void dropEntry(e) }, COPY.drop)) : null))];
      };

      const dropEntry = async (e: MeshOutboxEntry) => {
        if (!sid) return;
        if (await mu.ui.confirm({ title: COPY.dropTitle, body: e.text, confirm: COPY.dropConfirm, danger: true })) void send(sid, 'Mesh.Drop', { id: e.id, ref: nextRef() });
      };
      const takeDown = async (topic: number, p: MeshPost) => {
        if (!sid) return;
        if (await mu.ui.confirm({ title: COPY.takeDownTitle(p.row), body: COPY.takeDownBody, confirm: COPY.takeDownConfirm, danger: true })) void send(sid, 'Mesh.Delete', { topic, row: p.row, ref: nextRef() });
      };

      const renderHome = (f: MeshFeed | null): HTMLElement[] => {
        if (!f) return [statusLine(f), h('div', { class: 'scroll' }, empty(COPY.awaiting))];
        if (f.error) return [statusLine(f), h('div', { class: 'scroll' }, reason(f.error))];
        const tabBtn = (t: 'feed' | 'boards', label: string) => h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(tab === t), 'data-testid': `mesh-tab-${t}`, onclick: () => { tab = t; draw(true); } }, label);
        const bar = h('div', { class: 'bar', role: 'tablist' }, tabBtn('feed', COPY.feed), tabBtn('boards', COPY.boards), h('span', { class: 'grow' }),
          f.boards.length ? h('button', { class: `${css.cmd} primary`, type: 'button', 'data-testid': 'mesh-new-topic', onclick: () => compose('post') }, COPY.newTopic) : null);
        const body: HTMLElement[] = [];
        if (tab === 'boards') {
          body.push(head(COPY.boards, f.boards.length));
          for (const b of f.boards) {
            body.push(h('button', { class: 'row', type: 'button', 'data-testid': 'mesh-board', 'data-board': b.key, onclick: () => openBoard(b) },
              h('div', { class: 'l1' }, h('span', { class: 't' }, b.title)),
              h('div', { class: 'l2' }, ...sep([COPY.topics(b.topics), b.last_when ? COPY.lastActive(b.last_when) : null])),
              b.description ? h('div', { class: 'l3' }, b.description) : null));
          }
        } else {
          body.push(...outboxRows(f, f.live));
          body.push(head(COPY.latest, f.posts.length));
          if (!f.posts.length) body.push(empty(COPY.noPosts));
          for (const p of f.posts) body.push(postRow(p));
          if (f.unread > 0) body.push(h('div', { class: 'acts' }, h('span', { class: 'grow' }), h('button', { class: css.cmd, type: 'button', 'data-testid': 'mesh-mark-read', onclick: () => { if (sid) void send(sid, 'Mesh.Seen', { all: true }); } }, COPY.markRead)));
        }
        return [statusLine(f), bar, h('div', { class: 'scroll' }, ...body)];
      };

      const viewBar = (title: string, extra: HTMLElement | null = null) => h('div', { class: 'bar' },
        h('button', { class: css.cmd, type: 'button', 'data-testid': 'mesh-back', onclick: back }, COPY.back),
        h('span', { class: 'vtitle', 'data-testid': 'mesh-view-title' }, title), extra);
      const pager = (page: number, pages: number, go: (p: number) => void) => (pages > 1 ? h('div', { class: 'pager', 'data-testid': 'mesh-pager' },
        h('button', { class: css.cmd, type: 'button', disabled: page <= 1 ? true : undefined, 'data-testid': 'mesh-prev', onclick: () => go(page - 1) }, COPY.prev),
        h('span', { class: 'grow' }, COPY.page(page, pages)),
        h('button', { class: css.cmd, type: 'button', disabled: page >= pages ? true : undefined, 'data-testid': 'mesh-next', onclick: () => go(page + 1) }, COPY.next)) : null);

      const renderBoard = (f: MeshFeed | null, v: Extract<MeshView, { kind: 'board' }>): HTMLElement[] => {
        const canPost = !!f && !f.error;
        const bar = viewBar(v.title, canPost ? h('button', { class: `${css.cmd} primary`, type: 'button', 'data-testid': 'mesh-new-topic', onclick: () => compose('post', { board: v.board }) }, COPY.newTopic) : null);
        const d = v.data;
        if (!d) return [statusLine(f), bar, h('div', { class: 'scroll' }, empty(COPY.loading))];
        if (d.error) return [statusLine(f), bar, h('div', { class: 'scroll' }, reason(d.error))];
        const body: HTMLElement[] = [];
        if (d.description) body.push(h('p', { class: 'note' }, d.description));
        body.push(head(v.title, d.total));
        if (!d.topics.length) body.push(empty(COPY.noTopics));
        for (const t of d.topics) {
          body.push(h('button', { class: `row${t.new ? ' unread' : ''}`, type: 'button', 'data-testid': 'mesh-topic-row', 'data-topic': String(t.topic), onclick: () => openT(t.topic, t.title) },
            h('div', { class: 'l1' }, h('span', { class: 't' }, t.title), ...tagsOf(t)),
            h('div', { class: 'l2' }, ...sep([h('span', { class: 'h' }, t.handle), t.when, COPY.replies(t.replies), t.replies ? COPY.lastActive(t.last_when) : null]))));
        }
        const pg = pager(d.page, d.pages, (p) => { v.page = p; v.data = null; draw(true); list(v.board, p); });
        if (pg) body.push(pg);
        return [statusLine(f), bar, h('div', { class: 'scroll' }, ...body)];
      };

      const renderTopic = (f: MeshFeed | null, v: Extract<MeshView, { kind: 'topic' }>): HTMLElement[] => {
        const d = v.data;
        const bar = viewBar(d && !d.error ? COPY.topicHead(d.board_title, v.topic) : v.title || COPY.topicHead(COPY.title, v.topic));
        if (!d) return [statusLine(f), bar, h('div', { class: 'scroll' }, empty(COPY.loading))];
        if (d.error) return [statusLine(f), bar, h('div', { class: 'scroll' }, reason(d.error))];
        const live = d.live && !!f && !f.error && f.live;
        const body: HTMLElement[] = [h('div', { class: 'topic-head', 'data-testid': 'mesh-topic-title' }, d.title)];
        if ((d as MeshTopic & { first?: number }).first) body.push(h('p', { class: 'note' }, COPY.notSynced));
        const pg = pager(d.page, d.pages, (p) => { v.page = p; v.data = null; draw(true); read(v.topic, p); });
        if (pg) body.push(pg);
        for (const p of d.posts) {
          body.push(h('div', { class: `post${p.new ? ' unread' : ''}`, 'data-testid': 'mesh-topic-post', 'data-row': String(p.row) },
            h('div', { class: 'ph' }, h('span', { class: 'n' }, COPY.postNo(p.row)), h('span', { class: 'h' }, p.handle), h('span', {}, p.when), p.edited ? h('span', {}, COPY.tagEdited) : null, ...tagsOf({ ...p, yours: false })),
            p.deleted ? h('div', { class: 'tx gone' }, COPY.tagDeleted) : h('div', { class: 'tx' }, p.text),
            p.mine && !p.deleted && live ? h('div', { class: 'pa' },
              h('button', { class: css.cmd, type: 'button', 'data-testid': 'mesh-edit', onclick: () => compose('edit', { topic: v.topic, row: p.row, title: d.title, body: p.text }) }, COPY.edit),
              h('button', { class: `${css.cmd} danger`, type: 'button', 'data-testid': 'mesh-take-down', onclick: () => void takeDown(v.topic, p) }, COPY.takeDown)) : null));
        }
        if (d.page === d.pages) {
          for (const p of d.pending) {
            body.push(h('div', { class: 'post pending', 'data-testid': 'mesh-pending', 'data-status': p.status },
              h('div', { class: 'ph' }, h('span', { class: 'h' }, p.handle), h('span', {}, p.when), plate(COPY.status[p.status] ?? p.status, p.status === 'held' ? css.hot : css.dim, 'mesh-pending-status')),
              h('div', { class: 'tx' }, p.text)));
          }
        }
        if (pg && d.posts.length > 4) body.push(pager(d.page, d.pages, (p) => { v.page = p; v.data = null; draw(true); read(v.topic, p); })!);
        if (f && !f.error) body.push(replyBox(v.topic, f.live));
        return [statusLine(f), bar, h('div', { class: 'scroll' }, ...body)];
      };

      const lenLine = (n: number) => h('span', { class: `len${n > BODY_MAX ? ' over' : ''}`, 'data-testid': 'mesh-len' }, COPY.len(n, BODY_MAX));
      const keys = (ta: HTMLTextAreaElement, go: () => void, esc: () => void) => ta.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') { ev.preventDefault(); esc(); }
        else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); go(); }
      });

      const replyBox = (topic: number, live: boolean) => {
        const d = draftOf(topic);
        const ta = h('textarea', { class: css.field, name: 'reply', rows: '3', placeholder: COPY.replyPlaceholder, 'aria-label': COPY.reply, 'data-testid': 'mesh-reply-text', disabled: d.sending ? true : undefined }) as HTMLTextAreaElement;
        ta.value = d.text;
        const len = lenLine(lengthOf(d.text));
        ta.addEventListener('input', () => { d.text = ta.value; const n = lengthOf(ta.value); len.textContent = COPY.len(n, BODY_MAX); len.classList.toggle('over', n > BODY_MAX); });
        const go = () => sendReply(topic);
        keys(ta, go, () => ta.blur());
        return h('div', { class: 'ed reply', 'data-testid': 'mesh-reply' },
          ta,
          d.error ? h('div', { class: 'err', 'data-testid': 'mesh-reply-error', role: 'alert' }, d.error) : null,
          live ? null : h('div', { class: 'hint' }, COPY.offNetNote),
          h('div', { class: 'ln' }, len, h('button', { class: `${css.cmd} primary`, type: 'button', 'data-testid': 'mesh-reply-send', disabled: d.sending ? true : undefined, onclick: go }, d.sending ? COPY.sending : live ? COPY.reply : COPY.sendHeld)));
      };
      const sendReply = (topic: number) => {
        const d = draftOf(topic);
        if (!sid || d.sending) return;
        const body = d.text.trim();
        if (!body) { d.error = COPY.needBody; draw(); return; }
        if (lengthOf(body) > BODY_MAX) { d.error = COPY.tooLong(BODY_MAX); draw(); return; }
        d.ref = nextRef(); d.sending = true; d.error = '';
        void send(sid, 'Mesh.Reply', { topic, body, ref: d.ref });
        draw();
      };

      const renderCompose = (f: MeshFeed | null, v: Extract<MeshView, { kind: 'compose' }>): HTMLElement[] => {
        const bar = viewBar(v.mode === 'edit' ? COPY.composeEdit(v.row, v.title) : COPY.composeTopic);
        if (!f || f.error) return [statusLine(f), bar, h('div', { class: 'scroll' }, reason(f?.error ?? COPY.awaiting))];
        const fields: HTMLElement[] = [];
        if (v.mode === 'post') {
          const sel = h('select', { class: css.field, name: 'board', 'aria-label': COPY.board, 'data-testid': 'mesh-compose-board' },
            ...f.boards.map((b) => h('option', { value: b.key, selected: b.key === v.board ? true : undefined }, b.title))) as HTMLSelectElement;
          sel.value = v.board;
          sel.addEventListener('change', () => { v.board = sel.value; });
          const ti = h('input', { class: css.field, name: 'title', type: 'text', maxlength: String(TITLE_MAX), placeholder: COPY.titlePlaceholder, 'aria-label': COPY.topicTitle, 'data-testid': 'mesh-compose-title', autocomplete: 'off' }) as HTMLInputElement;
          ti.value = v.title;
          ti.addEventListener('input', () => { v.title = ti.value; });
          fields.push(h('label', {}, COPY.board), sel, h('label', {}, COPY.topicTitle), ti);
        }
        const ta = h('textarea', { class: css.field, name: 'body', rows: '8', placeholder: COPY.bodyPlaceholder, 'aria-label': COPY.bodyLabel, 'data-testid': 'mesh-compose-body', disabled: v.sending ? true : undefined }) as HTMLTextAreaElement;
        ta.value = v.body;
        const len = lenLine(lengthOf(v.body));
        ta.addEventListener('input', () => { v.body = ta.value; const n = lengthOf(ta.value); len.textContent = COPY.len(n, BODY_MAX); len.classList.toggle('over', n > BODY_MAX); });
        const go = () => submit(v);
        keys(ta, go, back);
        const label = v.sending ? COPY.sending : v.mode === 'edit' ? COPY.save : f.live ? COPY.send : COPY.sendHeld;
        return [statusLine(f), bar, h('div', { class: 'scroll' }, h('div', { class: 'ed', 'data-testid': 'mesh-compose' },
          ...fields, h('label', {}, COPY.bodyLabel), ta,
          v.error ? h('div', { class: 'err', 'data-testid': 'mesh-compose-error', role: 'alert' }, v.error) : null,
          !f.live && v.mode === 'post' ? h('div', { class: 'hint' }, COPY.offNetNote) : null,
          h('div', { class: 'ln' }, len,
            h('button', { class: `${css.cmd} primary`, type: 'button', 'data-testid': 'mesh-compose-send', disabled: v.sending ? true : undefined, onclick: go }, label),
            h('button', { class: css.cmd, type: 'button', 'data-testid': 'mesh-compose-cancel', onclick: back }, COPY.cancel))))];
      };
      const submit = (v: Extract<MeshView, { kind: 'compose' }>) => {
        if (!sid || v.sending) return;
        const body = v.body.trim();
        v.error = '';
        if (v.mode === 'post' && !v.title.trim()) v.error = COPY.needTitle;
        else if (!body) v.error = COPY.needBody;
        else if (lengthOf(body) > BODY_MAX) v.error = COPY.tooLong(BODY_MAX);
        else if (v.mode === 'edit' && body === v.was.trim()) { back(); return; }
        if (v.error) { draw(); return; }
        v.ref = nextRef(); v.sending = true;
        if (v.mode === 'post') void send(sid, 'Mesh.Post', { board: v.board, title: v.title.trim(), body, ref: v.ref });
        else void send(sid, 'Mesh.Edit', { topic: v.topic, row: v.row, body, ref: v.ref });
        draw();
      };

      /** Redraw. A live update keeps the scroll, the focused field and its caret; `fresh` (a new view) scrolls to the top. */
      const draw = (fresh = false) => {
        const f = feed();
        const v = top();
        const scrollTop = fresh ? 0 : root.querySelector('.scroll')?.scrollTop ?? 0;
        const act = root.ownerDocument.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
        const name = act && root.contains(act) ? act.getAttribute('name') : null;
        const caret = name ? act!.selectionStart ?? null : null;
        const out = offline() ? disconnectedScreen() : !v ? renderHome(f) : v.kind === 'board' ? renderBoard(f, v) : v.kind === 'topic' ? renderTopic(f, v) : renderCompose(f, v);
        root.replaceChildren(...out);
        const sc = root.querySelector('.scroll');
        if (sc) sc.scrollTop = scrollTop;
        if (name && !fresh) {
          const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`);
          if (el) { el.focus(); if (caret !== null && 'setSelectionRange' in el) try { el.setSelectionRange(caret, caret); } catch { /* select */ } }
        } else if (fresh && v?.kind === 'compose') root.querySelector<HTMLElement>(v.mode === 'post' ? '[name=title]' : '[name=body]')?.focus();
      };
      draw();
      const set = sid ? (panelAnswers.get(sid) ?? panelAnswers.set(sid, new Set()).get(sid)!) : null;
      set?.add(answer);
      return () => { set?.delete(answer); root.remove(); };
    };

    mu.panels.register({ id: ID, title: COPY.title, singleton: true, defaultPosition: 'right-bottom', order: 42, mount });

    ctx.subscriptions.push(mu.sessions.each((s) => {
      let touched = false;
      waits.set(s.id, { timer: null, step: 0, redeclared: 0 });
      const off = mu.gmcp.watch(PKG, (data, m) => {
        const f = feedOf(data);
        if (!f) { if (data === undefined) { feeds.delete(s.id); for (const a of answersOf(s.id)) a.feed(); askFresh(s.id); } return; }
        feeds.set(s.id, f);
        stopAsking(s.id);
        // Listed in Views always; added on its own only once a pad with the app sends a feed.
        if (!touched && f.available) { touched = true; mu.panels.touch(ID, s.id); }
        announce(s.id, f, !!m.replay);
        for (const a of answersOf(s.id)) a.feed();
      }, { sid: s.id });
      const offS = mu.sessions.on('state', (ref) => { if (ref.state === 'connected') askFresh(s.id); else stopAsking(s.id); for (const a of answersOf(s.id)) a.state(); }, { sid: s.id });
      askLater(s.id);
      const offB = mu.gmcp.on('Mesh.Board', (data, m) => { const p = boardPageOf(data); if (p && !m.replay) for (const a of answersOf(s.id)) a.board(p); }, { sid: s.id });
      const offT = mu.gmcp.on('Mesh.Topic', (data, m) => { const t = topicOf(data); if (t && !m.replay) for (const a of answersOf(s.id)) a.topic(t); }, { sid: s.id });
      const offR = mu.gmcp.on('Mesh.Result', (data, m) => {
        const r = resultOf(data);
        if (!r || m.replay) return;
        let mine = false;
        for (const a of answersOf(s.id)) mine = a.result(r) || mine;
        // A result no open form was waiting for (drop, delete, flush of held posts): say it once.
        if (!mine && mu.effects.owner(s.id)) mu.ui.toast(COPY.title, r.text, { kind: COPY.resultKind });
      }, { sid: s.id });
      return () => { stopAsking(s.id); waits.delete(s.id); off(); offS(); offB(); offT(); offR(); feeds.delete(s.id); panelAnswers.delete(s.id); };
    }));
    ctx.subscriptions.push(() => { for (const sid of [...waits.keys()]) stopAsking(sid); waits.clear(); });

    const api: MeshApi = {
      feed: (sid) => { const s = sid ?? mu.sessions.active()?.id; const f = s ? feeds.get(s) : undefined; return f ? structuredClone(f) : null; },
      refresh: async (sid) => { const s = sid ?? mu.sessions.active()?.id; return s ? refreshNow(s) : false; },
      openTopic: (topic, sid) => { const s = sid ?? mu.sessions.active()?.id; if (s && topic > 0) openTopic(topic, s); },
    };
    return api;
  },
});
