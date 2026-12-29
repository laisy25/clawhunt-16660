# Acceptance mapping and reproducible checks

This order accepts the **multiplayer · runnable game engineering project**
category only. The trajectory and playtest-review clauses of acceptance item 2
are not applicable to this category; the applied clause is "工程能运行 / the
project runs".

## Recorded environment

* Windows 11; Node.js 24.14.0; npm 11.9.0; `ws` 8.23.4.
* Chrome/Chromium 159.0.8154.113 for the optional browser check.
* Git 2.56.1 for tags and history.
* A local Chrome/Chromium installation is required for `npm run test:browser`;
  set `CHROME_PATH` if auto-detection fails.

## Acceptance mapping

| Acceptance item | Deliverables | How to check | Expected |
| --- | --- | --- | --- |
| 1. One set of 「多人联机·可运行游戏工程」 material with structure/format description | Public repository at a commit; tags v0.1.0 and v0.2.0; `docs/DELIVERY.md`; `README.md`; source, original assets, version history, design draft, tests, inventory and licenses | `npm run verify:inventory`; inspect `docs/DELIVERY.md`; `git show v0.1.0:...`, `git show v0.2.0:...` | Both tags exist; package/engine versions agree; inventory lists one set; every structure file and manifest entry is present |
| 2. The project runs (the category-applicable clause) | `src/server/`, `public/`, `src/shared/`; `tools/e2e.js`, `tools/browser-smoke.js`; evidence reports | `npm ci && npm start`; two browser windows; `npm test`; `npm run test:e2e`; `npm run test:browser` | Server starts on 127.0.0.1; two clients create/join/start and play; unit/bot/server tests pass; e2e 2p and 4p matches finish with every state hash verified; headless Chrome two-page session passes keyboard, pulse and reload-resume checks with no console/network errors |
| 3. Availability stated | `inventory.json`; `docs/DELIVERY.md` §7; `README.md` | read `inventory.json`; `npm run verify:inventory` | 1 set this order; 0 stock after; 1 additional set/72 h on separate orders; sustained 2 sets/week; future capacity not stock |
| 4. Sources and authorization attached | `docs/SOURCES.md`; `LICENSE`; `CONTENT-LICENSE.md`; `THIRD_PARTY_NOTICES.md`; `npm run verify:provenance` | read licenses and provenance; run the provenance check | Code MIT, original content CC0 1.0; both permit AI training/evaluation and modification; runtime deps Node.js + `ws`; no third-party game assets/fonts/audio; no real data, credentials or personal information |

## Reproducible commands

```powershell
npm ci
npm test
npm run test:e2e
npm run test:browser
npm run verify:inventory
npm run verify:provenance
npm run verify:replay
```

* `npm test`: deterministic rule checks (movement, collision, pickup, delivery,
  score limit, 180 s draw, pulse radius/cooldown/stun), bot checks (pathing,
  carrying, pulse, 2p/4p full simulations), real WebSocket server checks
  (4 seats, bot fill, map selection, duplicate/invalid input, reconnect and
  takeover) and repository checks.
* `npm run test:e2e`: starts a real 20 Hz server, creates a 2-player match on
  `harbor` and a 4-player match on `sandbar`, drives independent WebSocket
  clients (one driver connection plus independent bot child processes), checks
  every snapshot's SHA-256 hash, final scores and bot exit codes. The separate
  replay fixture re-runs recorded inputs and hashes on the pure engine.
* `npm run test:browser`: starts the real server and a local headless
  Chrome/Chromium, opens two pages, creates/joins a room through the UI, readies
  and starts, sends real keyboard events, verifies the pulse event and reloads
  the first page to verify token resume. It checks no console errors, unhandled
  exceptions, failed HTTP resources or external requests.
* `npm run verify:inventory`: checks package/version agreement, both tags and
  their package/engine versions, inventory quantities, required files and every
  manifest SHA-256; it writes `evidence/inventory-check.json`.
* `npm run verify:provenance`: checks license/dependency/content boundaries,
  scans for embedded local paths or credential-like strings and external
  browser URLs; it writes `evidence/provenance-check.json`.
* `npm run verify:replay`: generates two deterministic engine replays (2-player
  and 4-player), records per-tick inputs and SHA-256 hashes, then replays them
  from the initial state and compares every tick; it writes
  `evidence/replay-v0.2.0.json`.

The reconnect/takeover server test uses a short 3-tick grace override to keep
the suite fast. The delivered default in `RULES.reconnectGraceTicks` and the
server is 600 ticks (30 s at 20 Hz); the browser test uses the default and
reloads within the window. The v0.2.0 evidence reports record the actual
`testedCommit`; after the tested code commit only verification files are added
(test evidence in the v0.2.0 tag and inventory/provenance reports in the final
delivery commit).

## Explicit boundaries and not-verified items

* No real-player, human-subject, video, voice or external-review material.
* No internet-facing NAT traversal, TLS, authentication, public hosting SLA,
  load/stress testing, penetration testing or security certification.
* No mobile app, touch-only client, gamepad, account system, database,
  matchmaking or persistence across server restarts.
* The match limit is 180 s and 4 players; the browser test uses a short local
  session, and e2e completes in full matches. Long-duration stability beyond a
  180 s match was not tested.
* The default bind is loopback. Setting `HOST=0.0.0.0` for a LAN exposes a
  plain HTTP/WS service without TLS; use your own proxy/hardening.
