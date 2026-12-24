# Remote options roadmap

How one person uses NullPointer from several computers. Written 2026-12-24.

The owner chose the hub, the read-only copy and the order below, and wants to put off the roadmap items as long as possible. Details marked **Proposed** are an AI session's suggestions and are open to change.

## Now, before the roadmap

The hub is built. The read-only copy is next.

- **Hub.** One computer that is always on holds the only real database. The others open it in a browser at `https://nullpointer.local`, on the home network.
- **Read-only copy.** A laptop runs its own NullPointer under another name, `https://localpointer.local`. It fetches the hub's database when it can reach it, and shows the last copy when it cannot. Nothing can be written there, so there is nothing to merge.

A browser has to be paired with the hub once before it gets anything, because NullPointer has no login. The copy will be paired the same way. See [SECURITY.md](../SECURITY.md#the-hub).

When a second local site also has to be reachable on port 443, put a proxy such as Caddy in front and run the hub with `--proxy`.

## Roadmap

### 1. Export and import of threads

For running detached: away from home, when the hub cannot be reached.

- A detached NullPointer can ask new questions and get answers. Those threads are exported to a file and imported at the hub.
- Proposed: a thread belongs to the computer where it was asked until it is imported. Old questions stay read-only, so two computers never edit the same thing.
- Proposed: importing the same file twice changes nothing. Questions and posts already have UUIDs.
- To solve: posts are ordered by `rowid`, tags may have been merged at the hub, and images and runs have to travel with the thread.

Do this when: a trip shows that reading is not enough.

### 2. Off-site backup and restore

- Proposed: encrypted snapshots in Cloudflare R2. Encrypt before the upload, and keep the key somewhere other than Cloudflare.
- Proposed: the token opens one bucket only and stays in the operating system's credential store. Voices never get a tool that reaches it.
- A restore has to be tried for real before this counts as done.

Until then, the copies on the laptop are the second place the data lives. They should keep a few older versions, because a mistake at the hub is copied too.

Do this when: losing both computers at once would hurt.

### 3. Reaching the hub from outside

- Tailscale, or a Cloudflare Tunnel with Access. Not decided.
- Tailscale keeps the traffic private between the owner's devices. With a tunnel, Cloudflare can read it.
- Pairing stays on in both cases.

Do this when: the read-only copy and detached use are not enough on trips with internet.

## Decided against

- **Full sync between computers.** Reply order, read marks, draft versions and settings all assume one database. It is a lot of work for one person's use.
- **The live database in the cloud.** The server uses SQLite directly and in transactions, and detached use needs local data anyway.
- **The database file in a synced folder or on a network share.** SQLite's WAL mode does not work across computers, and the file can be damaged.
- **Public access.** People can host their own.
