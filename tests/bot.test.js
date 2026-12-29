import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, step } from "../src/shared/core.js";
import { chooseBotInput } from "../src/shared/bot.js";

const PLAYERS = [
  { id: "p1", name: "ALPHA", slot: 1, isBot: true },
  { id: "p2", name: "BRAVO", slot: 2, isBot: true },
  { id: "p3", name: "CHARLIE", slot: 3, isBot: true },
  { id: "p4", name: "DELTA", slot: 4, isBot: true },
];

function runBots(state, maxTicks) {
  for (let i = 0; i < maxTicks && state.status === "playing"; i += 1) {
    const inputs = {};
    for (const player of state.players) inputs[player.id] = chooseBotInput(state, player.id);
    step(state, inputs);
  }
  return state;
}

test("bot input is deterministic and a single bot delivers five cores", () => {
  const state = createMatch({ mapId: "harbor", seed: 11, players: PLAYERS.slice(0, 2) });
  const first = chooseBotInput(state, "p1");
  const second = chooseBotInput(state, "p1");
  assert.deepEqual(first, second);
  assert.notEqual(first.dir, "stop");

  for (let i = 0; i < 3600 && state.status === "playing"; i += 1) {
    step(state, { p1: chooseBotInput(state, "p1") });
  }
  assert.equal(state.status, "ended");
  assert.equal(state.endReason, "score");
  assert.equal(state.winner, "p1");
  assert.equal(state.players[0].score, 5);
});

test("a stunned bot stops and an opponent in range triggers pulse", () => {
  const stunned = createMatch({ mapId: "harbor", seed: 12, players: PLAYERS.slice(0, 2) });
  stunned.tick = 5;
  stunned.players[0].stunnedUntilTick = 15;
  assert.deepEqual(chooseBotInput(stunned, "p1"), { dir: "stop" });

  const pulsing = createMatch({ mapId: "harbor", seed: 13, players: PLAYERS.slice(0, 2) });
  pulsing.tick = 5;
  pulsing.players[0].x = 8;
  pulsing.players[0].y = 4;
  pulsing.players[1].x = 9;
  pulsing.players[1].y = 4;
  const input = chooseBotInput(pulsing, "p1");
  assert.equal(input.action, "pulse");
});

test("a bot carrying a core returns to its own dock", () => {
  const state = createMatch({ mapId: "breakwater", seed: 21, players: PLAYERS.slice(0, 2) });
  state.players[0].x = 8;
  state.players[0].y = 6;
  state.players[0].carrying = true;
  assert.notEqual(chooseBotInput(state, "p1").dir, "stop");
  const dock = { x: 1, y: 1 };
  state.players[0].x = dock.x;
  state.players[0].y = dock.y;
  const events = step(state, { p1: chooseBotInput(state, "p1") });
  assert.equal(state.players[0].carrying, false);
  assert.equal(state.players[0].score, 1);
  assert.ok(events.some((event) => event.type === "deliver"));
});

test("two and four deterministic bots finish matches without stalling", () => {
  const duel = runBots(createMatch({ mapId: "sandbar", seed: 31, players: PLAYERS.slice(0, 2) }), 3600);
  assert.equal(duel.status, "ended");
  assert.ok(duel.endReason === "score" || duel.endReason === "time");
  assert.ok(duel.winner !== null);

  const four = runBots(createMatch({ mapId: "harbor", seed: 32, players: PLAYERS.slice(0, 4) }), 3600);
  assert.equal(four.status, "ended");
  assert.ok(four.endReason === "score" || four.endReason === "time");
  assert.ok(four.winner !== null);
  assert.equal(four.players.length, 4);
});
