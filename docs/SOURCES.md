# Sources, licenses and provenance

## 1. Authorship and scope

TIDEMARK was created for this delivery by the team operating the `laisy25`
GitHub account, using an AI-assisted engineering workflow. It does not
represent a client, a named human author, a commercial studio, a certification
or a third-party endorsement. The sample is an original engineering project,
not real production data or a real-player game session.

The public repository is <https://github.com/laisy25/clawhunt-16660>. The
delivery covers the runnable game project category only. No trajectory or
playtest-review material is included.

## 2. Rights and licenses

| Content | Location | License | AI training/evaluation | Modification and redistribution |
| --- | --- | --- | --- | --- |
| Source code, tests, tools | `src/`, `public/`, `tests/`, `tools/` | MIT (`LICENSE`) | Permitted | Permitted; keep the MIT copyright and permission notice |
| Documents, maps, SVG/Canvas art, screenshots, recorded evidence | `docs/`, `README.md`, `src/shared/maps.js`, `public/assets/`, `evidence/` | CC0 1.0 (`CONTENT-LICENSE.md`) | Permitted | Permitted; no attribution required |
| Runtime `ws` package | Installed by `npm ci`, not vendored | MIT | Tool use only | Follow the package license |
| Node.js runtime | Not redistributed | MIT | Tool use only | Follow the runtime license |
| Chrome/Chromium (test only) | Not redistributed | Optional local tool | Test use only | Follow the browser license |
| Git (development only) | Not redistributed | GPL-2.0 | Development use only | Not linked into the deliverable |

Both the MIT and CC0 1.0 licenses explicitly cover use for training and
evaluating AI models, modification/adaptation, redistribution and commercial
use. CC0 1.0 places no attribution condition on the non-code content. The MIT
license requires its notice to remain with substantial code copies. The
license texts are in `LICENSE` and `CONTENT-LICENSE.md`; the CC0 legal code is
the official Creative Commons text.

## 3. Originality and external content

* Game rules, state machine, network protocol, server, browser client, bot
  policy, Canvas drawing, SVG marks, WebAudio synthesis, map data, tests and
  documentation were written for this project.
* No third-party game source code, frame data, art packs, textures, sprites,
  audio samples, font files, maps, datasets or course materials are included.
* System fonts are referenced by CSS/canvas family names only. No font file is
  distributed.
* The SVGs are hand-authored path/gradient shapes; game visuals are drawn at
  runtime by Canvas code; sound is synthesized by WebAudio oscillators. No
  images or audio files are loaded by the browser at runtime.
* The team's earlier public samples (`laisy25/clawhunt-16711` and
  `laisy25/clawhunt-8238`) informed the verification approach. No code, assets,
  maps, trajectories, client material or data from them is included or copied
  into this repository.
* Docker, databases, accounts, cloud storage and paid APIs are not used.
  Runtime dependencies are Node.js and `ws` only.

## 4. Data and compliance

* No real production data, customer records, account names, credentials,
  cookies, API keys, passwords, personal identifiers, private messages or
  personal images are included.
* Player names are arbitrary labels entered at runtime. The server keeps rooms
  in memory and does not write source-like data or player names to disk.
* Test players (`DRIVER`, `BOT-2`, etc. and the browser's `ALPHA`/`BRAVO`) are
  synthetic labels, not real people. The room codes, seeds and session tokens
  in evidence are locally generated test values.
* The server binds to `127.0.0.1` by default. No internet telemetry, remote
  script, CDN, tracker or external request is used by the client.
* No purchased or licensed third-party material is incorporated. Therefore
  there is no upstream content license conflict to document beyond the
  dependencies in `THIRD_PARTY_NOTICES.md`.
* The public GitHub repository contains only the source, original content and
  verification evidence described here; internal pricing, client
  communication, platform credentials and other orders' material are not
  included.

## 5. Version and evidence provenance

* `v0.1.0`: 2-player prototype, one 15×11 map; core/server/structure tests and
  a two-page browser smoke test. The v0.1.0 evidence records the tested commit.
* `v0.2.0`: 2–4 player release with three maps, pulse, bots and reconnect.
  The v0.2.0 tag includes the release code, documentation and recorded test
  evidence. A subsequent delivery commit adds the inventory and provenance
  check reports.
* Test reports include the `testedCommit` value. Every `state` snapshot is
  canonicalized and hashed with SHA-256; the e2e report records the number of
  verified ticks. `manifest.sha256` covers core non-evidence files and is
  checked by `npm run verify:inventory`.
* The recorded environment is Windows 11, Node.js 24.14.0, npm 11.9.0,
  `ws` 8.23.4, Chrome 159.0.8154.113 and Git 2.56.1. Node.js ≥20 is the
  supported runtime floor.

## 6. Compliance summary

* [x] Sources and licenses are stated per content category.
* [x] License permits AI model training/evaluation, modification and
  redistribution.
* [x] No third-party game assets or font/audio files.
* [x] No real production data, credentials, account identifiers or personal
  information.
* [x] No unauthorized third-party content; no purchased assets.
* [x] Test evidence identifies the tested commit and can be reproduced with
  the documented commands.
