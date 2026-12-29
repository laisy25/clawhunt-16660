import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { VERSION, RULES, VALID_DIRS } from "../shared/version.js";
import { createMatch, step, snapshotFor } from "../shared/core.js";
import { chooseBotInput } from "../shared/bot.js";
import { stateHash } from "./hash.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "../..");
const PUBLIC_DIR = path.join(PROJECT_ROOT, "public");
const SHARED_DIR = path.join(PROJECT_ROOT, "src", "shared");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const VALID_DIR_SET = new Set(VALID_DIRS);

function cleanName(value, fallback) {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 16);
  return cleaned || fallback;
}

function randomRoomCode() {
  let code = "";
  for (let i = 0; i < 4; i += 1) {
    code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
  }
  return code;
}

function sendJson(ws, message) {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(message));
  } catch (error) {
    // A dead socket is cleaned up by its close event.
  }
}

function sendError(ws, code, message) {
  sendJson(ws, { t: "error", code, message });
}

function createStaticHandler() {
  return (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      if (url.pathname === "/healthz") {
        response.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(JSON.stringify({ ok: true, version: VERSION, tickMs: RULES.tickMs }));
        return;
      }
      const pathname = decodeURIComponent(url.pathname);
      let root = PUBLIC_DIR;
      let relativePath = pathname === "/" ? "/index.html" : pathname;
      if (pathname.startsWith("/shared/")) {
        const rest = pathname.slice("/shared".length);
        if (!/^\/[A-Za-z0-9._-]+$/.test(rest)) {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          response.end("Not found");
          return;
        }
        root = SHARED_DIR;
        relativePath = rest;
      }
      const filePath = path.resolve(root, "." + relativePath);
      const relative = path.relative(root, filePath);
      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Forbidden");
        return;
      }
      fs.stat(filePath, (statError, stat) => {
        if (statError || !stat.isFile()) {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          response.end("Not found");
          return;
        }
        const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        response.writeHead(200, {
          "Content-Type": type,
          "Content-Length": stat.size,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        if (request.method === "HEAD") {
          response.end();
          return;
        }
        fs.createReadStream(filePath).pipe(response);
      });
    } catch (error) {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Internal server error");
    }
  };
}

