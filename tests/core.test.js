import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { RULES, VERSION } from "../src/shared/version.js";
import { MAPS } from "../src/shared/maps.js";
import { getMap, createMatch, snapshotFor, step } from "../src/shared/core.js";

const PLAYERS = [
  { id: "p1", name: "ALPHA", slot: 1, isBot: false },
  { id: "p2", name: "BRAVO", slot: 2, isBot: false },
  { id: "p3", name: "CHARLIE", slot: 3, isBot: false },
  { id: "p4", name: "DELTA", slot: 4, isBot: false },
];

function fresh(options = {}) {
  const count = options.count || 2;
  return createMatch({
    mapId: options.map || RULES.maps[0],
    seed: options.seed || 7,
    players: PLAYERS.slice(0, count),
  });
}

function hash(state) {
  return createHash("sha256").update(JSON.stringify(snapshotFor(state))).digest("hex");
}

test("v0.2 metadata and all three maps are valid", () => {
  assert.equal(VERSION, "0.2.0");
  assert.equal(RULES.capacity, 4);
  assert.equal(RULES.minPlayers, 2);
  assert.equal(RULES.pulse, true);
  assert.equal(RULES.reconnect, true);
  assert.equal(RULES.botFill, true);
  assert.deepEqual([...RULES.maps], ["harbor", "breakwater", "sandbar"]);
  assert.equal(Object.keys(MAPS).length, 3);
  for (const id of RULES.maps) {
    const map = getMap(id);
    assert.equal(map.width, 19);
    assert.equal(map.height, 13);
    assert.equal(Object.keys(map.docks).length, 4);
    assert.equal(map.nodes.length, 3);
  }
});

test("createMatch supports 2 and 4 players with pulse fields initialised", () => {
  for (const count of [2, 4]) {
    const state = fresh({ count });
    const map = getMap(RULES.maps[0]);
    assert.equal(state.tick, 0);
    assert.equal(state.status, "playing");
    assert.equal(state.players.length, count);
    for (const player of state.players) {
      const dock = map.docks[player.slot];
      assert.equal(player.x, dock.x);
      assert.equal(player.y, dock.y);
      assert.equal(player.carrying, false);
      assert.equal(player.score, 0);
      assert.equal(player.dir, "stop");
      assert.equal(player.stunnedUntilTick, 0);
      assert.equal(player.pulseReadyAt, 0);
    }
    assert.equal(state.nodes.length, 3);
    assert.ok(state.nodes.every((node) => node.active === true && node.respawnAt === null));
    const snapshot = snapshotFor(state);
    assert.equal(snapshot.version, "0.2.0");
    assert.equal(snapshot.players.length, count);
    assert.equal(snapshot.players[0].stunnedUntilTick, 0);
    assert.equal(snapshot.players[0].pulseReadyAt, 0);
  }
});

test("movement happens only on even ticks and walls stop a player", () => {
  const state = fresh();
  step(state, { p1: { dir: "east" } });
  assert.equal(state.tick, 1);
  assert.equal(state.players[0].x, 1, "odd tick must not move");
  step(state, { p1: { dir: "east" } });
  assert.equal(state.tick, 2);
  assert.equal(state.players[0].x, 2, "even tick moves one tile east");

  const wall = fresh();
  step(wall, { p1: { dir: "west" } });
  step(wall, { p1: { dir: "west" } });
  assert.equal(wall.players[0].x, 1);
  assert.equal(wall.players[0].dir, "west");
});

