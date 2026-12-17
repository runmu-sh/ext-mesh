# Changelog

## 1.0.0

- First release. The in-character Mesh boards of Torchship in a panel, through the Mesh Board app on your wristpad: a status line (live as your alias, no carrier with the last sync, or why there is no signal), a feed of the newest posts with NEW / YOURS / REPLY TO YOU, your outbox (held posts with DROP, posts on their way), the boards and their topics (paged), a topic with every post, EDIT and TAKE DOWN on your own while live, your held replies, and a reply box, and NEW TOPIC. Off-net, posts and replies wait on the pad as with `=board`.
- Badge = unread. A toast for a new post by someone else, a mention for a reply in a topic you started; settings `alerts` and `alerts.mine`.
- GMCP `Mesh 1`: in `Mesh.Feed`, `Mesh.Board`, `Mesh.Topic`, `Mesh.Result`; out `Mesh.Get`, `List`, `Read`, `Seen`, `Post`, `Reply`, `Edit`, `Delete`, `Drop`, each with a schema. Asks for the feed on a backoff and re-declares the package, as Spacebook does.
- `ctx.api('mesh')`: `feed(sid?)`, `refresh(sid?)`, `openTopic(topic, sid?)`.
