/**
 * `npm test`: the extension in the headless μClient host (@runmu.sh/dev/test) with a happy-dom document for the
 * panel. `panels.touch/badge`, `notify.mention`, `effects.owner` and `ui.confirm` are replaced by recording fakes.
 * Payload shapes are those Torchship's $gmcp sends (captured 2026-12-17); the posts here are made up.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
function find() {
  if (process.env.MUCLIENT_DEV_TEST) return process.env.MUCLIENT_DEV_TEST;
  try { return createRequire(join(ROOT, 'package.json')).resolve('@runmu.sh/dev/test'); } catch { /* next */ }
  throw new Error('@runmu.sh/dev/test was not found. Run npm install (it is in the @runmu.sh/dev devDependency).');
}
const { createHost } = await import(pathToFileURL(find()).href);
const { validate } = await import('./schema.mjs');

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.MouseEvent = win.MouseEvent;
globalThis.KeyboardEvent = win.KeyboardEvent;
globalThis.Event = win.Event;

const tick = () => new Promise((r) => setTimeout(r, 0));
const BOARDS = [
  { key: 'general', title: 'General', description: 'Talk, rumors and complaints from across the Mesh.', topics: 2, last: 1797524193, last_when: 'May 08 13:49' },
  { key: 'trade', title: 'Buy / Sell', description: 'Goods wanted and goods going.', topics: 1, last: 1797367642, last_when: 'May 04 22:51' },
  { key: 'ads', title: 'Advertisements', description: 'Services, shops and crews.', topics: 0, last: 0, last_when: '' },
];
const post = (topic, row, o = {}) => ({ topic, row, board: 'general', board_title: 'General', title: `Topic ${topic}`, handle: 'k3stral', text: `Post ${row} of ${topic}`, clipped: false, at: 1797500000 + topic * 100 + row, when: 'May 08 13:49', edited: false, starter: row === 1, deleted: false, mine: false, yours: false, new: false, ...o });
const FEED = {
  available: true, live: true, handle: '509D8w79', unread: 2,
  boards: BOARDS,
  posts: [post(7, 3, { new: true, yours: true, handle: 'Duster', text: 'Count me in.' }), post(5, 1, { new: true, board: 'trade', board_title: 'Buy / Sell', title: 'Selling a rebreather', text: 'Barely used.', clipped: true }), post(7, 2, { mine: true, text: 'I am starting a crew.' }), post(7, 1, { deleted: true, text: '' })],
  outbox: [
    { id: 1, kind: 'reply', board: 'general', board_title: 'General', topic: 7, title: 'Topic 7', text: 'held one', status: 'held', when: 'May 08 21:05', arrives_when: '', note: '' },
    { id: 2, kind: 'start', board: 'trade', board_title: 'Buy / Sell', topic: 0, title: 'Wanted: filters', text: 'on its way', status: 'sent', when: 'May 08 21:05', arrives_when: 'May 08 21:06', note: '' },
    { id: 3, kind: 'reply', board: 'general', board_title: 'General', topic: 7, title: 'Topic 7', text: 'landed', status: 'delivered', when: 'May 08 21:04', arrives_when: '', note: '' },
  ],
};
const CACHED = { ...FEED, live: false, cached: 1797537182, cached_when: 'May 08 21:02', outbox: [FEED.outbox[0]] };
const NOAPP = { available: false, boards: [], error: 'Your wristpad has no Mesh Board app installed.', handle: '', live: false, outbox: [], posts: [], unread: 0 };
const STOPPED = { ...NOAPP, available: true, error: 'The Mesh Board program is stopped. (=run board)' };
const BOARD = { board: 'general', title: 'General', description: 'Talk.', page: 1, pages: 2, total: 9, live: true, topics: [
  { topic: 7, title: 'Topic 7', handle: 'k3stral', at: 1797500700, when: 'May 08 07:14', last: 1797524193, last_when: 'May 08 13:49', replies: 2, rows: 3, new: true, mine: false },
  { topic: 4, title: 'Mine', handle: '509D8w79', at: 1797400000, when: 'May 05 12:47', last: 1797400000, last_when: 'May 05 12:47', replies: 0, rows: 1, new: false, mine: true },
] };
const TOPIC = { topic: 7, board: 'general', board_title: 'General', title: 'Topic 7', page: 1, pages: 1, total: 3, first: 1, live: true,
  posts: [post(7, 1, { deleted: true, text: '' }), post(7, 2, { mine: true, text: 'I am starting a crew.', edited: true }), post(7, 3, { new: true, handle: 'Duster', text: 'Count me in.' })],
  pending: [{ id: 1, status: 'held', handle: '509D8w79', text: 'held one', when: 'May 08 21:05' }] };

