# TIDEMARK design notes

## 1. Scope and version pair

TIDEMARK is an original, deterministic real-time multiplayer browser game.
The repository contains two runnable versions:

| Version | Players | Board | Mechanics |
| --- | --- | --- | --- |
| v0.1.0 | 2 | 15×11, one map | Pickup, carry, dock delivery, score, 180 s limit |
| v0.2.0 | 2–4 | 19×13, `harbor`, `breakwater`, `sandbar` | Adds pulse, bots, reconnect/bot takeover |

v0.2.0 is the functional superset. Both tags are independently checkoutable.

## 2. Rules (v0.2.0)

* Each player starts on their own dock (slots 1–4, A–D).
* Three neutral core nodes exist. A node is active at match start and respawns
  a core 80 ticks (4 s) after pickup.
* A player on an active node with empty hands picks up one core. A player can
  carry at most one core.
* Walking onto your own dock while carrying delivers the core, removes it from
  your hands and adds one point. There is no core drop in this version.
* A pulse is requested with the `pulse` action. A player may pulse if not
  stunned and at least 120 ticks (6 s) have passed since their last pulse.
  Every other player within Manhattan distance 2 is stunned until
  `tick + 20` (1 s, exclusive end). A pulse does not move or destroy cores.
* Movement is one tile every two ticks (10 tiles/s). Walls and occupied tiles
  block movement. A stunned player cannot move or pulse.
* The first player to 5 points ends the match. Otherwise, at tick 3600
  (180 s at 20 Hz) the highest score wins; equal scores are a draw. A multi-way
  tie at the score cap is also recorded as `draw`.

## 3. Tick and state model

The authoritative server steps `step(state, inputs)` at 20 Hz. A step is:

1. Increment `state.tick`.
2. Apply held-direction changes from inputs.
3. Collect pulses that are currently legal, execute them and apply stun
   effects. Pulses are collected before stun effects so simultaneously legal
   pulses are order-independent. Pulse events and stun events are emitted.
4. On even ticks, attempt movement in player-slot order. The target must be in
   bounds, not a wall and not occupied by another player at the moment of the
   check. The first slot to reach a free tile wins it.
5. Respawn any node whose timer has elapsed.
6. Delivery and pickup are processed in player-slot order: a carrying player
   on their own dock scores; a non-carrying player on an active node picks up.
7. Check the score cap and the time limit. The first matching condition ends
   the match and sets `winner` (`p1`…`p4` or `draw`) and `endReason`
   (`score` or `time`).

No wall-clock time enters the simulation. Given `seed`, the input stream and
the starting map, the state is reproducible. `seed` chooses a map when `start`
does not provide one (`maps[seed % maps.length]`).

Each state snapshot is canonicalized by `snapshotFor(state)` and hashed with
SHA-256. The server sends the hex digest with every `state` message
(`hash`). The e2e check recomputes the digest for every received snapshot and
reports the count of verified ticks. Unit tests replay the same inputs on
independent states and compare hashes.

## 4. Maps

All v0.2.0 maps are 19×13, with a wall border, exactly 4 docks and 3 nodes.
`getMap()` rejects wrong dimensions, wrong dock/node counts, missing docks and
unreachable dock/node pairs.

| Map id | Title | Notes |
| --- | --- | --- |
| `harbor` | Harbor 19×13 | Symmetric side blocks |
| `breakwater` | Breakwater 19×13 | Vertical corridors and center nodes |
| `sandbar` | Sandbar 19×13 | Two large center blocks |

v0.1.0 has one 15×11 map with 2 docks and 3 nodes.

## 5. Bots

`src/shared/bot.js` implements a pure deterministic policy. On each state it
BFS-searches the current map for the nearest active node (or the nearest node
when none are active), or for the player's own dock when carrying. Other
players are treated as blocked tiles when a route exists; if no route exists
with those blocks, it retries without player blocks. Ties are resolved by
player-slot order and a fixed north/south/west/east neighbor order. A bot
pulses when another player is within Manhattan distance 2 and its pulse is
ready. A stunned bot returns `stop`.