export function createGameServer(options = {}) {
  const settings = {
    host: options.host || "127.0.0.1",
    port: Number.isInteger(options.port) ? options.port : 8080,
    tickIntervalMs: Number.isFinite(options.tickIntervalMs) ? options.tickIntervalMs : RULES.tickMs,
    autoTick: options.autoTick !== false,
    disconnectGraceTicks: Number.isInteger(options.disconnectGraceTicks) ? options.disconnectGraceTicks : RULES.reconnectGraceTicks,
    maxRooms: Number.isInteger(options.maxRooms) ? options.maxRooms : 100,
    quiet: options.quiet === true,
  };

  const rooms = new Map();
  const tokens = new Map();
  let tickTimer = null;

  const httpServer = http.createServer(createStaticHandler());
  const wss = new WebSocketServer({ server: httpServer, path: "/ws", maxPayload: 4096 });

  function log(...args) {
    if (!settings.quiet) console.log(...args);
  }

  function roomPlayers(room) {
    return [...room.players.values()].sort((a, b) => a.slot - b.slot);
  }

  function roomMessage(room) {
    return {
      t: "room",
      room: room.code,
      status: room.status,
      version: VERSION,
      capacity: RULES.capacity,
      minPlayers: RULES.minPlayers,
      maps: [...RULES.maps],
      mapId: room.mapId,
      players: roomPlayers(room).map((player) => ({
        id: player.id,
        slot: player.slot,
        name: player.name,
        ready: player.ready,
        isBot: player.isBot,
        connected: player.connected,
      })),
    };
  }

  function welcomeMessage(room, player) {
    return {
      t: "welcome",
      version: VERSION,
      room: room.code,
      you: player.id,
      token: RULES.reconnect ? player.token : null,
      name: player.name,
      capacity: RULES.capacity,
      minPlayers: RULES.minPlayers,
      maps: [...RULES.maps],
      status: room.status,
      mapId: room.mapId,
      capabilities: {
        pulse: RULES.pulse,
        reconnect: RULES.reconnect,
        botFill: RULES.botFill,
      },
    };
  }

  function broadcast(room, message) {
    for (const player of room.players.values()) {
      if (player.ws) sendJson(player.ws, message);
    }
  }

  function broadcastRoom(room) {
    broadcast(room, roomMessage(room));
  }

  function stateMessage(room) {
    const snapshot = snapshotFor(room.match);
    return { t: "state", ...snapshot, hash: stateHash(snapshot) };
  }

  function broadcastState(room) {
    broadcast(room, stateMessage(room));
  }

  function firstFreeSlot(room) {
    for (let slot = 1; slot <= RULES.capacity; slot += 1) {
      if (!roomPlayers(room).some((player) => player.slot === slot)) return slot;
    }
    return null;
  }

  function addHumanPlayer(room, name) {
    const slot = firstFreeSlot(room);
    if (!slot) return null;
    const id = "p" + slot;
    const player = {
      id,
      slot,
      name: cleanName(name, "P" + slot),
      token: crypto.randomBytes(16).toString("hex"),
      ws: null,
      ready: false,
      isBot: false,
      connected: true,
      disconnectedAtTick: null,
      lastSeq: 0,
      pending: {},
    };
    room.players.set(id, player);
    tokens.set(player.token, { room, playerId: id });
    return player;
  }

  function removeRoom(room) {
    for (const player of room.players.values()) {
      if (player.token) tokens.delete(player.token);
    }
    rooms.delete(room.code);
  }

  function requireRoom(context) {
    if (!context.room || !context.playerId) {
      sendError(context.ws, "NOT_IN_ROOM", "Create or join a room first");
      return null;
    }
    const player = context.room.players.get(context.playerId);
    if (!player) {
      sendError(context.ws, "NOT_IN_ROOM", "Player is not in a room");
      return null;
    }
    return player;
  }

  function startMatch(room, mapId) {
    const players = roomPlayers(room).map((player) => ({
      id: player.id,
      name: player.name,
      slot: player.slot,
      isBot: player.isBot,
    }));
    room.match = createMatch({ mapId, seed: room.seed, players });
    room.status = "playing";
    room.mapId = mapId;
    for (const statePlayer of room.match.players) {
      const roomPlayer = room.players.get(statePlayer.id);
      if (roomPlayer) {
        roomPlayer.pending = {};
        roomPlayer.disconnectedAtTick = null;
        statePlayer.connected = roomPlayer.connected;
        statePlayer.botControlled = roomPlayer.isBot;
      }
    }
    broadcastRoom(room);
    broadcastState(room);
  }

  function handleDisconnect(context) {
    if (!context.room || !context.playerId) return;
    const room = context.room;
    const player = room.players.get(context.playerId);
    context.room = null;
    context.playerId = null;
    if (!player || player.ws !== context.ws) return;
    player.ws = null;
    player.connected = false;
    if (room.status === "lobby") {
      if (player.token) tokens.delete(player.token);
      room.players.delete(player.id);
      if (room.players.size === 0) {
        removeRoom(room);
      } else {
        broadcastRoom(room);
      }
      return;
    }
    if (room.status === "playing" && room.match) {
      const statePlayer = room.match.players.find((item) => item.id === player.id);
      if (statePlayer) statePlayer.connected = false;
      player.disconnectedAtTick = room.match.tick;
    }
  }

  function handleMessage(context, raw) {
    let message;
    try {
      message = JSON.parse(raw.toString("utf8"));
    } catch (error) {
      sendError(context.ws, "BAD_JSON", "Message is not valid JSON");
      return;
    }
    if (!message || typeof message !== "object" || typeof message.t !== "string") {
      sendError(context.ws, "BAD_MESSAGE", "Message must be an object with a type");
      return;
    }

    const room = context.room;
    const player = room && context.playerId ? room.players.get(context.playerId) : null;

    switch (message.t) {
      case "create": {
        if (context.room) {
          sendError(context.ws, "ALREADY_IN_ROOM", "This connection is already in a room");
          return;
        }
        if (rooms.size >= settings.maxRooms) {
          sendError(context.ws, "SERVER_FULL", "Too many rooms");
          return;
        }
        let code = randomRoomCode();
        while (rooms.has(code)) code = randomRoomCode();
        const newRoom = {
          code,
          seed: crypto.randomInt(0, 0x7fffffff),
          status: "lobby",
          mapId: null,
          players: new Map(),
          match: null,
          stats: { invalidInputs: 0, duplicateInputs: 0, acceptedInputs: 0, botTakeovers: 0, messages: 0 },
        };
        const host = addHumanPlayer(newRoom, message.name);
        host.ws = context.ws;
        context.room = newRoom;
        context.playerId = host.id;
        rooms.set(code, newRoom);
        sendJson(context.ws, welcomeMessage(newRoom, host));
        broadcastRoom(newRoom);
        log("room created", code, "by", host.name);
        return;
      }
      case "join": {
        if (context.room) {
          sendError(context.ws, "ALREADY_IN_ROOM", "This connection is already in a room");
          return;
        }
        const code = typeof message.room === "string" ? message.room.trim().toUpperCase() : "";
        const target = rooms.get(code);
        if (!target) {
          sendError(context.ws, "ROOM_NOT_FOUND", "Room does not exist");
          return;
        }
        if (target.status !== "lobby") {
          sendError(context.ws, "ROOM_IN_PROGRESS", "Room is not accepting players");
          return;
        }
        const joined = addHumanPlayer(target, message.name);
        if (!joined) {
          sendError(context.ws, "ROOM_FULL", "Room is full");
          return;
        }
        joined.ws = context.ws;
        context.room = target;
        context.playerId = joined.id;
        sendJson(context.ws, welcomeMessage(target, joined));
        broadcastRoom(target);
        log("room joined", code, "by", joined.name);
        return;
      }
      case "resume": {
        if (!RULES.reconnect) {
          sendError(context.ws, "UNSUPPORTED", "This version does not support reconnect");
          return;
        }
        if (context.room) {
          sendError(context.ws, "ALREADY_IN_ROOM", "This connection is already in a room");
          return;
        }
        if (typeof message.token !== "string" || message.token.length === 0) {
          sendError(context.ws, "RESUME_NOT_FOUND", "Resume token is missing");
          return;
        }
        const record = tokens.get(message.token);
        const targetRoom = record ? record.room : null;
        const targetPlayer = targetRoom ? targetRoom.players.get(record.playerId) : null;
        if (!targetRoom || !targetPlayer) {
          sendError(context.ws, "RESUME_NOT_FOUND", "Resume token is not valid");
          return;
        }
        if (targetRoom.status !== "playing") {
          sendError(context.ws, targetRoom.status === "ended" ? "GAME_OVER" : "RESUME_UNAVAILABLE", "The match is not running");
          return;
        }
        if (targetPlayer.ws && targetPlayer.ws.readyState === 1) {
          try {
            targetPlayer.ws.close(4001, "replaced by reconnect");
          } catch (error) {
            // ignore the old socket if it is already closing
          }
        }
        targetPlayer.ws = context.ws;
        targetPlayer.connected = true;
        targetPlayer.disconnectedAtTick = null;
        targetPlayer.lastSeq = 0;
        targetPlayer.pending = {};
        context.room = targetRoom;
        context.playerId = targetPlayer.id;
        const statePlayer = targetRoom.match ? targetRoom.match.players.find((item) => item.id === targetPlayer.id) : null;
        if (statePlayer) {
          statePlayer.connected = true;
          statePlayer.botControlled = false;
        }
        sendJson(context.ws, welcomeMessage(targetRoom, targetPlayer));
        sendJson(context.ws, roomMessage(targetRoom));
        sendJson(context.ws, stateMessage(targetRoom));
        return;
      }
      case "ready": {
        if (!room || !player) {
          requireRoom(context);
          return;
        }
        if (room.status !== "lobby") {
          sendError(context.ws, "NOT_IN_LOBBY", "Ready is only available in the lobby");
          return;
        }
        player.ready = message.ready !== false;
        broadcastRoom(room);
        return;
      }
      case "start": {
        if (!room || !player) {
          requireRoom(context);
          return;
        }
        if (room.status !== "lobby") {
          sendError(context.ws, "NOT_IN_LOBBY", "The match has already started");
          return;
        }
        const players = roomPlayers(room);
        if (players.length < RULES.minPlayers) {
          sendError(context.ws, "NOT_ENOUGH_PLAYERS", "At least " + RULES.minPlayers + " players are required");
          return;
        }
        if (players.some((item) => !item.ready)) {
          sendError(context.ws, "NOT_ALL_READY", "Every player must be ready");
          return;
        }
        let mapId = RULES.maps[room.seed % RULES.maps.length];
        if (message.map !== undefined) {
          if (typeof message.map !== "string" || !RULES.maps.includes(message.map)) {
            sendError(context.ws, "BAD_MAP", "Unknown map");
            return;
          }
          mapId = message.map;
        }
        startMatch(room, mapId);
        return;
      }
      case "input": {
        if (!room || !player) {
          requireRoom(context);
          return;
        }
        if (room.status !== "playing") {
          sendError(context.ws, "NOT_PLAYING", "Inputs are only accepted during a match");
          return;
        }
        room.stats.messages += 1;
        if (!Number.isInteger(message.seq) || message.seq < 1) {
          room.stats.invalidInputs += 1;
          sendError(context.ws, "BAD_SEQ", "seq must be a positive integer");
          return;
        }
        if (message.dir !== undefined && !VALID_DIR_SET.has(message.dir)) {
          room.stats.invalidInputs += 1;
          sendError(context.ws, "BAD_DIR", "Unknown direction");
          return;
        }
        if (message.action !== undefined) {
          if (message.action !== "pulse") {
            room.stats.invalidInputs += 1;
            sendError(context.ws, "BAD_ACTION", "Unknown action");
            return;
          }
          if (!RULES.pulse) {
            room.stats.invalidInputs += 1;
            sendError(context.ws, "UNSUPPORTED", "Pulse is not supported in this version");
            return;
          }
        }
        if (message.seq <= player.lastSeq) {
          room.stats.duplicateInputs += 1;
          return;
        }
        player.lastSeq = message.seq;
        room.stats.acceptedInputs += 1;
        if (message.dir !== undefined) player.pending.dir = message.dir;
        if (message.action === "pulse") player.pending.action = "pulse";
        return;
      }
      case "addBot": {
        if (!room || !player) {
          requireRoom(context);
          return;
        }
        if (!RULES.botFill) {
          sendError(context.ws, "UNSUPPORTED", "This version does not support bot fill");
          return;
        }
        if (room.status !== "lobby") {
          sendError(context.ws, "NOT_IN_LOBBY", "Bots can only be added in the lobby");
          return;
        }
        const slot = firstFreeSlot(room);
        if (!slot) {
          sendError(context.ws, "ROOM_FULL", "Room is full");
          return;
        }
        const bot = {
          id: "p" + slot,
          slot,
          name: "BOT-" + slot,
          token: null,
          ws: null,
          ready: true,
          isBot: true,
          connected: true,
          disconnectedAtTick: null,
          lastSeq: 0,
          pending: {},
        };
        room.players.set(bot.id, bot);
        broadcastRoom(room);
        return;
      }
      default:
        sendError(context.ws, "UNKNOWN_TYPE", "Unknown message type");
    }
  }

  wss.on("connection", (ws) => {
    const context = { ws, room: null, playerId: null };
    ws.on("message", (data) => {
      try {
        handleMessage(context, data);
      } catch (error) {
        sendError(ws, "INTERNAL_ERROR", "Server could not process the message");
      }
    });
    ws.on("close", () => {
      try {
        handleDisconnect(context);
      } catch (error) {
        // ignore cleanup errors
      }
    });
    ws.on("error", () => {
      // close handler cleans up
    });
  });

  function tickAll() {
    for (const room of [...rooms.values()]) {
      if (room.status !== "playing" || !room.match) continue;
      if (RULES.reconnect) {
        for (const statePlayer of room.match.players) {
          if (statePlayer.isBot || statePlayer.connected || statePlayer.botControlled) continue;
          const roomPlayer = room.players.get(statePlayer.id);
          if (!roomPlayer || roomPlayer.disconnectedAtTick === null) continue;
          if (room.match.tick - roomPlayer.disconnectedAtTick >= settings.disconnectGraceTicks) {
            statePlayer.botControlled = true;
            room.stats.botTakeovers += 1;
            broadcast(room, { t: "event", type: "takeover", tick: room.match.tick, player: statePlayer.id });
          }
        }
      }
      const inputs = {};
      for (const statePlayer of room.match.players) {
        if (statePlayer.isBot || statePlayer.botControlled) {
          inputs[statePlayer.id] = chooseBotInput(room.match, statePlayer.id);
        } else {
          const roomPlayer = room.players.get(statePlayer.id);
          inputs[statePlayer.id] = roomPlayer ? roomPlayer.pending : {};
        }
      }
      const events = step(room.match, inputs);
      for (const roomPlayer of room.players.values()) roomPlayer.pending = {};
      broadcastState(room);
      for (const event of events) {
        if (event.type !== "move") broadcast(room, { t: "event", ...event });
      }
      if (room.match.status === "ended") {
        room.status = "ended";
        broadcast(room, {
          t: "end",
          winner: room.match.winner,
          endReason: room.match.endReason,
          tick: room.match.tick,
        });
      }
    }
  }

  function startTicking() {
    if (tickTimer) return;
    tickTimer = setInterval(() => {
      try {
        tickAll();
      } catch (error) {
        if (!settings.quiet) console.error("tick error", error);
      }
    }, settings.tickIntervalMs);
  }

  function stopTicking() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function listen() {
    return new Promise((resolve, reject) => {
      const onError = (error) => {
        httpServer.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        httpServer.off("error", onError);
        resolve({ host: settings.host, port: httpServer.address().port });
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(settings.port, settings.host);
    });
  }

  async function close() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    for (const ws of wss.clients) {
      try {
        ws.close(1001, "server closing");
      } catch (error) {
        // ignore
      }
    }
    await new Promise((resolve) => wss.close(() => resolve()));
    await new Promise((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
    });
  }

  return {
    settings,
    httpServer,
    wss,
    rooms,
    tokens,
    listen,
    startTicking,
    stopTicking,
    tickAll,
    close,
  };
}

export async function startGameServer(options = {}) {
  const server = createGameServer(options);
  const address = await server.listen();
  if (server.settings.autoTick) server.startTicking();
  return { ...server, address };
}