function fake(host, { owner = true } = {}) {
  const touches = [], badges = [], mentions = [], prompts = [];
  host.mu.panels.touch = (id, sid) => touches.push([id, sid]);
  host.mu.panels.badge = (id, b, sid) => { if (!host.panels.has(id)) throw new Error(`panel "${id}" is not registered by this extension`); badges.push([id, b, sid]); };
  host.mu.notify.mention = async (m) => { mentions.push(m); };
  host.mu.effects.owner = () => owner;
  host.mu.ui.css = { ...host.mu.ui.css, cmd: 'sh-cmd', toggle: 'sh-toggle', plate: 'sh-plate', count: 'sh-count', field: 'sh-field', label: 'sh-label', secHead: 'sec-head', secClose: 'sec-close', empty: 'empty', hot: 'hot', dim: 'dim', ok: 'ok' };
  host.mu.ui.confirm = async (spec) => { prompts.push(spec); return host.confirmAnswer ?? false; };
  return { touches, badges, mentions, prompts };
}

async function setup({ owner = true, ...hostOpts } = {}) {
  const host = createHost({ root: ROOT, sessions: [{ id: 's1', worldId: 'w1' }], ...hostOpts });
  const f = fake(host, { owner });
  const ext = await host.load('src/index.ts');
  const mount = (sid = 's1') => {
    const el = document.createElement('div');
    document.body.append(el);
    const off = host.panels.get('mesh').mount(el, { sid, worldId: 'w1', params: {} });
    const q = (s) => el.querySelector(s);
    const all = (s) => [...el.querySelectorAll(s)];
    return { el, off, q, all, click: (s) => q(s).dispatchEvent(new win.MouseEvent('click', { bubbles: true })) };
  };
  const gm = () => host.sends('gmcp').map((s) => [s.pkg, s.data]);
  return { host, ext, mount, gm, ...f };
}
/** The source module bundled against the SDK package, for the pure exports (as Spacebook's tests). `fresh` makes a new instance. */
let freshN = 0;
async function loadSource({ fresh = false } = {}) {
  const req = createRequire(join(ROOT, 'package.json'));
  const esbuild = await import(pathToFileURL(req.resolve('esbuild')).href);
  const r = await esbuild.build({
    entryPoints: [join(ROOT, 'src/index.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent',
    plugins: [{ name: 'sdk', setup(b) { b.onResolve({ filter: /^@muclient\/sdk$/ }, () => ({ path: req.resolve('@muclient/sdk') })); } }],
    mainFields: ['module', 'main'], conditions: ['import', 'default'],
  });
  const text = fresh ? `${r.outputFiles[0].text}\n// fresh ${++freshN}\n` : r.outputFiles[0].text;
  return import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'));
}
const type = (el, text) => { el.value = text; el.dispatchEvent(new win.Event('input', { bubbles: true })); };

test('registration: panel right-bottom, order 42, singleton, always listed (no show mode); the manifest declares Mesh 1 with schemas, onGmcp:Mesh, send-commands; settings; all disposed', async () => {
  const { host } = await setup();
  const { id, title, defaultPosition, order, singleton, show } = host.panels.get('mesh');
  assert.deepEqual({ id, title, defaultPosition, order, singleton, show }, { id: 'mesh', title: 'Mesh', defaultPosition: 'right-bottom', order: 42, singleton: true, show: undefined });
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.muclient.contributes.panels, [{ id: 'mesh', title: 'Mesh', order: 42, defaultPosition: 'right-bottom', singleton: true }]);
  assert.equal(pkg.muclient.contributes.gmcp[0].package, 'Mesh 1');
  assert.deepEqual(Object.keys(pkg.muclient.contributes.gmcp[0].messages), ['Mesh.Feed', 'Mesh.Board', 'Mesh.Topic', 'Mesh.Result', 'Mesh.Get', 'Mesh.List', 'Mesh.Read', 'Mesh.Seen', 'Mesh.Post', 'Mesh.Reply', 'Mesh.Edit', 'Mesh.Delete', 'Mesh.Drop']);
  for (const [name, d] of Object.entries(pkg.muclient.contributes.gmcp[0].messages)) assert.ok(existsSync(join(ROOT, d.schema)), `${name}: ${d.schema}`);
  assert.deepEqual(pkg.muclient.activation, ['onGmcp:Mesh']);
  assert.deepEqual(pkg.muclient.capabilities, ['send-commands']);
  assert.deepEqual(host.settingsSchema.items.map((i) => [i.key, i.default, i.scope]), [['alerts', true, 'world'], ['alerts.mine', false, 'world']]);
  assert.deepEqual(host.calls.filter((c) => c.path === 'gmcp.supports').map((c) => c.args[0]), [['Mesh 1']]);
  assert.equal(host.errors.length, 0);
  await host.unload();
  assert.deepEqual(host.live(), [], 'everything registered through mu is disposed');
});

test('schemas accept what the server sends and what the panel sends', () => {
  const schema = (f) => JSON.parse(readFileSync(join(ROOT, 'schema', f), 'utf8'));
  for (const f of [FEED, CACHED, NOAPP, STOPPED]) assert.equal(validate(schema('feed.json'), f), null);
  assert.match(validate(schema('feed.json'), { boards: [] }), /available/);
  assert.match(validate(schema('feed.json'), { ...FEED, posts: [{ topic: 1 }] }), /required/);
  assert.equal(validate(schema('board.json'), BOARD), null);
  assert.equal(validate(schema('board.json'), { board: 'x', error: 'There is no such board on the Mesh.' }), null);
  assert.equal(validate(schema('topic.json'), TOPIC), null);
  assert.equal(validate(schema('topic.json'), { topic: 99, error: 'There is no topic 99 on the Mesh.' }), null);
  assert.equal(validate(schema('result.json'), { action: 'post', ok: true, status: 'posted', topic: 13, row: 1, text: 'Your topic "x" is up on General as 509D8w79, topic 13.', ref: 'p1' }), null);
  assert.equal(validate(schema('empty.json'), {}), null);
  assert.equal(validate(schema('list.json'), { board: 'general', page: 2 }), null);
  assert.equal(validate(schema('read.json'), { topic: 7 }), null);
  assert.equal(validate(schema('seen.json'), { all: true }), null);
  assert.equal(validate(schema('post.json'), { board: 'general', title: 't', body: 'b', ref: 'r' }), null);
  assert.equal(validate(schema('reply.json'), { topic: 7, body: 'b', ref: 'r' }), null);
  assert.equal(validate(schema('edit.json'), { topic: 7, row: 2, body: 'b', ref: 'r' }), null);
  assert.equal(validate(schema('delete.json'), { topic: 7, row: 2, ref: 'r' }), null);
  assert.equal(validate(schema('drop.json'), { id: 1, ref: 'r' }), null);
  assert.match(validate(schema('reply.json'), { body: 'b' }), /topic/);
});

test('normalizing: feedOf, boardPageOf, topicOf, resultOf, freshPosts, agoOf, lengthOf', async () => {
  const { feedOf, topicOf, boardPageOf, resultOf, freshPosts, agoOf, lengthOf } = await loadSource();
  {
    assert.equal(agoOf(1000, 1000_000 + 5000), 'just now');
    assert.equal(agoOf(1000, 1000_000 + 600_000), '10 min ago');
    assert.equal(lengthOf('héllo 🙂'), 7);
    assert.equal(feedOf('x'), null);
    assert.equal(feedOf({}), null);
    const f = feedOf(CACHED);
    assert.equal(f.cached, 1797537182);
    assert.equal(f.cached_when, 'May 08 21:02');
    assert.equal(feedOf({ ...FEED, posts: [{ topic: 0, row: 1 }, ...FEED.posts] }).posts.length, 4, 'a post without a topic is dropped');
    assert.equal(feedOf({ ...FEED, outbox: [{ id: 9, status: 'weird' }] }).outbox.length, 0);
    assert.equal(feedOf(NOAPP).error, NOAPP.error);
    assert.equal(boardPageOf(BOARD).topics.length, 2);
    assert.equal(topicOf({ topic: 0 }), null);
    assert.equal(topicOf(TOPIC).pending[0].status, 'held');
    assert.equal(resultOf({ action: 'post', ok: true }), null, 'no text');
    assert.deepEqual(freshPosts(feedOf(FEED), new Set(), false).map((p) => `${p.topic}:${p.row}`), ['7:3', '5:1']);
    assert.deepEqual(freshPosts(feedOf(FEED), new Set(['7:3']), false).map((p) => `${p.topic}:${p.row}`), ['5:1']);
    assert.deepEqual(freshPosts(feedOf(FEED), new Set(), true).map((p) => `${p.topic}:${p.row}`), ['7:3']);
  }
});

test('before a feed: WAITING FOR THE MESH, no touch; a feed without the app reads NO SIGNAL with the reason and does not touch the panel', async () => {
  const { host, mount, touches, badges } = await setup();
  const p = mount();
  assert.equal(p.q('[data-testid=mesh-empty]').textContent, 'Waiting for the Mesh');
  host.gmcp('s1', 'Mesh.Feed', NOAPP);
  assert.deepEqual(touches, [], 'no app: the panel is not added');
  assert.equal(p.q('[data-testid=mesh-reason] .why').textContent, 'Your wristpad has no Mesh Board app installed.');
  assert.equal(p.q('[data-testid=mesh-new-topic]'), null);
  assert.deepEqual(badges.at(-1), ['mesh', null, 's1']);
  host.gmcp('s1', 'Mesh.Feed', STOPPED);
  assert.deepEqual(touches, [['mesh', 's1']], 'the app is installed (stopped): the panel comes up to say so');
  assert.equal(p.q('[data-testid=mesh-reason] .why').textContent, 'The Mesh Board program is stopped. (=run board)');
  assert.equal(host.errors.length, 0);
  p.off();
  await host.unload();
});

test('a live feed: status LIVE as <alias>, outbox (held with DROP, sending with when it lands, delivered hidden), latest posts with tags, badge = unread, touch once', async () => {
  const { host, mount, touches, badges } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  assert.deepEqual(touches, [['mesh', 's1']]);
  assert.deepEqual(badges.at(-1), ['mesh', { count: 2 }, 's1']);
  assert.equal(p.q('[data-testid=mesh-stat]').className, 'stat live');
  assert.equal(p.q('[data-testid=mesh-stat]').textContent.replace('Refresh', ''), 'Liveas 509D8w79');
  assert.deepEqual(p.all('.sec-head').map((x) => x.textContent), ['Outbox (2)', 'Latest (4)']);
  const ob = p.all('[data-testid=mesh-outbox]');
  assert.deepEqual(ob.map((x) => x.dataset.status), ['held', 'sent']);
  assert.deepEqual(ob.map((x) => x.querySelector('[data-testid=mesh-outbox-status]').textContent), ['Held', 'Sending']);
  assert.match(ob[1].textContent, /lands May 08 21:06/);
  assert.ok(ob[0].querySelector('[data-testid=mesh-drop]'));
  assert.equal(ob[1].querySelector('[data-testid=mesh-drop]'), null);
  const rows = p.all('[data-testid=mesh-post]');
  assert.deepEqual(rows.map((r) => `${r.dataset.topic}:${r.dataset.row}`), ['7:3', '5:1', '7:2', '7:1']);
  assert.deepEqual(rows.map((r) => [...r.querySelectorAll('[data-testid=mesh-tag]')].map((t) => t.textContent)), [['New', 'Reply to you'], ['New'], ['Yours'], []]);
  assert.deepEqual(rows.map((r) => r.className), ['row unread', 'row unread', 'row', 'row']);
  assert.equal(rows[1].querySelector('.l3').textContent, 'Barely used.…', 'clipped');
  assert.equal(rows[3].querySelector('.l3').textContent, 'Taken down');
  assert.ok(p.q('[data-testid=mesh-mark-read]'));
  host.gmcp('s1', 'Mesh.Feed', { ...FEED, unread: 0, posts: FEED.posts.map((x) => ({ ...x, new: false })) });
  assert.equal(touches.length, 1, 'touched once');
  assert.deepEqual(badges.at(-1), ['mesh', null, 's1']);
  assert.equal(p.q('[data-testid=mesh-mark-read]'), null);
  assert.equal(host.errors.length, 0);
  p.off();
  await host.unload();
});

test('off-net: NO CARRIER · last sync <when>, HOLD FOR SYNC on the compose button, the off-net note', async () => {
  const { host, mount } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', CACHED);
  assert.equal(p.q('[data-testid=mesh-stat]').className, 'stat off');
  assert.equal(p.q('[data-testid=mesh-cached]').textContent, 'last sync May 08 21:02');
  assert.match(p.q('[data-testid=mesh-outbox]').textContent, /Waits on your wristpad/);
  p.click('[data-testid=mesh-new-topic]');
  assert.equal(p.q('[data-testid=mesh-compose-send]').textContent, 'Hold for sync');
  assert.match(p.q('[data-testid=mesh-compose]').textContent, /No carrier: this waits on your wristpad/);
  p.off();
  await host.unload();
});

test('alerts: the first feed of a world only fills the seen set; then a toast for a new post (grouped, READ opens it), a mention for a reply to your topic; not on replay, not when not the effect owner, off by setting', async () => {
  const { host, mount, mentions, gm } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  assert.equal(host.toasts.length, 0, 'first feed: nothing announced');
  assert.equal(mentions.length, 0);
  const next = { ...FEED, posts: [post(7, 4, { new: true, yours: true, handle: 'Duster', text: 'Where do we meet?' }), post(9, 1, { new: true, handle: 'Vix', title: 'Lost cat', text: 'Gray, answers to Bolt.' }), post(9, 2, { new: true, mine: true }), ...FEED.posts] };
  host.gmcp('s1', 'Mesh.Feed', next);
  assert.deepEqual(mentions.map((m) => [m.title, m.body, m.key]), [['Duster replied to "Topic 7"', 'Where do we meet?', 'mesh:7:4']]);
  assert.deepEqual(host.toasts.map((t) => [t.title, t.body, t.kind]), [['Vix on General', 'Lost cat: Gray, answers to Bolt.', 'mesh']]);
  host.gmcp('s1', 'Mesh.Feed', next);
  assert.equal(host.toasts.length + mentions.length, 2, 'each post once');
  await host.unload();
  p.off();

  // READ on the toast opens the topic.
  const b = await setup();
  let toastAction = null;
  b.host.mu.ui.toast = (title, body, o) => { if (o?.action) toastAction = o.action; };
  b.mount();
  b.host.gmcp('s1', 'Mesh.Feed', FEED);
  b.host.gmcp('s1', 'Mesh.Feed', { ...FEED, posts: [post(9, 1, { new: true }), ...FEED.posts] });
  assert.equal(toastAction.label, 'Read');
  toastAction.run();
  await tick();
  assert.deepEqual(b.gm().at(-1), ['Mesh.Read', { topic: 9 }]);
  await b.host.unload();

  // Not the effect owner: the seen set fills, nothing plays.
  const c = await setup({ owner: false });
  c.host.gmcp('s1', 'Mesh.Feed', FEED);
  c.host.gmcp('s1', 'Mesh.Feed', { ...FEED, posts: [post(9, 1, { new: true }), ...FEED.posts] });
  assert.equal(c.host.toasts.length + c.mentions.length, 0);
  await c.host.unload();

  // Alerts off; and "only replies to my topics".
  const d = await setup({ settings: { 'alerts.mine': true } });
  d.host.gmcp('s1', 'Mesh.Feed', FEED);
  d.host.gmcp('s1', 'Mesh.Feed', { ...FEED, posts: [post(9, 1, { new: true }), post(7, 5, { new: true, yours: true }), ...FEED.posts] });
  assert.equal(d.host.toasts.length, 0);
  assert.deepEqual(d.mentions.map((m) => m.key), ['mesh:7:5']);
  await d.host.unload();
  const e = await setup({ settings: { alerts: false } });
  e.host.gmcp('s1', 'Mesh.Feed', FEED);
  e.host.gmcp('s1', 'Mesh.Feed', { ...FEED, posts: [post(9, 1, { new: true }), post(7, 5, { new: true, yours: true }), ...FEED.posts] });
  assert.equal(e.host.toasts.length + e.mentions.length, 0);
  await e.host.unload();
});

test('boards: the BOARDS tab lists them; a board sends Mesh.List and draws Mesh.Board with NEW / YOURS, pager sends page 2; a topic row opens the topic', async () => {
  const { host, mount, gm } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  p.click('[data-testid=mesh-tab-boards]');
  assert.deepEqual(p.all('[data-testid=mesh-board]').map((b) => b.dataset.board), ['general', 'trade', 'ads']);
  assert.match(p.all('[data-testid=mesh-board]')[0].textContent, /2 topics.*last May 08 13:49/);
  p.click('[data-testid=mesh-board][data-board=general]');
  assert.deepEqual(gm().at(-1), ['Mesh.List', { board: 'general', page: 1 }]);
  assert.equal(p.q('[data-testid=mesh-empty]').textContent, 'Loading');
  host.gmcp('s1', 'Mesh.Board', BOARD);
  const rows = p.all('[data-testid=mesh-topic-row]');
  assert.deepEqual(rows.map((r) => r.dataset.topic), ['7', '4']);
  assert.deepEqual(rows.map((r) => [...r.querySelectorAll('[data-testid=mesh-tag]')].map((t) => t.textContent)), [['New'], ['Yours']]);
  assert.match(rows[0].textContent, /2 replies/);
  assert.equal(p.q('[data-testid=mesh-pager] .grow').textContent, 'Page 1 of 2');
  p.click('[data-testid=mesh-next]');
  assert.deepEqual(gm().at(-1), ['Mesh.List', { board: 'general', page: 2 }]);
  host.gmcp('s1', 'Mesh.Board', { ...BOARD, page: 2, topics: [] });
  assert.equal(p.q('[data-testid=mesh-empty]').textContent, 'No topics on this board yet');
  host.gmcp('s1', 'Mesh.Board', BOARD);
  p.click('[data-testid=mesh-topic-row][data-topic="7"]');
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 7 }]);
  p.click('[data-testid=mesh-back]');
  assert.ok(p.q('[data-testid=mesh-topic-row]'), 'back to the board');
  p.click('[data-testid=mesh-back]');
  assert.ok(p.q('[data-testid=mesh-board]'), 'back to the boards tab');
  host.gmcp('s1', 'Mesh.Board', { board: 'general', error: 'There is no such board on the Mesh.' });
  assert.equal(host.errors.length, 0);
  p.off();
  await host.unload();
});

