#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { startGameServer } from "../src/server/server.js";
import { snapshotFor } from "../src/shared/core.js";
import { VERSION } from "../src/shared/version.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = path.join(ROOT, "evidence");
const BOT_SCRIPT = path.join(ROOT, "tools", "bot-client.js");

function openClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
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
    ws.on("error", reject);
  });
}

function waitFor(client, predicate, timeoutMs) {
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
      }, timeoutMs || 120000),
    };
    client.waiters.push(waiter);
  });
}

function send(client, message) {
  client.ws.send(JSON.stringify(message));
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

function spawnBot(wsUrl, roomCode, name) {
  const child = spawn(process.execPath, [BOT_SCRIPT, "--url", wsUrl, "--room", roomCode, "--name", name], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const state = { child, name, stdout: "", stderr: "", exitCode: null, signal: null };
  child.stdout.on("data", (chunk) => {
    state.stdout += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk) => {
    state.stderr += chunk.toString("utf8");
  });
  state.done = new Promise((resolve) => {
    child.on("exit", (code, signal) => {
      state.exitCode = code;
      state.signal = signal;
      resolve(state);
    });
  });
  return state;
}

async function waitForExit(state, timeoutMs) {
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => {
      try {
        state.child.kill();
      } catch (error) {
        // ignore
      }
      resolve(state);
    }, timeoutMs);
  });
  const result = await Promise.race([state.done, timeoutPromise]);
  if (timer) clearTimeout(timer);
  return result;
}

function verifyStateStream(states, playerCount, mapId) {
  if (states.length === 0) throw new Error("no state messages were recorded");
  let expectedTick = 0;
  const hashes = new Set();
  for (const state of states) {
    if (state.tick !== expectedTick) {
      throw new Error("state tick gap: expected " + expectedTick + " got " + state.tick);
    }
    const canonical = snapshotFor(state);
    const expected = createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
    if (state.hash !== expected) throw new Error("state hash mismatch at tick " + state.tick);
    if (state.players.length !== playerCount) throw new Error("player count mismatch at tick " + state.tick);
    if (state.mapId !== mapId) throw new Error("mapId mismatch at tick " + state.tick);
    hashes.add(state.hash);
    expectedTick += 1;
  }
  const finalState = states[states.length - 1];
  if (finalState.status !== "ended") throw new Error("state stream does not end an ended match");
  return {
    stateCount: states.length,
    firstTick: states[0].tick,
    lastTick: finalState.tick,
    uniqueHashes: hashes.size,
    finalScores: finalState.players.map((player) => ({ name: player.name, score: player.score })),
    winner: finalState.winner,
    endReason: finalState.endReason,
  };
}

async function runMatch(server, port, playerCount, mapId) {
  const wsUrl = "ws://127.0.0.1:" + port + "/ws";
  const driver = await openClient(wsUrl);
  const bots = [];
  let final = null;
  try {
    send(driver, { t: "create", name: "DRIVER" });
    const welcome = await waitFor(driver, (message) => message.t === "welcome", 5000);
    const roomCode = welcome.room;
    send(driver, { t: "ready", ready: true });

    for (let index = 2; index <= playerCount; index += 1) {
      bots.push(spawnBot(wsUrl, roomCode, "BOT-" + index));
    }

    await waitFor(
      driver,
      (message) => message.t === "room" && message.players.length === playerCount && message.players.every((player) => player.ready),
      10000,
    );
    send(driver, { t: "start", map: mapId });
    final = await waitFor(driver, (message) => message.t === "state" && message.status === "ended", 120000);

    const botResults = [];
    for (const bot of bots) {
      const exited = await waitForExit(bot, 10000);
      let parsed = null;
      try {
        const line = exited.stdout.trim().split(/\r?\n/).filter(Boolean).pop();
        parsed = line ? JSON.parse(line) : null;
      } catch (error) {
        parsed = null;
      }
      botResults.push({
        name: bot.name,
        pid: bot.child.pid,
        exitCode: exited.exitCode,
        signal: exited.signal,
        stdout: exited.stdout.trim(),
        stderr: exited.stderr.trim(),
        result: parsed,
      });
      if (exited.exitCode !== 0 || !parsed || parsed.ok !== true) {
        throw new Error("bot process failed: " + JSON.stringify(botResults[botResults.length - 1]));
      }
    }

    const states = driver.messages.filter((message) => message.t === "state");
    states.push(final);
    states.sort((a, b) => a.tick - b.tick);
    const verification = verifyStateStream(states, playerCount, mapId);

    return {
      players: playerCount,
      mapId,
      room: roomCode,
      botProcesses: bots.length,
      totalWebSocketClients: playerCount,
      verification,
      bots: botResults.map((bot) => ({
        name: bot.name,
        pid: bot.pid,
        exitCode: bot.exitCode,
        result: bot.result,
      })),
      final: {
        winner: final.winner,
        endReason: final.endReason,
        tick: final.tick,
        scores: final.players.map((player) => ({ id: player.id, name: player.name, score: player.score })),
      },
    };
  } finally {
    for (const bot of bots) {
      if (bot.child.exitCode === null && bot.child.signalCode === null) {
        try {
          bot.child.kill();
        } catch (error) {
          // ignore
        }
      }
    }
    await closeClient(driver);
  }
}

async function main() {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const server = await startGameServer({ port: 0, autoTick: true, quiet: true });
  const port = server.address.port;
  const reports = [];
  let failure = null;
  try {
    reports.push(await runMatch(server, port, 2, "harbor"));
    reports.push(await runMatch(server, port, 4, "sandbar"));
    const report = {
      suite: "tidemark-e2e",
      version: VERSION,
      testedCommit: (() => {
        try {
          return execFileSync("git", ["rev-parse", "HEAD"], {
            cwd: ROOT,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
          }).trim();
        } catch (error) {
          return null;
        }
      })(),
      testedAt: new Date().toISOString(),
      server: "loopback ephemeral port, 20 Hz",
      matches: reports,
    };
    fs.writeFileSync(path.join(EVIDENCE_DIR, "e2e-v" + VERSION + ".json"), JSON.stringify(report, null, 2) + "\n", "utf8");
    console.log("e2e OK: " + reports.map((match) => match.players + "p/" + match.final.tick + " ticks").join(", "));
  } catch (error) {
    failure = error;
    const report = {
      suite: "tidemark-e2e",
      version: VERSION,
      testedAt: new Date().toISOString(),
      matches: reports,
      error: String(error && error.stack ? error.stack : error),
    };
    fs.writeFileSync(path.join(EVIDENCE_DIR, "e2e-v" + VERSION + "-failed.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
    console.error("e2e FAILED:", error && error.stack ? error.stack : error);
  } finally {
    await server.close();
  }
  if (failure) process.exitCode = 1;
}

await main();
