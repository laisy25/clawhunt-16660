# TIDEMARK design notes

## v0.1.0 scope

TIDEMARK is an original real-time multiplayer browser game. Version 0.1.0 is a
2-player, 15×11 prototype: players spawn on their docks, pick up cores from
three shared nodes and carry them home. A core returns after 80 ticks (4 s).
The first player to 5 points wins; otherwise the highest score at 180 s wins;
equal scores are a draw.

## Tick model

* The authoritative server steps the pure `step(state, inputs)` function at
  20 Hz (50 ms per tick).
* State is deterministic: tick, held directions, positions and node timers are
  the only inputs. No wall-clock value enters the simulation.
* Players move one tile every two ticks. Movement checks walls and other
  players in slot order; the first player to claim a tile wins it.
* Each client input has a monotonically increasing `seq`. A stale or duplicate
  `seq` is ignored; an invalid direction is rejected. The latest valid
  direction is held until changed.
* Each snapshot includes `hash`, the SHA-256 of the canonical state payload.
  The replay tests apply the same inputs to two independent states and compare
  hashes.

## Protocol

WebSocket endpoint: `/ws`. JSON messages:

* Client → server: `create`, `join`, `ready`, `start`, `input`.
* Server → client: `welcome`, `room`, `state`, `event`, `error`.

`state` contains version, mapId, seed, tick, status, winner, endReason,
scoreCap, turnTicks, players and nodes. `welcome` contains the room code,
player id, room layout metadata, version and capabilities.

## Server and room lifecycle

* `create` allocates a 4-character room code and a random 31-bit seed. The seed
  deterministically selects a map from the version's map list when `start`
  does not specify one.
* A room holds at most `capacity` players. The host is not privileged; any
  player may start once every player is ready and at least `minPlayers` exist.
* Disconnecting from the lobby removes the player. Disconnecting during a
  match marks the player disconnected; v0.1.0 has no reconnect or bot takeover.
* The server is stateless beyond memory, binds to 127.0.0.1 by default, and
  has no database, accounts, billing or cloud services.

## Client

The browser client is vanilla HTML/CSS/ES modules. It renders the map, docks,
cores and players on a Canvas 2D surface, interpolates between snapshots, and
uses WebAudio oscillators for short event tones. There are no external images,
audio files, fonts or network requests.

## Later versions

v0.2.0 will add 2–4 players, three 19×13 maps, the pulse action, bots,
reconnect and evidence tooling. Those changes are described in the v0.2.0
README, CHANGELOG and delivery documents.