test('a topic: posts with numbers, handles, edited, taken down; EDIT and TAKE DOWN on your own only while live; pending replies; a reply sends Mesh.Reply and its Result clears the box and reloads', async () => {
  const { host, mount, gm, prompts } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  p.click('[data-testid=mesh-post][data-topic="7"][data-row="3"]');
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 7 }]);
  host.gmcp('s1', 'Mesh.Topic', TOPIC);
  assert.equal(p.q('[data-testid=mesh-view-title]').textContent, 'General · topic 7');
  assert.equal(p.q('[data-testid=mesh-topic-title]').textContent, 'Topic 7');
  const posts = p.all('[data-testid=mesh-topic-post]');
  assert.deepEqual(posts.map((x) => x.dataset.row), ['1', '2', '3']);
  assert.equal(posts[0].querySelector('.tx').textContent, 'Taken down');
  assert.match(posts[1].querySelector('.ph').textContent, /edited/);
  assert.deepEqual(posts.map((x) => !!x.querySelector('[data-testid=mesh-edit]')), [false, true, false]);
  assert.equal(posts[2].className, 'post unread');
  assert.equal(p.q('[data-testid=mesh-pending] [data-testid=mesh-pending-status]').textContent, 'Held');
  // Reply: empty is refused locally, then sent with a ref.
  p.click('[data-testid=mesh-reply-send]');
  assert.equal(p.q('[data-testid=mesh-reply-error]').textContent, "There's nothing to post.");
  type(p.q('[data-testid=mesh-reply-text]'), '  On my way.  ');
  p.click('[data-testid=mesh-reply-send]');
  const [pkg, data] = gm().at(-1);
  assert.equal(pkg, 'Mesh.Reply');
  assert.deepEqual({ topic: data.topic, body: data.body }, { topic: 7, body: 'On my way.' });
  assert.equal(p.q('[data-testid=mesh-reply-send]').textContent, 'Sending');
  host.gmcp('s1', 'Mesh.Result', { action: 'reply', ok: false, text: 'Your wristpad has no Mesh Board app installed.', ref: data.ref });
  assert.equal(p.q('[data-testid=mesh-reply-error]').textContent, 'Your wristpad has no Mesh Board app installed.');
  assert.equal(p.q('[data-testid=mesh-reply-text]').value, '  On my way.  ', 'the draft stays');
  p.click('[data-testid=mesh-reply-send]');
  const ref2 = gm().at(-1)[1].ref;
  assert.notEqual(ref2, data.ref);
  host.gmcp('s1', 'Mesh.Result', { action: 'reply', ok: true, status: 'posted', topic: 7, row: 4, text: 'Your reply to "Topic 7" is up on General as 509D8w79, post #4 in topic 7.', ref: ref2 });
  assert.equal(p.q('[data-testid=mesh-reply-text]').value, '');
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 7 }]);
  assert.deepEqual(host.toasts.at(-1), { title: 'Mesh', body: 'Your reply to "Topic 7" is up on General as 509D8w79, post #4 in topic 7.', kind: 'mesh' });
  // Take down: confirm declined sends nothing; accepted sends Mesh.Delete.
  const before = gm().length;
  p.click('[data-testid=mesh-take-down]');
  await tick();
  assert.equal(prompts.at(-1).title, 'Take down post #2?');
  assert.equal(gm().length, before);
  host.confirmAnswer = true;
  p.click('[data-testid=mesh-take-down]');
  await tick(); await tick();
  assert.deepEqual(Object.entries(gm().at(-1)[1]).filter(([k]) => k !== 'ref'), [['topic', 7], ['row', 2]]);
  assert.equal(gm().at(-1)[0], 'Mesh.Delete');
  host.gmcp('s1', 'Mesh.Result', { action: 'delete', ok: true, topic: 7, row: 2, gone: false, text: 'You take down post #2 in "Topic 7".', ref: gm().at(-1)[1].ref });
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 7, page: 1 }], 'reloaded, on the page shown');
  assert.equal(host.toasts.at(-1).body, 'You take down post #2 in "Topic 7".', 'a result no form waited for is toasted');
  // Off-net topic: no EDIT / TAKE DOWN, HOLD FOR SYNC.
  host.gmcp('s1', 'Mesh.Feed', CACHED);
  host.gmcp('s1', 'Mesh.Topic', { ...TOPIC, live: false, cached: 1797537182 });
  assert.equal(p.q('[data-testid=mesh-edit]'), null);
  assert.equal(p.q('[data-testid=mesh-reply-send]').textContent, 'Hold for sync');
  host.gmcp('s1', 'Mesh.Topic', { topic: 7, error: "Topic 7 wasn't in your last sync." });
  assert.equal(p.q('[data-testid=mesh-reason] .why').textContent, "Topic 7 wasn't in your last sync.");
  assert.equal(host.errors.length, 0);
  p.off();
  await host.unload();
});

