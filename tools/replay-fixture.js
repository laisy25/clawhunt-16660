#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createMatch, snapshotFor, step } from "../src/shared/core.js";
import { chooseBotInput } from "../src/shared/bot.js";
import { VERSION } from "../src/shared/version.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "evidence", "replay-v" + VERSION + ".json");
const PLAYER_SEEDS = [
  { id: "p1", name: "ALPHA", slot: 1, isBot: true },
  { id: "p2", name: "BRAVO", slot: 2, isBot: true },
  { id: "p3", name: "CHARLIE", slot: 3, isBot: true },
  { id: "p4", name: "DELTA", slot: 4, isBot: true },
];

function hashState(state) {
  return createHash("sha256").update(JSON.stringify(snapshotFor(state))).digest("hex");
}

function simulate(mapId, seed, playerCount) {
  const players = PLAYER_SEEDS.slice(0, playerCount).map((player) => ({ ...player }));
  const state = createMatch({ mapId, seed, players });
  const ticks = [];
  while (state.status === "playing") {
    const inputs = {};
    for (const player of state.players) {
      const input = chooseBotInput(state, player.id);
      if (input.dir !== undefined || input.action !== undefined) inputs[player.id] = input;
    }
    step(state, inputs);
    ticks.push({ tick: state.tick, inputs, hash: hashState(state) });
    if (state.tick > 4000) throw new Error("replay simulation did not end");
  }
  return {
    schema: "tidemark.replay/1",
    version: VERSION,
    mapId,
    seed,
    playerCount,
    players: players.map((player) => ({ ...player })),
    ticks,
    result: {
      winner: state.winner,
      endReason: state.endReason,
      scores: state.players.map((player) => ({ id: player.id, name: player.name, score: player.score })),
    },
  };
}

function verify(replay) {
  if (replay.schema !== "tidemark.replay/1") throw new Error("unexpected replay schema");
  const state = createMatch({ mapId: replay.mapId, seed: replay.seed, players: replay.players });
  for (const entry of replay.ticks) {
    step(state, entry.inputs);
    if (state.tick !== entry.tick) throw new Error("replay tick mismatch at " + entry.tick);
    const actual = hashState(state);
    if (actual !== entry.hash) throw new Error("replay hash mismatch at tick " + entry.tick);
  }
  if (state.status !== "ended") throw new Error("replay did not end in an ended state");
  if (state.winner !== replay.result.winner || state.endReason !== replay.result.endReason) {
    throw new Error("replay result mismatch");
  }
  const scores = state.players.map((player) => ({ id: player.id, name: player.name, score: player.score }));
  if (JSON.stringify(scores) !== JSON.stringify(replay.result.scores)) throw new Error("replay score mismatch");
  return replay.ticks.length;
}

const replay = {
  schema: "tidemark.replay-fixture/1",
  version: VERSION,
  note: "Deterministic engine replay fixtures; these are test evidence, not a playthrough-trajectory deliverable.",
  matches: [
    simulate("harbor", 11, 2),
    simulate("sandbar", 32, 4),
  ],
};

for (const match of replay.matches) verify(match);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(replay, null, 2) + "\n", "utf8");
console.log(
  "replay OK: " +
    replay.matches.map((match) => match.playerCount + "p/" + match.ticks.length + " ticks").join(", ") +
    " -> " +
    path.relative(ROOT, OUT),
);
