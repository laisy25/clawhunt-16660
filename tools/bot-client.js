#!/usr/bin/env node
import { WebSocket } from "ws";
import { chooseBotInput } from "../src/shared/bot.js";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const url = typeof args.url === "string" ? args.url : null;
const roomCode = typeof args.room === "string" ? args.room : null;
const name = typeof args.name === "string" ? args.name : "BOT";

if (!url || !roomCode) {
  process.stderr.write(JSON.stringify({ ok: false, error: "usage: bot-client.js --url ws://... --room CODE --name NAME" }) + "\n");
  process.exit(2);
}

let ws = null;
let you = null;
let version = null;
let lastDir = null;
let seq = 0;
let finished = false;
let timeout = null;

function finish(ok, extra) {
  if (finished) return;
  finished = true;
  if (timeout) clearTimeout(timeout);
  const payload = { ok, name, playerId: you, version, ...extra };
  const line = JSON.stringify(payload) + "\n";
  const done = () => {
    try {
      if (ws) ws.close();
    } catch (error) {
      // ignore
    }
    process.exit(ok ? 0 : 1);
  };
  if (ok) process.stdout.write(line, done);
  else process.stderr.write(line, done);
}

function send(message) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(message));
}

function playState(state) {
  if (!you || state.status !== "playing") return;
  const input = chooseBotInput(state, you);
  const payload = {};
  if (input.dir !== lastDir) {
    payload.dir = input.dir;
    lastDir = input.dir;
  }
  if (input.action === "pulse") payload.action = "pulse";
  if (payload.dir !== undefined || payload.action !== undefined) {
    seq += 1;
    send({ t: "input", seq, ...payload });
  }
}

try {
  ws = new WebSocket(url);
} catch (error) {
  finish(false, { error: "websocket construction failed" });
}

if (ws) {
  timeout = setTimeout(() => finish(false, { error: "timeout" }), 120000);

  ws.on("open", () => {
    send({ t: "join", room: roomCode, name });
  });

  ws.on("message", (data) => {
    let message;
    try {
      message = JSON.parse(data.toString("utf8"));
    } catch (error) {
      return;
    }
    if (message.t === "welcome") {
      you = message.you;
      version = message.version;
      send({ t: "ready", ready: true });
      return;
    }
    if (message.t === "state") {
      if (message.status === "ended") {
        const me = message.players.find((player) => player.id === you);
        finish(true, {
          score: me ? me.score : null,
          winner: message.winner,
          endReason: message.endReason,
          ticks: message.tick,
        });
        return;
      }
      playState(message);
      return;
    }
    if (message.t === "error") {
      finish(false, { errorCode: message.code, message: message.message });
    }
  });

  ws.on("error", (error) => {
    finish(false, { error: "websocket error: " + (error && error.message ? error.message : String(error)) });
  });

  ws.on("close", () => {
    if (!finished) finish(false, { error: "socket closed before match end" });
  });
}