Bots can be added to a lobby seat by seat through `addBot`; the server uses the
same policy for them. Disconnected human players are also driven by this
policy after the reconnect grace period. Standalone `tools/bot-client.js`
processes use the policy over a real WebSocket connection for the e2e test.

## 6. Reconnect and takeover

* On `create`/`join`, each human player receives a random 128-bit session token.
* If a human disconnects during a running match, their seat remains, the state
  player is marked `connected: false`, and the disconnect tick is recorded.
* A `resume` with the token within 600 ticks (30 s) restores the same seat,
  sets `connected: true` and resets the input sequence.
* If the grace period expires first, the server marks the player
  `botControlled: true` and the bot policy takes over. A later resume with the
  same token can reclaim the seat (`botControlled: false`).
* Disconnecting in the lobby removes the player immediately. Resume is only
  available while a match is running; `resume` in a lobby or ended room returns
  an error.
* Tokens and rooms are memory-only. A server restart or lost browser storage
  means the seat cannot be resumed.

## 7. Protocol

WebSocket endpoint: `/ws`. All messages are JSON.

Client → server:

| `t` | Fields | Meaning |
| --- | --- | --- |
| `create` | `name` | Create a room and join as slot 1; returns `welcome` |
| `join` | `room`, `name` | Join an open lobby room |
| `ready` | `ready` | Set readiness (lobby only) |
| `start` | `map` (optional) | Start when all seats are ready; map must be in `RULES.maps` |
| `input` | `seq`, `dir`/`action` | Held direction (`north`, `south`, `west`, `east`, `stop`) and/or `action: "pulse"` |
| `addBot` | — | Fill the next free lobby seat with a bot (v0.2.0) |
| `resume` | `token` | Resume a disconnected seat during a running match |

Server → client:

| `t` | Fields |
| --- | --- |
| `welcome` | `version`, `room`, `you`, `token`, `name`, `capacity`, `minPlayers`, `maps`, `status`, `mapId`, `capabilities` |
| `room` | `room`, `status`, `version`, `capacity`, `minPlayers`, `maps`, `mapId`, `players` |
| `state` | `version`, `mapId`, `seed`, `tick`, `status`, `winner`, `endReason`, `scoreCap`, `turnTicks`, `players`, `nodes`, `hash` |
| `event` | `type` plus type-specific fields (`respawn`, `pickup`, `deliver`, `pulse`, `stun`, `end`, `takeover`) |
| `end` | `winner`, `endReason`, `tick` |
| `error` | `code`, `message` |

`input.seq` must be a positive integer. A duplicate or stale sequence is
ignored; an invalid direction/action is rejected without changing state. A
direction is held in the simulation state until changed or `stop` is sent.
`start` requires at least 2 seats and every seat ready; any player may start.

## 8. Client

`public/client.js` is vanilla ES module code. It renders the map, walls, docks,
cores and players on a Canvas 2D surface, interpolates player positions between
20 Hz snapshots, and updates the scoreboard and timer through DOM nodes. The
browser uses a WebSocket to the same origin's `/ws`; it never fetches external
resources. WebAudio oscillators synthesize short tones for pickup, delivery,
pulse, stun and match end; there are no audio files. The token is stored in
`sessionStorage`; on a socket close the client retries the same page and sends
`resume`. A page reload also resumes through the stored token. Inputs are sent
by keyboard events (WASD/arrows, Space for pulse).

## 9. Boundaries

The sample is designed for local/LAN evaluation, not public internet
deployment. There is no TLS, authentication, rate-limiter beyond input
validation, persistence, moderation, account name registry, matchmaking or
anti-cheat service. The match is capped at 180 s and 4 players. The server also
caps memory-resident rooms at 100 by default. These are documented limits, not
hidden assumptions.

## 10. v0.1.0 differences

v0.1.0 implements the same core movement, node, delivery, score and time rules
with 2 players and one 15×11 map. It has no pulse action, no `stunnedUntilTick`
or `pulseReadyAt` fields, no bot fill, no reconnect token/resume and no
takeover. It is the smaller prototype used to show version evolution; the
v0.2.0 tag is the delivered release.