test('live updates: a feed with a newer post in the open topic reloads it; Ctrl+Enter sends, the reply draft keeps its text across a redraw', async () => {
  const { host, mount, gm } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  p.click('[data-testid=mesh-post][data-topic="7"][data-row="3"]');
  host.gmcp('s1', 'Mesh.Topic', TOPIC);
  type(p.q('[data-testid=mesh-reply-text]'), 'half a thought');
  const n = gm().length;
  host.gmcp('s1', 'Mesh.Feed', FEED);
  assert.equal(gm().length, n, 'nothing newer: no reload');
  host.gmcp('s1', 'Mesh.Feed', { ...FEED, posts: [post(7, 4, { new: true }), ...FEED.posts] });
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 7, page: 1 }]);
  assert.equal(p.q('[data-testid=mesh-reply-text]').value, 'half a thought');
  p.q('[data-testid=mesh-reply-text]').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
  assert.equal(gm().at(-1)[0], 'Mesh.Reply');
  assert.equal(gm().at(-1)[1].body, 'half a thought');
  p.off();
  await host.unload();
});

test('compose: NEW TOPIC checks title and body, sends Mesh.Post with the board picked; a posted Result opens the new topic; a held one goes back; EDIT sends Mesh.Edit, unchanged just closes', async () => {
  const { host, mount, gm } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  p.click('[data-testid=mesh-new-topic]');
  assert.deepEqual([...p.q('[data-testid=mesh-compose-board]').options].map((o) => o.value), ['general', 'trade', 'ads']);
  p.click('[data-testid=mesh-compose-send]');
  assert.equal(p.q('[data-testid=mesh-compose-error]').textContent, 'A topic needs a title.');
  type(p.q('[data-testid=mesh-compose-title]'), 'Crew wanted');
  p.click('[data-testid=mesh-compose-send]');
  assert.equal(p.q('[data-testid=mesh-compose-error]').textContent, "There's nothing to post.");
  const sel = p.q('[data-testid=mesh-compose-board]');
  sel.value = 'ads'; sel.dispatchEvent(new win.Event('change', { bubbles: true }));
  type(p.q('[data-testid=mesh-compose-body]'), 'x'.repeat(4097));
  assert.equal(p.q('[data-testid=mesh-len]').className, 'len over');
  p.click('[data-testid=mesh-compose-send]');
  assert.equal(p.q('[data-testid=mesh-compose-error]').textContent, "That's over 4096 characters.");
  type(p.q('[data-testid=mesh-compose-body]'), 'Hauling, two shifts.');
  p.click('[data-testid=mesh-compose-send]');
  const [pkg, data] = gm().at(-1);
  assert.equal(pkg, 'Mesh.Post');
  assert.deepEqual({ board: data.board, title: data.title, body: data.body }, { board: 'ads', title: 'Crew wanted', body: 'Hauling, two shifts.' });
  host.gmcp('s1', 'Mesh.Result', { action: 'post', ok: true, status: 'posted', topic: 14, row: 1, text: 'Your topic "Crew wanted" is up on Advertisements as 509D8w79, topic 14.', ref: data.ref });
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 14 }]);
  host.gmcp('s1', 'Mesh.Topic', { ...TOPIC, topic: 14, title: 'Crew wanted', posts: [post(14, 1, { mine: true, text: 'Hauling, two shifts.' })], pending: [] });
  // Edit your own post.
  p.click('[data-testid=mesh-edit]');
  assert.equal(p.q('[data-testid=mesh-compose-body]').value, 'Hauling, two shifts.');
  assert.equal(p.q('[data-testid=mesh-view-title]').textContent, 'Edit #1 in "Crew wanted"');
  const n = gm().length;
  p.click('[data-testid=mesh-compose-send]');
  assert.equal(gm().length, n, 'unchanged: nothing sent');
  assert.ok(p.q('[data-testid=mesh-topic-post]'), 'back on the topic');
  p.click('[data-testid=mesh-edit]');
  type(p.q('[data-testid=mesh-compose-body]'), 'Hauling, three shifts.');
  p.click('[data-testid=mesh-compose-send]');
  const [epkg, edata] = gm().at(-1);
  assert.equal(epkg, 'Mesh.Edit');
  assert.deepEqual({ topic: edata.topic, row: edata.row, body: edata.body }, { topic: 14, row: 1, body: 'Hauling, three shifts.' });
  host.gmcp('s1', 'Mesh.Result', { action: 'edit', ok: false, text: "Editing needs the Mesh live, and there's no carrier out here.", ref: edata.ref });
  assert.equal(p.q('[data-testid=mesh-compose-error]').textContent, "Editing needs the Mesh live, and there's no carrier out here.");
  host.gmcp('s1', 'Mesh.Result', { action: 'edit', ok: true, topic: 14, row: 1, text: 'Post #1 in "Crew wanted" now reads as you wrote it.', ref: edata.ref });
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 14, page: 1 }]);
  // A held post goes back to where it was started.
  p.click('[data-testid=mesh-back]');
  host.gmcp('s1', 'Mesh.Feed', CACHED);
  p.click('[data-testid=mesh-new-topic]');
  type(p.q('[data-testid=mesh-compose-title]'), 'Later');
  type(p.q('[data-testid=mesh-compose-body]'), 'held');
  p.click('[data-testid=mesh-compose-send]');
  host.gmcp('s1', 'Mesh.Result', { action: 'post', ok: true, status: 'held', topic: 0, row: 0, text: 'No carrier. Your topic "Later" waits on your wristpad.', ref: gm().at(-1)[1].ref });
  assert.ok(p.q('[data-testid=mesh-post]'), 'back on the feed');
  assert.equal(host.toasts.at(-1).body, 'No carrier. Your topic "Later" waits on your wristpad.');
  assert.equal(host.errors.length, 0);
  p.off();
  await host.unload();
});

