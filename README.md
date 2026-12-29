# TIDEMARK — 潮痕争夺

An original real-time multiplayer browser game engineering sample delivered for
the "multiplayer · runnable game project" category. It contains source, original
assets, version history, a design draft, tests, provenance and recorded
evidence. Repository: <https://github.com/laisy25/clawhunt-16660>.

## Version pair

| Tag | Scope | Players | Board | Extra mechanics |
| --- | --- | --- | --- | --- |
| `v0.1.0` | Deterministic prototype | 2 | 15×11, one map | Core pickup, carrying, dock delivery, score |
| `v0.2.0` | Release | 2–4 | 19×13, three maps | Pulse, server-side/standalone bots, 30 s reconnect window |

Both tags are runnable with the same commands. The v0.2.0 branch adds the pulse
action and reconnect/bot features; v0.1.0 remains a smaller, independently
checkoutable prototype for version comparison.

## Run

Requirements: Node.js >= 20 (tested 24.14.0) and npm. `ws` is the only runtime
dependency.

```powershell
npm ci
npm start
```

Open <http://127.0.0.1:8080/> in two or more browser windows. In a lobby:

1. Enter a player name and choose **Create room** in the first window.
2. Enter the four-character room code and choose **Join** in the others.
3. Pick one of the three maps (v0.2.0).
4. Choose **Ready** for every player; optionally choose **Add bot** to fill a
   seat.
5. Any player can choose **Start** once every seat is ready.

Controls: WASD or arrow keys move; Space pulses in v0.2.0. A pulse has a 6 s
cooldown (120 ticks), stuns opponents within Manhattan distance 2 for 1 s (20
ticks), and does not move a core. Each player can carry one core; walk onto an
active node to pick it up and walk onto your own dock to score. Three nodes
respawn cores after 4 s. First to 5 points wins; otherwise the highest score at
180 s wins; equal scores are a draw.

The server binds to `127.0.0.1` by default. Set `HOST` and `PORT` to change
that (for example `HOST=0.0.0.0 PORT=8080 npm start`). There is no database,
account system, paid service or cloud dependency. Rooms are in memory.

To run the earlier prototype:

```powershell
git checkout v0.1.0
npm ci
npm start
```

## Verify

```powershell
npm test                # deterministic core, bot, server and repository checks
npm run test:e2e        # real 2-player and 4-player WebSocket matches + hashes
npm run test:browser    # headless Chrome, two pages, real keyboard input
npm run verify:inventory
npm run verify:provenance
npm run verify:replay   # regenerate and replay the deterministic JSON fixtures
```

`test:e2e` starts a real 20 Hz server, spawns independent bot processes and
plays a 2-player and a 4-player match to completion. It verifies every state
snapshot's SHA-256 hash and reports the final scores, tick counts and bot exit
codes. `test:browser` opens two pages in a local headless Chrome/Chromium
instance, creates and joins a room, starts the match, sends real keyboard
events, tests the pulse and, in v0.2.0, reloads the first page to verify token
resume. `verify:replay` generates two deterministic engine replays, records
their per-tick inputs and hashes, then recomputes and verifies every tick.

`verify:inventory` checks the Git tags v0.1.0/v0.2.0, package versions,
inventory, manifest and required files. `verify:provenance` checks licenses,
dependency and content boundaries and scans for accidentally included local
paths, credentials or external browser resources. Both write reports into
`evidence/`. The tests require the full Git clone with tags; a plain source
archive has no tag history.

Recorded runs are under `evidence/`: Node test logs, the end-to-end report,
the deterministic replay JSON, the browser report and screenshots, and the
inventory/provenance reports.
Reports record the commit that was tested. The v0.2.0 tag contains the code and
its recorded test evidence; the final delivery commit adds the inventory and
provenance check reports. Only verification files are added after the tested
commit.

## Layout

```
src/shared/      deterministic rules, maps, bot policy, version metadata
src/server/      Node.js HTTP static server + authoritative WebSocket server
public/          Canvas client, HTML/CSS, original SVG marks
tests/           node:test core, bot, server and structure checks
tools/           e2e, bot client, browser smoke, replay fixture, checks, manifest
docs/            DESIGN, DELIVERY, SOURCES, ACCEPTANCE
evidence/        recorded logs, JSON reports and screenshots
inventory.json   versions, quantities, availability and boundaries
manifest.sha256  SHA-256 of core (non-evidence) files
```

## Inventory and availability

This order: 1 set (source, original assets, two runnable versions, design and
delivery docs, tests and evidence). After this order: 0 sets in stock. Additional
same-specification sets can be confirmed separately at 1 set per 72 hours and a
sustained 2 sets per week; those are future capacity, not stock. See
`inventory.json` for the unit definition and boundaries.

## Sources and licenses

* Source code and tests: MIT (`LICENSE`).
* Original non-code content (documentation, maps, SVG/Canvas art, screenshots):
  CC0 1.0 (`CONTENT-LICENSE.md`).
* Runtime dependencies: Node.js and `ws` (both MIT). See
  `THIRD_PARTY_NOTICES.md` and `docs/SOURCES.md`.
* No third-party game assets, fonts, audio files, datasets, real production
  data, credentials or personal information are included. Player names are
  runtime labels, not stored by the server.

Both licenses permit use for AI model training and evaluation, modification,
redistribution and commercial use (CC0 has no attribution requirement; MIT
requires preserving its notice).

## Known limits

* The default server is a local/LAN service without TLS, authentication or
  internet-scale hardening; do not expose it publicly without your own proxy
  and hardening.
* Rooms and sessions are memory-only. A server restart loses them.
* Reconnect uses a per-player session token in browser `sessionStorage` and a
  30 s grace window (600 ticks at 20 Hz); after that a bot takes over, and a
  later reconnect with the token can reclaim control. A fresh browser profile
  or cleared storage cannot resume.
* Bots are simple deterministic BFS policies, not a difficulty-tuned opponent.
* No trajectory or playtest-review deliverables are included: this order only
  accepts the runnable game project category. Match states, logs and the
  deterministic replay fixture are test evidence, not a separate trajectory
  product.
* The browser smoke test requires a locally installed Chrome/Chromium; set
  `CHROME_PATH` if it is not found automatically. It is not a runtime
  dependency.
