import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { WebSocket } from "ws";
import { startGameServer } from "../src/server/server.js";
import { snapshotFor } from "../src/shared/core.js";

function openClient(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
    const client = { ws, messages: [], waiters: [] };
    ws.on("message", (data) => {
      let message;
      try {
        message = JSON.parse(data.toString("utf8"));
      } catch (error) {
        return;
      }
      for (let i = 0; i < client.waiters.length; i += 1) {
        const waiter = client.waiters[i];
        if (waiter.predicate(message)) {
          client.waiters.splice(i, 1);
          clearTimeout(waiter.timer);
          waiter.resolve(message);
          return;
        }
      }
      client.messages.push(message);
    });
    ws.on("open", () => resolve(client));
    ws.on("error", (error) => reject(error));
  });
}

function waitFor(client, predicate, timeoutMs = 2500) {
  const index = client.messages.findIndex(predicate);
  if (index >= 0) return Promise.resolve(client.messages.splice(index, 1)[0]);
  return new Promise((resolve, reject) => {
    const waiter = {
      predicate,
      resolve,
      timer: setTimeout(() => {
        const current = client.waiters.indexOf(waiter);
        if (current >= 0) client.waiters.splice(current, 1);
        reject(new Error("Timed out waiting for message"));
      }, timeoutMs),
    };
    client.waiters.push(waiter);
  });
}

function drain(client) {
  client.messages.length = 0;
}

function send(client, message) {
  client.ws.send(JSON.stringify(message));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(fn, label, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await delay(5);
  }
  throw new Error("Timed out waiting for " + label);
}

async function waitPending(server, roomCode, playerId, direction) {
  await waitUntil(() => {
    const room = server.rooms.get(roomCode);
    const player = room && room.players.get(playerId);
    return player && player.pending && player.pending.dir === direction;
  }, "pending input for " + playerId);
}

async function closeClient(client) {
  if (!client || !client.ws) return;
  await new Promise((resolve) => {
    if (client.ws.readyState === WebSocket.CLOSED) {
      resolve();
      return;
    }
    client.ws.once("close", resolve);
    try {
      client.ws.close();
    } catch (error) {
      resolve();
    }
    setTimeout(resolve, 500);
  });
}

async function withServer(t) {
  const server = await startGameServer({ port: 0, autoTick: false, quiet: true });
  t.after(async () => {
    await server.close();
  });
  return { server, port: server.httpServer.address().port };
}

