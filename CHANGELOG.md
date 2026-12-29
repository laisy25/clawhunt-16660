# Changelog

## v0.2.0 — 2026-12-29

* 2–4 player matches on three 19×13 maps: `harbor`, `breakwater`, `sandbar`.
* Pulse action: 120-tick cooldown, 20-tick stun, Manhattan radius 2, usable
  only while not stunned.
* Server-side bot fill, deterministic BFS bot policy for live bots and
  takeover, and a standalone bot client used by the end-to-end test.
* 600-tick (30 s) reconnect window for human players, token resume, and a
  later reconnect can reclaim a bot-controlled seat.
* Real 2-player and 4-player WebSocket e2e matches with per-tick SHA-256 state
  hash checks; two-page headless Chrome smoke test covering keyboard input,
  pulse and reload resume.
* Inventory, provenance, tag/version and manifest verification tools; delivery
  format, design, sources and acceptance documents.
* v0.1.0 evidence remains in the repository. The v0.2.0 tag records the test
  evidence; a follow-up delivery commit adds the inventory and provenance
  check reports.

## v0.1.0 — 2026-12-29

* Deterministic 2-player core on a 15×11 grid map with two docks and three core
  nodes.
* Authoritative 20 Hz WebSocket server, room create/join/ready/start flow, and
  JSON snapshots with per-tick SHA-256 state hashes.
* Browser Canvas client, keyboard movement, scoreboard and timer, original SVG
  marks, synthesized WebAudio tones.
* Core, server and structure tests; two-page headless Chrome smoke test; v0.1
  prototype evidence committed with the tag.
