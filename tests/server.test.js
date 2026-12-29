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

function waitFor(client, predicate, timeoutMs = 3000) {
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

async function waitUntil(fn, label, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await delay(5);
  }
  throw new Error("Timed out waiting for " + label);
}

async function waitPending(server, roomCode, playerId, predicate, label) {
  await waitUntil(() => {
    const room = server.rooms.get(roomCode);
    const player = room && room.players.get(playerId);
    return Boolean(player && predicate(player));
  }, label);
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

async function withServer(t, options = {}) {
  const server = await startGameServer({ port: 0, autoTick: false, quiet: true, ...options });
  t.after(async () => {
    await server.close();
  });
  return { server, port: server.httpServer.address().port };
}

test("four seats, bot fill, map selection, pulse input and duplicate-seq handling", async (t) => {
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
  assert.equal(welcome1.version, "0.2.0");
  assert.equal(welcome1.you, "p1");
  assert.equal(welcome1.capacity, 4);
  assert.equal(welcome1.capabilities.pulse, true);
  assert.equal(welcome1.capabilities.reconnect, true);
  assert.equal(welcome1.capabilities.botFill, true);
  assert.equal(typeof welcome1.token, "string");
  assert.equal(welcome1.token.length, 32);
  const roomCode = welcome1.room;
  await waitFor(first, (message) => message.t === "room");

  send(second, { t: "join", room: roomCode, name: "BRAVO" });
  await waitFor(second, (message) => message.t === "welcome");
  send(third, { t: "join", room: roomCode, name: "CHARLIE" });
  await waitFor(third, (message) => message.t === "welcome");
  await waitFor(first, (message) => message.t === "room" && message.players.length === 3);
  await waitFor(second, (message) => message.t === "room" && message.players.length === 3);
  await waitFor(third, (message) => message.t === "room" && message.players.length === 3);

  drain(first);
  send(first, { t: "addBot" });
  const withBot = await waitFor(first, (message) => message.t === "room" && message.players.length === 4);
  assert.equal(withBot.players.filter((player) => player.isBot).length, 1);
  assert.ok(withBot.players.find((player) => player.isBot).ready);
  send(first, { t: "addBot" });
  const full = await waitFor(first, (message) => message.t === "error");
  assert.equal(full.code, "ROOM_FULL");

  send(first, { t: "ready", ready: true });
  send(second, { t: "ready", ready: true });
  send(third, { t: "ready", ready: true });
  await waitFor(first, (message) => message.t === "room" && message.players.every((player) => player.ready));
  await waitFor(second, (message) => message.t === "room" && message.players.every((player) => player.ready));
  await waitFor(third, (message) => message.t === "room" && message.players.every((player) => player.ready));

  drain(first);
  send(first, { t: "start", map: "not-a-map" });
  const badMap = await waitFor(first, (message) => message.t === "error");
  assert.equal(badMap.code, "BAD_MAP");

  send(first, { t: "start", map: "breakwater" });
  const startRoom = await waitFor(first, (message) => message.t === "room" && message.status === "playing");
  assert.equal(startRoom.mapId, "breakwater");
  const initial = await waitFor(first, (message) => message.t === "state" && message.tick === 0);
  assert.equal(initial.players.length, 4);
  assert.equal(initial.mapId, "breakwater");
  assert.equal(
    initial.hash,
    createHash("sha256").update(JSON.stringify(snapshotFor(initial))).digest("hex"),
  );

  drain(first);
  send(first, { t: "input", seq: 1, action: "pulse" });
  await waitPending(server, roomCode, "p1", (player) => player.pending.action === "pulse", "pending pulse");
  server.tickAll();
  const tick1 = await waitFor(first, (message) => message.t === "state" && message.tick === 1);
  assert.equal(tick1.players.find((player) => player.id === "p1").pulseReadyAt, 121);

  drain(first);
  send(first, { t: "input", seq: 2, dir: "east" });
  await waitPending(server, roomCode, "p1", (player) => player.pending.dir === "east", "pending east");
  server.tickAll();
  const tick2 = await waitFor(first, (message) => message.t === "state" && message.tick === 2);
  assert.equal(tick2.players.find((player) => player.id === "p1").x, 2);

  const duplicatesBefore = server.rooms.get(roomCode).stats.duplicateInputs;
  send(first, { t: "input", seq: 2, dir: "west" });
  await waitUntil(
    () => server.rooms.get(roomCode).stats.duplicateInputs === duplicatesBefore + 1,
    "duplicate input count",
  );
  server.tickAll();
  await waitFor(first, (message) => message.t === "state" && message.tick === 3);
  server.tickAll();
  const tick4 = await waitFor(first, (message) => message.t === "state" && message.tick === 4);
  assert.equal(
    tick4.players.find((player) => player.id === "p1").x,
    3,
    "a duplicate seq must not replace the held direction",
  );

  send(first, { t: "input", seq: 3, dir: "diagonal" });
  const badDir = await waitFor(first, (message) => message.t === "error");
  assert.equal(badDir.code, "BAD_DIR");
  assert.equal(server.rooms.get(roomCode).stats.invalidInputs, 1);

  send(first, { t: "input", seq: 4, action: "dash" });
  const badAction = await waitFor(first, (message) => message.t === "error");
  assert.equal(badAction.code, "BAD_ACTION");
  assert.equal(server.rooms.get(roomCode).stats.invalidInputs, 2);

  send(first, { t: "addBot" });
  const notLobby = await waitFor(first, (message) => message.t === "error");
  assert.equal(notLobby.code, "NOT_IN_LOBBY");

  send(first, { t: "resume", token: "not-a-token" });
  const badResume = await waitFor(first, (message) => message.t === "error");
  assert.equal(badResume.code, "ALREADY_IN_ROOM");
});

test("four-seat capacity and lobby departure keep room membership consistent", async (t) => {
  const { server, port } = await withServer(t);
  const clients = [];
  for (let i = 0; i < 5; i += 1) clients.push(await openClient(port));
  t.after(async () => {
    for (const client of clients) await closeClient(client);
  });

  send(clients[0], { t: "create", name: "ALPHA" });
  const welcome = await waitFor(clients[0], (message) => message.t === "welcome");
  for (let i = 1; i < 4; i += 1) {
    send(clients[i], { t: "join", room: welcome.room, name: "PLAYER-" + (i + 1) });
    await waitFor(clients[i], (message) => message.t === "welcome");
  }
  await waitFor(clients[0], (message) => message.t === "room" && message.players.length === 4);
  send(clients[4], { t: "join", room: welcome.room, name: "ECHO" });
  const full = await waitFor(clients[4], (message) => message.t === "error");
  assert.equal(full.code, "ROOM_FULL");

  drain(clients[0]);
  await closeClient(clients[1]);
  await waitFor(clients[0], (message) => message.t === "room" && message.players.length === 3);
  send(clients[4], { t: "join", room: welcome.room, name: "ECHO" });
  const welcome5 = await waitFor(clients[4], (message) => message.t === "welcome");
  assert.ok(welcome5.you.startsWith("p"));
  await waitFor(clients[0], (message) => message.t === "room" && message.players.length === 4);

  drain(clients[4]);
  send(clients[4], { t: "resume", token: welcome.token });
  const lobbyResume = await waitFor(clients[4], (message) => message.t === "error");
  assert.equal(lobbyResume.code, "ALREADY_IN_ROOM");
});

test("a player may reconnect within the grace window; a bot takes over after it", async (t) => {
  const { server, port } = await withServer(t, { disconnectGraceTicks: 3 });
  const first = await openClient(port);
  const second = await openClient(port);
  t.after(async () => {
    await closeClient(first);
    await closeClient(second);
  });

  send(first, { t: "create", name: "ALPHA" });
  const welcome1 = await waitFor(first, (message) => message.t === "welcome");
  const token = welcome1.token;
  send(second, { t: "join", room: welcome1.room, name: "BRAVO" });
  await waitFor(second, (message) => message.t === "welcome");
  send(first, { t: "ready", ready: true });
  send(second, { t: "ready", ready: true });
  await waitFor(first, (message) => message.t === "room" && message.players.every((player) => player.ready));
  send(first, { t: "start", map: "harbor" });
  await waitFor(first, (message) => message.t === "room" && message.status === "playing");
  await waitFor(first, (message) => message.t === "state" && message.tick === 0);

  await closeClient(first);
  await waitUntil(() => {
    const room = server.rooms.get(welcome1.room);
    const player = room && room.players.get("p1");
    return player && player.connected === false;
  }, "first player disconnect");

  const firstReconnect = await openClient(port);
  t.after(async () => {
    await closeClient(firstReconnect);
  });
  send(firstReconnect, { t: "resume", token });
  const resumedWelcome = await waitFor(firstReconnect, (message) => message.t === "welcome");
  assert.equal(resumedWelcome.you, "p1");
  const resumedState = await waitFor(firstReconnect, (message) => message.t === "state");
  assert.equal(resumedState.players.find((player) => player.id === "p1").connected, true);
  assert.equal(resumedState.players.find((player) => player.id === "p1").botControlled, false);

  await closeClient(firstReconnect);
  await waitUntil(() => {
    const room = server.rooms.get(welcome1.room);
    const player = room && room.players.get("p1");
    return player && player.connected === false;
  }, "second player disconnect");

  for (let i = 0; i < 12; i += 1) {
    server.tickAll();
    const room = server.rooms.get(welcome1.room);
    const statePlayer = room && room.match && room.match.players.find((player) => player.id === "p1");
    if (statePlayer && statePlayer.botControlled) break;
  }
  const room = server.rooms.get(welcome1.room);
  const statePlayer = room.match.players.find((player) => player.id === "p1");
  assert.equal(statePlayer.botControlled, true);
  assert.equal(room.stats.botTakeovers, 1);
  const takeover = await waitFor(second, (message) => message.t === "event" && message.type === "takeover");
  assert.equal(takeover.player, "p1");

  const secondReconnect = await openClient(port);
  t.after(async () => {
    await closeClient(secondReconnect);
  });
  send(secondReconnect, { t: "resume", token });
  const reclaimWelcome = await waitFor(secondReconnect, (message) => message.t === "welcome");
  assert.equal(reclaimWelcome.you, "p1");
  const reclaimedState = await waitFor(secondReconnect, (message) => message.t === "state");
  assert.equal(reclaimedState.players.find((player) => player.id === "p1").connected, true);
  assert.equal(reclaimedState.players.find((player) => player.id === "p1").botControlled, false);
});
