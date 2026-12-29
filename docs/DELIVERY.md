# TIDEMARK delivery structure and file formats

## 1. Scope

This order accepts one category: a **multiplayer, runnable game engineering
project**. This repository is one set of that category. It does not include
playthrough-trajectory recordings or playtest-review deliverables; those are
different material categories and are outside this order.

## 2. Repository and version history

* Public repository: <https://github.com/laisy25/clawhunt-16660>
* Branch: `main`
* Tags: `v0.1.0` (2-player prototype) and `v0.2.0` (2–4 player release).
* The v0.2.0 tag contains the release code, documentation and the recorded
  v0.2.0 test evidence. The final delivery commit adds the inventory and
  provenance check reports; only verification files are added after the tested
  code commit.
* The delivery message records the final commit, the tested code commit and
  the v0.2.0 tag commit.

## 3. Directory and formats

```
README.md                 overview, run instructions, verification commands
CHANGELOG.md              version history
LICENSE                   MIT for source code and tests
CONTENT-LICENSE.md        CC0 1.0 for documents, maps, art and screenshots
THIRD_PARTY_NOTICES.md    Node.js, ws, Chrome and Git notices
package.json              scripts and the single runtime dependency ws 8.23.4
package-lock.json         npm lockfile
manifest.sha256           SHA-256 of core non-evidence files
inventory.json            quantity, availability, versions and boundaries
docs/
  DESIGN.md               rules, tick order, protocol, bots, reconnect, limits
  DELIVERY.md             this file
  SOURCES.md              provenance, licenses and AI-training permission
  ACCEPTANCE.md           acceptance mapping and reproducible checks
src/shared/
  version.js              VERSION, RULES, direction set
  maps.js                 three 19×13 maps
  core.js                 deterministic match state and step()
  bot.js                  deterministic BFS bot policy
src/server/
  server.js               HTTP static server, WebSocket rooms, tick loop
  main.js                 CLI entry point
  hash.js                 SHA-256 state hashing
public/
  index.html              browser shell
  styles.css              visual styling
  client.js               Canvas client, input, reconnect, WebAudio tones
  assets/logo.svg         original SVG mark
  assets/favicon.svg      original SVG favicon
tests/
  core.test.js            rules, pulse, determinism, map validation
  bot.test.js             bot paths and full bot-only simulations
  server.test.js          real WebSocket rooms, bots, reconnect/takeover
  structure.test.js       metadata, inventory, manifest, licenses, privacy scan
tools/
  e2e.js                  2-player and 4-player real WebSocket matches
  bot-client.js           standalone bot process used by e2e
  browser-smoke.js        two-page headless Chrome smoke test
  replay-fixture.js       deterministic input/hash replay generator and verifier
  verify-inventory.js     tag, version, inventory and manifest checks
  verify-provenance.js    license, dependency and content checks
  make-manifest.js        regenerate manifest.sha256
evidence/                 Node test logs, e2e/browser JSON, screenshots, checks
```

File formats:

| Kind | Format |
| --- | --- |
| Source and tests | JavaScript ES modules (`.js`), executed by Node.js ≥20 |
| Browser shell | HTML5, CSS, Canvas 2D |
| Wire protocol | JSON text over WebSocket `/ws` |
| Maps | JavaScript row strings in `src/shared/maps.js` |
| Design/delivery docs | Markdown (UTF-8, LF) |
| Replay fixture | JSON (`tidemark.replay/1`): `mapId`, `seed`, player records, per-tick `inputs` and `hash`, final `result` |
| Evidence | JSON, plain-text logs, PNG screenshots |
| Integrity | SHA-256 manifest, SHA-256 state hashes per snapshot |
| Version history | Git commits and annotated tags |

No vendored third-party game code, image/audio files, font files or datasets
are present. `ws` is installed from npm by `npm ci`.

## 4. Run and verify

Requirements: Node.js ≥20 (recorded runs use 24.14.0), npm, and for the browser
smoke test a local Chrome/Chromium (set `CHROME_PATH` if needed).

```powershell
npm ci
npm start                     # http://127.0.0.1:8080/
npm test                      # core, bot, server, structure
npm run test:e2e              # real 2p and 4p WebSocket matches
npm run test:browser          # two headless Chrome pages
npm run verify:inventory      # tags, packages, inventory, manifest
npm run verify:provenance     # licenses, deps, privacy/content checks
npm run verify:replay         # deterministic input/hash replay fixtures
```

Start two browser windows against the same server, create a room in one, join
with the code in the other, mark all seats ready and start. v0.2.0 supports a
map choice and a bot-fill button. `npm ci` needs npm registry access for the
single `ws` package; no other install step is needed.

The expected results are exit code 0 for every command and, in the browser,
no console error, no unhandled exception, no failed HTTP resource and no
request outside the local server. The recorded outputs under `evidence/`
include the tested commit and exact counts.

## 5. Acceptance mapping

See `docs/ACCEPTANCE.md` for the command-level mapping. In summary:

1. One set of category material with structure/format: repository, `docs/DELIVERY.md`,
   two tags, manifests and file inventory.
2. Project runs (the category-specific clause): `npm start`, `npm test`,
   `npm run test:e2e`, `npm run test:browser`; per-tick hashes verified in e2e.
3. Supply stated: `inventory.json` says 1 set for this order, 0 stock after the
   order, 1 additional set per 72 hours and 2 sets per week on separate orders.
4. Sources and authorization: `LICENSE` (MIT), `CONTENT-LICENSE.md` (CC0 1.0),
   `docs/SOURCES.md`, `THIRD_PARTY_NOTICES.md`; no third-party game assets.

## 6. Evidence map

* `evidence/node-tests-v0.1.0.log` — v0.1.0 core/server/structure tests and the
  tested commit.
* `evidence/browser-smoke-v0.1.0.json` — v0.1.0 two-page Chrome run.
* `evidence/node-tests-v0.2.0.log` — v0.2.0 core/bot/server/structure tests.
* `evidence/e2e-v0.2.0.json` — 2-player and 4-player matches, per-state hash
  checks, final scores and bot process results.
* `evidence/replay-v0.2.0.json` — two deterministic engine replays with the
  recorded per-tick inputs, state hashes and final results; `npm run
  verify:replay` recomputes every tick and compares the hashes.
* `evidence/browser-smoke-v0.2.0.json` — two-page Chrome run, keyboard input,
  pulse and reload-resume checks.
* `evidence/inventory-check.json`, `evidence/provenance-check.json` — release
  checks.
* `evidence/screenshots/` — captured browser screens for both versions.

## 7. Supply and revisions

* This order: 1 set (the repository as described).
* Stock after this order: 0.
* Additional same-specification sets: 1 set per 72 hours on a separate order;
  sustained future capacity is 2 sets per week. These are capacity statements,
  not stock.
* A set means two runnable versions in one repository plus original assets,
  design/delivery documents, tests and evidence.
* The delivery includes two rounds of defect/document correction inside the
  agreed scope. New rules, additional versions, a separate trajectory/review
  product, native mobile clients, public hosting SLAs and purchased assets are
  outside this delivery.
