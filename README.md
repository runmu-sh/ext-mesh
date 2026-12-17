# Mesh (`@runmu.sh/ext-mesh`, id `mesh`)

The Mesh panel of [μClient](https://runmu.sh) for [Torchship](https://torchship.org): the in-character Mesh boards (General, Buy / Sell, Advertisements) as the **Mesh Board** app on your wristpad sees them. A live feed of new posts, every board and topic, and posting, replying, editing and taking down your own posts, without typing `=board`. Only the IC boards: the OOC `@forums` are not here.

First-party, on the [marketplace](https://runmu.sh/marketplace/x/mesh). Install it from **☰ → Extensions → Discover**. The panel is always listed in **Views**. It adds itself (right bottom) the first time your wristpad, with the Mesh Board app installed, sends a feed. When it can't show the boards it says why: **DISCONNECTED** (no session, or the link is down), **WAITING FOR THE MESH** (connected, no feed yet), or **NO SIGNAL** over the game's reason (no wristpad, the app not installed or stopped, no carrier and nothing synced). Turn it off per world in **Extensions → Installed**.

## What the game needs
The feed comes from the wristpad your character wears or carries, and passes the same gate `=board` does: the Mesh Board app installed and running, in character, outside a dead zone. On the net (a NetSat carrier) it is live. Off-net it shows the pad's last sync, and new posts and replies wait on the pad (in the outbox) until it has a carrier again, as with `=board`. Editing and taking down a post need the net.

## The panel
```
■ LIVE  as 509D8w79                                   [ REFRESH ]
 FEED │ BOARDS                                      [ NEW TOPIC ]
┤OUTBOX (1)├
◇ GENERAL  Reply to "Crew wanted"                         HELD
  May 08 21:05 · Waits on your wristpad until it has a carrier.
  Count me in.                                          [ DROP ]
┤LATEST (20)├
▸ GENERAL  Crew wanted                       NEW  REPLY TO YOU
  Duster · May 08 13:49 · #3
  Where do we meet?
▸ BUY / SELL  Selling a rebreather                         NEW
  k3stral · May 08 07:14
  Barely used…
                                              [ MARK ALL READ ]
```
- **Status line.** `LIVE · as <your alias>`, or `NO CARRIER · last sync <when>` off-net, or `NO SIGNAL` with the reason the game gives, or `DISCONNECTED` while the session is not connected. `[ REFRESH ]` asks for the feed again.
- **FEED.** ┤OUTBOX├: your posts held on the pad (`HELD`, with `[ DROP ]`) or on their way (`SENDING`, with when they land); a bounced one shows why. ┤LATEST├: the newest posts across the boards, newest first, with `NEW` (past your read mark), `YOURS`, and `REPLY TO YOU` (a new post in a topic you started). A taken-down post reads *Taken down*. A row opens its topic.
- **BOARDS.** Each board with its topic count and last activity. A board opens its topics, paged, with `NEW` and `YOURS`.
- **A topic.** Every post with its number, alias, time, *edited*. `[ EDIT ]` and `[ TAKE DOWN ]` are on your own posts while live (take down asks first). Your replies still on the pad sit at the end with their state. Below is a reply box (Ctrl+Enter sends; off-net it holds for sync). Opening a topic marks it read on the pad, as `=board read` does, and a live update to the open topic reloads it.
- **NEW TOPIC.** Board, title and post (Ctrl+Enter sends, Esc closes). A topic that goes up opens; a held one goes to the outbox.

Every answer the panel shows (posted, on its way, held, refused) is the line `=board` prints, as a toast or under the form.

**Badge and alerts.** The badge is your unread count. A new post by someone else raises a toast (grouped, with **Read**), and a reply in a topic you started is a mention. Alerts play on the session that owns effects only, never on replay, and each post once (synced per world). The first feed a world sees only fills that record.

## Asking for the feed
Torchship pushes the feed on login, on `Core.Supports.Set/Add`, whenever a post lands, is edited or taken down, when your pad's outbox or read marks change, and when the pad gains or loses its carrier. `Mesh.Get {}` always answers with a `Mesh.Feed`. As with Spacebook, a connected session without a feed sends `Mesh.Get` after **2 s**, **6 s**, **15 s**, **40 s**, then **every 90 s** until one arrives, and re-declares `Mesh 1` from the second step (at most once per 30 s; `[ REFRESH ]` re-declares too, at most once per 5 s). Every declaration is kept until deactivation. It starts over on every `connected` and when a MUD reconnect clears the GMCP state. `RETRY` is exported.

## The server contract
Topics are the board-wide topic numbers and rows `=board` shows, boards their key. No object or character id is ever sent.

| Direction | Message | Payload |
|---|---|---|
| in | `Mesh.Feed` | `{ available, live, handle, unread, boards: [board], posts: [post], outbox: [entry], cached?, cached_when?, error? }`. `available` is false when there is no wristpad or no Mesh Board app on it (the panel is then not added on its own, but stays in Views and shows the reason). `error` is why there is no feed. `cached` (unix seconds) marks the pad's last sync, off-net |
| in | `Mesh.Board` | `{ board, title, description, page, pages, total, live, cached?, topics: [{ topic, title, handle, at, when, last, last_when, replies, rows, new, mine }] }` or `{ board, error }` |
| in | `Mesh.Topic` | `{ topic, board, board_title, title, page, pages, total, first, live, cached?, posts: [post], pending: [{ id, status, handle, text, when }] }` or `{ topic, error }` |
| in | `Mesh.Result` | `{ action, ok, text, status?, topic?, row?, gone?, ref? }`: `text` is the line `=board` prints; `status` is `posted`, `sent` or `held` for a write; `action` `flush` when held posts go up |
| out | `Mesh.Get` | `{}`: the feed again |
| out | `Mesh.List` | `{ board, page? }` |
| out | `Mesh.Read` | `{ topic, page? }`: no page opens the page of the first unread post; marks read |
| out | `Mesh.Seen` | `{ topic, row }` or `{ all: true }` |
| out | `Mesh.Post` | `{ board, title, body, ref? }`: title at most 200 characters, body 4096 |
| out | `Mesh.Reply` | `{ topic, body, ref? }` |
| out | `Mesh.Edit` | `{ topic, row, body, ref? }`: your own post, live only |
| out | `Mesh.Delete` | `{ topic, row, ref? }`: your own post, live only |
| out | `Mesh.Drop` | `{ id, ref? }`: a held outbox entry |

`board` is `{ key, title, description, topics, last, last_when }`. `post` is `{ topic, row, board, board_title, title, handle, text, clipped, at, when, edited, starter, deleted, mine, yours, new }` (in the feed `text` is clipped to 280 characters). `entry` is `{ id, kind: "start" | "reply", board, board_title, topic, title, text, status: "held" | "sent" | "delivered" | "bounced", when, arrives_when, note }`. A `ref` sent with a write comes back on its `Mesh.Result`.

The manifest declares `Mesh 1` (`contributes.gmcp`) with a schema for every message (`schema/`), so the client lists it in `Core.Supports` while the extension is enabled, and the host checks each message.

## Settings
| Key | Scope | Default | What |
|---|---|---|---|
| `alerts` | world | on | Alert on new posts |
| `alerts.mine` | world | off | Only alert on replies in topics you started |

Synced world storage: `seen.posts` (the posts already announced, as `topic:row`, the last 500).

## For other extensions
`await ctx.api('mesh')` gives `{ feed(sid?), refresh(sid?), openTopic(topic, sid?) }`: the last feed of a session (a copy, or `null`), a `Mesh.Get` with a re-declaration, and opening a topic in the panel.

## Developing
```
npm install
npm run dev        # serves src/ on :5199 for ?ext-dev=http://localhost:5199/
npm run build      # dist/index.js + manifest check
npm test           # the headless host: registration, schemas, states, feed, alerts, boards, topics, compose, outbox, asking
```

Made with `npm create @runmu.sh/extension`.
