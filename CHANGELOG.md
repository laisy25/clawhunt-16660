# Changelog

## v0.1.0 — 2026-12-29

* Deterministic 2-player core on a 15×11 grid map with two docks and three core
  nodes.
* Authoritative 20 Hz WebSocket server, room create/join/ready/start flow, and
  JSON snapshots with per-tick SHA-256 state hashes.
* Browser Canvas client, keyboard movement, scoreboard and timer, original SVG
  marks, synthesized WebAudio tones.
* Core, server and structure tests; 48-hour delivery target; v0.2.0 expands the
  player count, map set, pulse action, bots and reconnect.

## Planned in v0.2.0

* 2–4 players and three 19×13 maps.
* Pulse action (6 s cooldown, 1 s stun) and server-side/standalone bots.
* 30 s reconnect window and bot takeover.
* E2E, headless Chrome, provenance and inventory verification.