test('drop and mark read: DROP confirms then sends Mesh.Drop; MARK ALL READ sends Mesh.Seen {all}; a flush Result toasts', async () => {
  const { host, mount, gm } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  host.confirmAnswer = true;
  p.click('[data-testid=mesh-drop]');
  await tick(); await tick();
  assert.equal(gm().at(-1)[0], 'Mesh.Drop');
  assert.equal(gm().at(-1)[1].id, 1);
  p.click('[data-testid=mesh-mark-read]');
  assert.deepEqual(gm().at(-1), ['Mesh.Seen', { all: true }]);
  host.gmcp('s1', 'Mesh.Result', { action: 'flush', ok: true, text: '2 held posts go up from your wristpad.' });
  assert.equal(host.toasts.at(-1).body, '2 held posts go up from your wristpad.');
  p.off();
  await host.unload();
});

test('disconnected: no session, or a link that is down, shows DISCONNECTED with no actions, whatever feed is held; reconnecting redraws the feed', async () => {
  const { host, mount } = await setup();
  const el = document.createElement('div');
  document.body.append(el);
  const off = host.panels.get('mesh').mount(el, { sid: null, worldId: null, params: {} });
  assert.equal(el.querySelector('[data-testid=mesh-stat]').textContent, 'Disconnected');
  assert.match(el.querySelector('[data-testid=mesh-disconnected]').textContent, /Connect to Torchship/);
  assert.equal(el.querySelector('[data-testid=mesh-refresh]'), null);
  off();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  assert.ok(p.q('[data-testid=mesh-post]'));
  host.setState('s1', 'disconnected');
  assert.equal(p.q('[data-testid=mesh-stat]').textContent, 'Disconnected');
  assert.match(p.q('[data-testid=mesh-disconnected] .why').textContent, /Not connected to the game/);
  assert.equal(p.q('[data-testid=mesh-post]'), null);
  assert.equal(p.q('[data-testid=mesh-new-topic]'), null);
  host.setState('s1', 'connected');
  assert.ok(p.q('[data-testid=mesh-post]'), 'back on the feed');
  assert.equal(host.errors.length, 0);
  p.off();
  await host.unload();
});