test("players cannot share a tile; the first slot wins a same-target race", () => {
  const blocked = fresh();
  blocked.players[0].x = 1;
  blocked.players[0].y = 1;
  blocked.players[1].x = 2;
  blocked.players[1].y = 1;
  step(blocked, { p1: { dir: "east" }, p2: { dir: "stop" } });
  step(blocked, { p1: { dir: "east" }, p2: { dir: "stop" } });
  assert.equal(blocked.players[0].x, 1);
  assert.equal(blocked.players[0].y, 1);
  assert.equal(blocked.players[1].x, 2);

  const race = fresh();
  race.players[0].x = 1;
  race.players[0].y = 1;
  race.players[1].x = 3;
  race.players[1].y = 1;
  step(race, { p1: { dir: "east" }, p2: { dir: "west" } });
  step(race, { p1: { dir: "east" }, p2: { dir: "west" } });
  assert.equal(race.players[0].x, 2);
  assert.equal(race.players[1].x, 3);
});

test("pickup, carry and delivery score exactly one point", () => {
  const state = fresh();
  const map = getMap("harbor");
  const node = map.nodes[0];
  const dock = map.docks[1];
  state.players[0].x = node.x;
  state.players[0].y = node.y;
  step(state, {});
  assert.equal(state.players[0].carrying, true);
  assert.equal(state.nodes[0].active, false);
  assert.equal(state.nodes[0].respawnAt, state.tick + RULES.respawnTicks);
  step(state, {});
  assert.equal(state.players[0].carrying, true, "a carrying player does not pick a second core");
  state.players[0].x = dock.x;
  state.players[0].y = dock.y;
  const events = step(state, {});
  assert.equal(state.players[0].carrying, false);
  assert.equal(state.players[0].score, 1);
  assert.ok(events.some((event) => event.type === "deliver"));
});

test("a core node respawns after its timer", () => {
  const state = fresh();
  const map = getMap("harbor");
  const node = map.nodes[0];
  state.players[0].x = node.x;
  state.players[0].y = node.y;
  step(state, {});
  for (let i = 0; i < RULES.respawnTicks; i += 1) step(state, {});
  assert.equal(state.nodes[0].active, true);
  assert.equal(state.nodes[0].respawnAt, null);
});

test("reaching the score cap ends the match with a unique winner", () => {
  const state = fresh();
  const map = getMap("harbor");
  state.players[0].score = RULES.scoreCap - 1;
  state.players[0].carrying = true;
  state.players[0].x = map.docks[1].x;
  state.players[0].y = map.docks[1].y;
  const events = step(state, {});
  assert.equal(state.players[0].score, RULES.scoreCap);
  assert.equal(state.status, "ended");
  assert.equal(state.endReason, "score");
  assert.equal(state.winner, "p1");
  assert.ok(events.some((event) => event.type === "end"));
});

test("the 180 second limit ends the match; equal scores are a draw", () => {
  const state = fresh();
  for (let i = 0; i < RULES.turnTicks; i += 1) step(state, {});
  assert.equal(state.tick, RULES.turnTicks);
  assert.equal(state.status, "ended");
  assert.equal(state.endReason, "time");
  assert.equal(state.winner, "draw");
});

test("pulse stuns opponents within radius 2 and enforces the 120-tick cooldown", () => {
  const state = fresh();
  state.players[0].x = 8;
  state.players[0].y = 4;
  state.players[1].x = 10;
  state.players[1].y = 4;
  let events = step(state, { p1: { action: "pulse" }, p2: { dir: "east" } });
  assert.equal(state.tick, 1);
  assert.equal(state.players[0].pulseReadyAt, 1 + RULES.pulseCooldownTicks);
  assert.equal(state.players[1].stunnedUntilTick, 1 + RULES.pulseStunTicks);
  assert.ok(events.some((event) => event.type === "pulse" && event.player === "p1"));
  assert.ok(events.some((event) => event.type === "stun" && event.player === "p2"));

  step(state, { p2: { dir: "east" } });
  assert.equal(state.tick, 2);
  assert.equal(state.players[1].x, 10, "a stunned player cannot move");
  for (let i = 0; i < 19; i += 1) step(state, { p2: { dir: "east" } });
  assert.equal(state.tick, 21);
  assert.equal(state.players[1].x, 10);
  step(state, { p2: { dir: "east" } });
  assert.equal(state.tick, 22);
  assert.equal(state.players[1].x, 11, "the stun ends after 20 ticks and movement resumes");

  const beforeCooldown = state.players[0].pulseReadyAt;
  events = step(state, { p1: { action: "pulse" } });
  assert.equal(state.players[0].pulseReadyAt, beforeCooldown, "pulse is on cooldown");
  assert.ok(!events.some((event) => event.type === "pulse"));

  const stepsTo120 = 120 - state.tick;
  for (let i = 0; i < stepsTo120; i += 1) step(state, {});
  assert.equal(state.tick, 120);
  events = step(state, { p1: { action: "pulse" } });
  assert.equal(state.tick, 121);
  assert.equal(state.players[0].pulseReadyAt, 121 + RULES.pulseCooldownTicks);
  assert.ok(events.some((event) => event.type === "pulse"));
});