test("two clients create, join, ready and start; inputs are authoritative", async (t) => {
  const { server, port } = await withServer(t);
  const first = await openClient(port);
  const second = await openClient(port);
  t.after(async () => {
    await closeClient(first);
    await closeClient(second);
  });

  send(first, { t: "create", name: "ALPHA" });
  const welcome1 = await waitFor(first, (message) => message.t === "welcome");
  assert.equal(welcome1.version, "0.1.0");
  assert.equal(welcome1.you, "p1");
  assert.equal(welcome1.token, null);
  assert.equal(welcome1.capacity, 2);
  assert.equal(welcome1.capabilities.pulse, false);
  const room1 = await waitFor(first, (message) => message.t === "room");
  assert.equal(room1.status, "lobby");
  assert.equal(room1.players.length, 1);
  const roomCode = welcome1.room;

  send(second, { t: "join", room: roomCode, name: "BRAVO" });
  const welcome2 = await waitFor(second, (message) => message.t === "welcome");
  assert.equal(welcome2.you, "p2");
  await waitFor(first, (message) => message.t === "room" && message.players.length === 2);
  await waitFor(second, (message) => message.t === "room" && message.players.length === 2);

  send(first, { t: "ready", ready: true });
  await waitFor(first, (message) => message.t === "room" && message.players.some((player) => player.id === "p1" && player.ready));
  drain(first);
  send(first, { t: "start" });
  const notReady = await waitFor(first, (message) => message.t === "error");
  assert.equal(notReady.code, "NOT_ALL_READY");

  send(second, { t: "ready", ready: true });
  await waitFor(second, (message) => message.t === "room" && message.players.every((player) => player.ready));
  await waitFor(first, (message) => message.t === "room" && message.players.every((player) => player.ready));

  drain(first);
  send(first, { t: "start" });
  const startRoom = await waitFor(first, (message) => message.t === "room" && message.status === "playing");
  assert.equal(startRoom.mapId, "harbor-15");
  const initial = await waitFor(first, (message) => message.t === "state" && message.tick === 0);
  assert.equal(initial.players.length, 2);
  assert.equal(initial.mapId, "harbor-15");
  const expectedHash = createHash("sha256").update(JSON.stringify(snapshotFor(initial))).digest("hex");
  assert.equal(initial.hash, expectedHash);

  send(first, { t: "input", seq: 1, dir: "east" });
  await waitPending(server, roomCode, "p1", "east");
  server.tickAll();
  const tick1 = await waitFor(first, (message) => message.t === "state" && message.tick === 1);
  assert.equal(tick1.players.find((player) => player.id === "p1").x, 1);
  server.tickAll();
  const tick2 = await waitFor(first, (message) => message.t === "state" && message.tick === 2);
  assert.equal(tick2.players.find((player) => player.id === "p1").x, 2);

  const duplicatesBefore = server.rooms.get(roomCode).stats.duplicateInputs;
  send(first, { t: "input", seq: 1, dir: "west" });
  await waitUntil(() => server.rooms.get(roomCode).stats.duplicateInputs === duplicatesBefore + 1, "duplicate input count");
  server.tickAll();
  await waitFor(first, (message) => message.t === "state" && message.tick === 3);
  server.tickAll();
  const tick4 = await waitFor(first, (message) => message.t === "state" && message.tick === 4);
  assert.equal(
    tick4.players.find((player) => player.id === "p1").x,
    3,
    "a duplicate seq must not replace the held direction",
  );

  send(first, { t: "input", seq: 2, dir: "diagonal" });
  const badDir = await waitFor(first, (message) => message.t === "error");
  assert.equal(badDir.code, "BAD_DIR");
  assert.equal(server.rooms.get(roomCode).stats.invalidInputs, 1);

  send(first, { t: "input", seq: 3, action: "pulse" });
  const badAction = await waitFor(first, (message) => message.t === "error");
  assert.equal(badAction.code, "UNSUPPORTED");

  send(first, { t: "resume", token: "any-token" });
  const unsupported = await waitFor(first, (message) => message.t === "error");
  assert.equal(unsupported.code, "UNSUPPORTED");

  send(first, { t: "addBot" });
  const unsupportedBot = await waitFor(first, (message) => message.t === "error");
  assert.equal(unsupportedBot.code, "UNSUPPORTED");
});

test("room capacity, lobby departure and disconnect state are v0.1-safe", async (t) => {
  const { server, port } = await withServer(t);
  const first = await openClient(port);
  const second = await openClient(port);
  const third = await openClient(port);
  t.after(async () => {
    await closeClient(first);
    await closeClient(second);
    await closeClient(third);
  });

  send(first, { t: "create", name: "ALPHA" });
  const welcome1 = await waitFor(first, (message) => message.t === "welcome");
  await waitFor(first, (message) => message.t === "room");
  send(second, { t: "join", room: welcome1.room, name: "BRAVO" });
  await waitFor(second, (message) => message.t === "welcome");
  await waitFor(second, (message) => message.t === "room" && message.players.length === 2);
  await waitFor(first, (message) => message.t === "room" && message.players.length === 2);

  send(third, { t: "join", room: welcome1.room, name: "CHARLIE" });
  const full = await waitFor(third, (message) => message.t === "error");
  assert.equal(full.code, "ROOM_FULL");

  drain(first);
  drain(third);
  await closeClient(second);
  await waitFor(first, (message) => message.t === "room" && message.players.length === 1);
  send(third, { t: "join", room: welcome1.room, name: "CHARLIE" });
  const welcome3 = await waitFor(third, (message) => message.t === "welcome");
  assert.equal(welcome3.you, "p2");
  await waitFor(third, (message) => message.t === "room" && message.players.length === 2);
  await waitFor(first, (message) => message.t === "room" && message.players.length === 2);

  send(first, { t: "ready", ready: true });
  send(third, { t: "ready", ready: true });
  await waitFor(first, (message) => message.t === "room" && message.players.every((player) => player.ready));
  await waitFor(third, (message) => message.t === "room" && message.players.every((player) => player.ready));

  drain(first);
  send(first, { t: "start" });
  await waitFor(first, (message) => message.t === "room" && message.status === "playing");
  await waitFor(first, (message) => message.t === "state" && message.tick === 0);
  await closeClient(third);
  await waitUntil(() => {
    const room = server.rooms.get(welcome1.room);
    const player = room && room.players.get("p2");
    return player && player.connected === false;
  }, "disconnecting player");
  server.tickAll();
  const state = await waitFor(first, (message) => message.t === "state" && message.tick === 1);
  assert.equal(state.players.find((player) => player.id === "p2").connected, false);
});
