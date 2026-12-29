# TIDEMARK — 潮痕争夺

An original real-time multiplayer browser game engineering sample. This
repository is the deliverable for the "multiplayer · runnable game project"
category: source, original assets, version history, design notes, tests, and
provenance.

## Version 0.1.0 (this tag)

* 2 players on a 15×11 grid map.
* Player docks, three core nodes, pickup and carry, delivery to your own dock.
* First player to 5 points wins; otherwise the highest score at 180 seconds
  wins; equal scores are a draw.
* Authoritative 20 Hz server (Node.js + WebSocket), browser Canvas client, and
  room codes. No database, account system, paid service, or cloud dependency.
* No pulse and no reconnect in this version; these arrive in v0.2.0.

## Run

Requires Node.js >= 20 (tested with 24.14.0).

```powershell
npm ci
npm start
```

Open <http://127.0.0.1:8080/> in two browser windows. Create a room in one,
join it with the second, mark both players ready, and start. Move with WASD or
the arrow keys and carry a core back to your own dock.

The server binds to `127.0.0.1` by default. Set `HOST` and `PORT` to change
that, for example `HOST=0.0.0.0 PORT=8080 npm start`.

## Test

```powershell
npm test
```

`npm test` runs the deterministic rule tests, the real WebSocket server tests,
and the repository structure/license checks. The tests are independent of the
browser; the v0.2.0 tag adds a real headless-Chrome smoke test.

## Layout

```
src/shared/      pure deterministic rules, maps, version metadata
src/server/      HTTP static server + WebSocket authoritative game server
public/          browser client (Canvas), HTML/CSS, original SVG marks
tests/           node:test unit, server and structure tests
docs/            design, delivery format and provenance documents
```

## Licenses and provenance

* Source code and tests: MIT (`LICENSE`).
* Original non-code content (docs, maps, SVG/Canvas art, screenshots): CC0 1.0
  (`CONTENT-LICENSE.md`).
* Runtime dependencies: Node.js and `ws` (both MIT); see
  `THIRD_PARTY_NOTICES.md`. No third-party game assets or fonts are included.
* The published repository is <https://github.com/laisy25/clawhunt-16660>.
