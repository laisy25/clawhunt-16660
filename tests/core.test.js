import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { RULES, VERSION } from "../src/shared/version.js";
import { MAPS } from "../src/shared/maps.js";
import { getMap, createMatch, snapshotFor, step } from "../src/shared/core.js";

const PLAYERS = [
  { id: "p1", name: "ALPHA", slot: 1, isBot: false },
  { id: "p2", name: "BRAVO", slot: 2, isBot: false },
];

function fresh(seed = 7) {
  return createMatch({ mapId: RULES.maps[0], seed, players: PLAYERS });
}

function hash(state) {
  return createHash("sha256").update(JSON.stringify(snapshotFor(state))).digest("hex");
}

test("v0.1 metadata and maps are valid", () => {
  assert.equal(VERSION, "0.1.0");
  assert.equal(RULES.capacity, 2);
  assert.equal(RULES.pulse, false);
  assert.equal(RULES.reconnect, false);
  assert.equal(RULES.botFill, false);
  assert.deepEqual([...RULES.maps], ["harbor-15"]);
  assert.equal(Object.keys(MAPS).length, 1);
  const map = getMap("harbor-15");
  assert.equal(map.width, 15);
  assert.equal(map.height, 11);
  assert.equal(Object.keys(map.docks).length, 2);
  assert.equal(map.nodes.length, 3);
});

test("createMatch places players on their docks and activates 3 core nodes", () => {
  const state = fresh();
  const map = getMap("harbor-15");
  assert.equal(state.tick, 0);
  assert.equal(state.status, "playing");
  assert.equal(state.winner, null);
  assert.equal(state.players.length, 2);
  for (let index = 0; index < state.players.length; index += 1) {
    const player = state.players[index];
    const dock = map.docks[player.slot];
    assert.equal(player.x, dock.x);
    assert.equal(player.y, dock.y);
    assert.equal(player.carrying, false);
    assert.equal(player.score, 0);
    assert.equal(player.dir, "stop");
  }
  assert.equal(state.nodes.length, 3);
  assert.ok(state.nodes.every((node) => node.active === true && node.respawnAt === null));
  const snapshot = snapshotFor(state);
  assert.equal(snapshot.version, "0.1.0");
  assert.equal(snapshot.scoreCap, RULES.scoreCap);
  assert.equal(snapshot.turnTicks, RULES.turnTicks);
});

test("movement happens only on even ticks and walls stop a player", () => {
  const state = fresh();
  step(state, { p1: { dir: "east" } });
  assert.equal(state.tick, 1);
  assert.equal(state.players[0].x, 1, "odd tick must not move");
  step(state, { p1: { dir: "east" } });
  assert.equal(state.tick, 2);
  assert.equal(state.players[0].x, 2, "even tick moves one tile east");
  const atWall = fresh();
  const map = getMap("harbor-15");
  atWall.players[0].x = map.docks[1].x;
  atWall.players[0].y = map.docks[1].y;
  step(atWall, { p1: { dir: "west" } });
  step(atWall, { p1: { dir: "west" } });
  assert.equal(atWall.players[0].x, map.docks[1].x);
  assert.equal(atWall.players[0].dir, "west");
  assert.equal(atWall.players[0].score, 0);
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
  assert.equal(blocked.players[1].y, 1);

  const race = fresh();
  race.players[0].x = 1;
  race.players[0].y = 1;
  race.players[1].x = 3;
  race.players[1].y = 1;
  step(race, { p1: { dir: "east" }, p2: { dir: "west" } });
  step(race, { p1: { dir: "east" }, p2: { dir: "west" } });
  assert.equal(race.players[0].x, 2);
  assert.equal(race.players[0].y, 1);
  assert.equal(race.players[1].x, 3);
  assert.equal(race.players[1].y, 1);
});

test("pickup, carry and delivery score exactly one point", () => {
  const state = fresh();
  const map = getMap("harbor-15");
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
  const map = getMap("harbor-15");
  const node = map.nodes[0];
  state.players[0].x = node.x;
  state.players[0].y = node.y;
  step(state, {});
  assert.equal(state.nodes[0].active, false);
  for (let i = 0; i < RULES.respawnTicks; i += 1) step(state, {});
  assert.equal(state.nodes[0].active, true);
  assert.equal(state.nodes[0].respawnAt, null);
});

test("reaching the score cap ends the match with a unique winner", () => {
  const state = fresh();
  const map = getMap("harbor-15");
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
  assert.equal(state.players[0].score, state.players[1].score);
});

test("same seed and inputs replay to the same state hashes", () => {
  const scriptedInputs = [];
  for (let i = 0; i < 60; i += 1) {
    if (i % 5 === 0) scriptedInputs.push({ p1: { dir: "east" }, p2: { dir: "west" } });
    else if (i % 5 === 1) scriptedInputs.push({ p1: { dir: "south" }, p2: { dir: "north" } });
    else if (i % 7 === 0) scriptedInputs.push({ p1: { dir: "stop" }, p2: { dir: "stop" } });
    else scriptedInputs.push({});
  }
  const first = fresh(99);
  const second = fresh(99);
  const third = fresh(99);
  for (let i = 0; i < scriptedInputs.length; i += 1) {
    step(first, scriptedInputs[i]);
    step(second, scriptedInputs[i]);
    const otherInput = i === 59 ? { p1: { dir: "west" } } : scriptedInputs[i];
    step(third, otherInput);
    if (i % 10 === 0) {
      assert.equal(hash(first), hash(second));
      assert.equal(JSON.stringify(snapshotFor(first)), JSON.stringify(snapshotFor(second)));
    }
  }
  assert.equal(hash(first), hash(second));
  assert.notEqual(hash(first), hash(third));
});

test("v0.1 rejects unknown maps and player counts outside 2..2", () => {
  assert.throws(() => getMap("unknown-map"), /Unknown map/);
  assert.throws(() => createMatch({ mapId: "harbor-15", seed: 1, players: [PLAYERS[0]] }), /Not enough players/);
  assert.throws(
    () => createMatch({
      mapId: "harbor-15",
      seed: 1,
      players: [...PLAYERS, { id: "p3", name: "CHARLIE", slot: 3, isBot: false }],
    }),
    /Too many players/,
  );
});

test("v0.1 does not implement pulse actions", () => {
  assert.equal(RULES.pulse, false);
  const state = fresh();
  state.players[0].score = 0;
  state.players[0].x = 2;
  state.players[0].y = 2;
  state.players[1].x = 2;
  state.players[1].y = 3;
  step(state, { p1: { action: "pulse" } });
  assert.equal(state.players[1].score, 0);
  assert.equal(state.players[0].x, 2);
  assert.equal(state.players[0].y, 2);
});