test("pulse radius is 2 and a stunned player cannot pulse", () => {
  const far = fresh();
  far.players[0].x = 8;
  far.players[0].y = 4;
  far.players[1].x = 11;
  far.players[1].y = 4;
  step(far, { p1: { action: "pulse" } });
  assert.equal(far.players[1].stunnedUntilTick, 0, "distance 3 is outside the pulse radius");

  const stunned = fresh();
  stunned.tick = 4;
  stunned.players[1].stunnedUntilTick = 10;
  step(stunned, { p2: { action: "pulse" } });
  assert.equal(stunned.tick, 5);
  assert.equal(stunned.players[1].pulseReadyAt, 0, "a stunned player cannot pulse");
});

test("pulse can hit multiple opponents in a 4-player match", () => {
  const state = fresh({ count: 4 });
  state.players[0].x = 8;
  state.players[0].y = 4;
  state.players[1].x = 9;
  state.players[1].y = 4;
  state.players[2].x = 10;
  state.players[2].y = 4;
  state.players[3].x = 12;
  state.players[3].y = 4;
  step(state, { p1: { action: "pulse" } });
  assert.equal(state.players[1].stunnedUntilTick, 21);
  assert.equal(state.players[2].stunnedUntilTick, 21);
  assert.equal(state.players[3].stunnedUntilTick, 0);
});

test("same seed and inputs replay to the same state hashes", () => {
  const scriptedInputs = [];
  for (let i = 0; i < 60; i += 1) {
    if (i % 5 === 0) scriptedInputs.push({ p1: { dir: "east" }, p2: { dir: "west" } });
    else if (i % 5 === 1) scriptedInputs.push({ p1: { dir: "south" }, p2: { dir: "north" } });
    else if (i % 7 === 0) scriptedInputs.push({ p1: { dir: "stop" }, p2: { dir: "stop" } });
    else scriptedInputs.push({});
  }
  const first = fresh({ seed: 99 });
  const second = fresh({ seed: 99 });
  const third = fresh({ seed: 99 });
  for (let i = 0; i < scriptedInputs.length; i += 1) {
    step(first, scriptedInputs[i]);
    step(second, scriptedInputs[i]);
    const otherInput = i === 59 ? { p1: { dir: "north" } } : scriptedInputs[i];
    step(third, otherInput);
    if (i % 10 === 0) {
      assert.equal(hash(first), hash(second));
      assert.equal(JSON.stringify(snapshotFor(first)), JSON.stringify(snapshotFor(second)));
    }
  }
  assert.equal(hash(first), hash(second));
  assert.notEqual(hash(first), hash(third));
});

test("v0.2 rejects unknown maps and player counts outside 2..4", () => {
  assert.throws(() => getMap("unknown-map"), /Unknown map/);
  assert.throws(() => createMatch({ mapId: "harbor", seed: 1, players: [PLAYERS[0]] }), /Not enough players/);
  assert.throws(
    () => createMatch({ mapId: "harbor", seed: 1, players: [...PLAYERS, { id: "p5", name: "ECHO", slot: 5, isBot: false }] }),
    /Too many players/,
  );
});