test('asking: a connected session without a feed sends Mesh.Get after 2 s, not re-declaring on the first step; a feed stops it', async () => {
  const { host } = await setup();
  const gets = () => host.sends('gmcp').filter((s) => s.pkg === 'Mesh.Get').length;
  const supports = () => host.calls.filter((c) => c.path === 'gmcp.supports').length;
  // host.load bundles its own instance, whose RETRY is the 2 s default: wait for the first ask.
  await new Promise((r) => setTimeout(r, 2150));
  assert.equal(gets(), 1, 'first ask after 2 s');
  assert.equal(supports(), 1, 'no re-declare on the first step');
  host.gmcp('s1', 'Mesh.Feed', FEED);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(gets(), 1, 'a feed stops the asking');
  host.setState('s1', 'disconnected');
  await host.unload();
});

test('the panel REFRESH sends Mesh.Get; the api returns a copy of the feed and opens a topic', async () => {
  const { host, ext, mount, gm } = await setup();
  const p = mount();
  host.gmcp('s1', 'Mesh.Feed', FEED);
  p.click('[data-testid=mesh-refresh]');
  await tick();
  assert.deepEqual(gm().at(-1), ['Mesh.Get', {}]);
  const f = ext.api.feed('s1');
  assert.equal(f.handle, '509D8w79');
  f.handle = 'changed';
  assert.equal(ext.api.feed('s1').handle, '509D8w79');
  ext.api.openTopic(7, 's1');
  await tick();
  assert.deepEqual(gm().at(-1), ['Mesh.Read', { topic: 7 }]);
  assert.ok(host.calls.some((c) => c.path === 'panels.open' && c.args[0] === 'mesh'));
  p.off();
  await host.unload();
});
