#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { startGameServer } from "../src/server/server.js";
import { VERSION, RULES } from "../src/shared/version.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = path.join(ROOT, "evidence");
const SHOT_DIR = path.join(EVIDENCE_DIR, "screenshots");

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("Chrome/Chromium not found. Set CHROME_PATH to a local browser executable.");
}

async function waitFor(label, fn, timeoutMs = 8000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(70);
  }
  throw new Error("Timed out waiting for " + label + (lastError ? ": " + lastError.message : ""));
}

class CDP {
  constructor(webSocketUrl) {
    this.webSocketUrl = webSocketUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws = new WebSocket(webSocketUrl);
      this.ws.on("open", () => resolve());
      this.ws.on("error", (error) => reject(error));
      this.ws.on("message", (data) => this.onMessage(data));
    });
  }

  onMessage(data) {
    let message;
    try {
      message = JSON.parse(data.toString("utf8"));
    } catch (error) {
      return;
    }
    if (message.id) {
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      this.pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(message.error.message || "CDP error"));
      else waiter.resolve(message.result);
      return;
    }
    for (const handler of this.listeners.get(message.method) || []) handler(message.params || {});
  }

  async open() {
    await this.ready;
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("CDP socket is not open"));
        return;
      }
      const id = this.nextId;
      this.nextId += 1;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("CDP timeout: " + method));
      }, 15000);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(handler);
  }

  close() {
    try {
      this.ws.close();
    } catch (error) {
      // ignore
    }
  }
}

function readGitHead() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (error) {
    return null;
  }
}

async function makePage(target, label) {
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  await cdp.send("Log.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

  const page = {
    label,
    cdp,
    consoleErrors: [],
    exceptions: [],
    requests: [],
    httpErrors: [],
  };

  cdp.on("Runtime.exceptionThrown", (params) => {
    page.exceptions.push((params.exceptionDetails && params.exceptionDetails.text) || "unknown exception");
  });
  cdp.on("Runtime.consoleAPICalled", (params) => {
    if (params.type === "error") {
      page.consoleErrors.push((params.args || []).map((arg) => arg.value || arg.description || "").join(" "));
    }
  });
  cdp.on("Log.entryAdded", (params) => {
    if (params.entry && params.entry.level === "error") page.consoleErrors.push(params.entry.text || "log error");
  });
  cdp.on("Network.requestWillBeSent", (params) => {
    page.requests.push(params.request.url);
  });
  cdp.on("Network.webSocketCreated", (params) => {
    page.requests.push(params.url);
  });
  cdp.on("Network.responseReceived", (params) => {
    if (params.response.status >= 400) page.httpErrors.push(params.response.status + " " + params.response.url);
  });

  page.evaluate = async (expression) => {
    const result = await cdp.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "page evaluation failed");
    }
    return result.result ? result.result.value : undefined;
  };

  page.navigate = async (url, marker) => {
    await cdp.send("Page.navigate", { url });
    await waitFor("navigation " + marker, async () => {
      const ready = await page.evaluate(
        "location.href.indexOf(" + JSON.stringify(marker) + ") !== -1 && document.readyState === 'complete' && typeof window.__TIDEMARK_DEBUG__ === 'object'",
      );
      return ready === true;
    }, 10000);
  };

  page.capture = async (name) => {
    const result = await cdp.send("Page.captureScreenshot", { format: "png" });
    const file = path.join(SHOT_DIR, name);
    fs.writeFileSync(file, Buffer.from(result.data, "base64"));
    return "screenshots/" + name;
  };

  page.key = async (key, code, virtualKey, holdMs) => {
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: virtualKey,
      nativeVirtualKeyCode: virtualKey,
    });
    await sleep(holdMs || 60);
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: virtualKey,
      nativeVirtualKeyCode: virtualKey,
    });
  };

  return page;
}

async function run() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const chromePath = findChrome();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "tidemark-chrome-"));
  const server = await startGameServer({ port: 0, autoTick: true, quiet: true });
  const port = server.address.port;
  const base = "http://127.0.0.1:" + port;

  let chrome = null;
  let browserCdp = null;
  let page1 = null;
  let page2 = null;
  let report = null;
  let failure = null;

  try {
    chrome = spawn(
      chromePath,
      [
        "--headless=new",
        "--disable-gpu",
        "--disable-extensions",
        "--mute-audio",
        "--no-first-run",
        "--no-default-browser-check",
        "--hide-scrollbars",
        "--remote-debugging-port=0",
        "--user-data-dir=" + profileDir,
        "--window-size=1440,1100",
        "about:blank",
      ],
      { stdio: "ignore", windowsHide: true },
    );

    const portFile = path.join(profileDir, "DevToolsActivePort");
    await waitFor("DevToolsActivePort", () => fs.existsSync(portFile), 15000);
    const lines = fs.readFileSync(portFile, "utf8").trim().split(/\r?\n/);
    const debugPort = Number(lines[0]);
    if (!Number.isInteger(debugPort) || debugPort <= 0) throw new Error("Chrome debug port is unavailable");

    const versionInfo = await fetch("http://127.0.0.1:" + debugPort + "/json/version").then((response) => response.json());
    browserCdp = new CDP(versionInfo.webSocketDebuggerUrl);
    await browserCdp.open();
    await browserCdp.send("Target.createTarget", { url: "about:blank" });
    const targets = await waitFor("two page targets", async () => {
      const list = await fetch("http://127.0.0.1:" + debugPort + "/json/list").then((response) => response.json());
      const pages = list.filter((target) => target.type === "page");
      return pages.length >= 2 ? pages : null;
    }, 8000);
    page1 = await makePage(targets[0], "ALPHA");
    page2 = await makePage(targets[1], "BRAVO");

    await page1.navigate(base + "/?smoke=1", "smoke=1");
    await page2.navigate(base + "/?smoke=2", "smoke=2");

    await page1.evaluate("(() => { const n = document.querySelector('#name'); n.value = 'ALPHA'; n.dispatchEvent(new Event('input', {bubbles:true})); document.querySelector('#create').click(); return true; })()");
    const roomCode = await waitFor("room creation", async () => page1.evaluate("window.__TIDEMARK_DEBUG__.room"), 5000);
    if (!roomCode) throw new Error("Room code was not created");

    await page2.evaluate("(() => { const n = document.querySelector('#name'); n.value = 'BRAVO'; n.dispatchEvent(new Event('input', {bubbles:true})); const r = document.querySelector('#room-code'); r.value = " + JSON.stringify(roomCode) + "; r.dispatchEvent(new Event('input', {bubbles:true})); document.querySelector('#join').click(); return true; })()");
    await waitFor("second player joined", async () => page2.evaluate("window.__TIDEMARK_DEBUG__.room === " + JSON.stringify(roomCode)), 5000);
    await waitFor("two lobby rows", async () => page1.evaluate("document.querySelectorAll('#player-list li').length === 2"), 5000);
    await waitFor("two lobby rows on second page", async () => page2.evaluate("document.querySelectorAll('#player-list li').length === 2"), 5000);

    await page1.evaluate("document.querySelector('#ready').click()");
    await page2.evaluate("document.querySelector('#ready').click()");
    await waitFor("start enabled", async () => page1.evaluate("document.querySelector('#start').disabled === false"), 5000);

    const lobbyScreenshot = await page1.capture("v" + VERSION + "-lobby.png");
    await page1.evaluate("document.querySelector('#start').click()");
    await waitFor("first page in playing state", async () => page1.evaluate("window.__TIDEMARK_DEBUG__.state && window.__TIDEMARK_DEBUG__.state.status === 'playing'"), 5000);
    await waitFor("second page in playing state", async () => page2.evaluate("window.__TIDEMARK_DEBUG__.state && window.__TIDEMARK_DEBUG__.state.status === 'playing'"), 5000);
    await sleep(250);

    const before = await page1.evaluate("(() => { const d = window.__TIDEMARK_DEBUG__; const p = d.state.players.find((x) => x.id === d.playerId); return {x:p.x,y:p.y,tick:d.state.tick}; })()");
    await page1.cdp.send("Page.bringToFront");
    await page1.key("ArrowRight", "ArrowRight", 39, 450);
    await sleep(150);
    const afterMove = await page1.evaluate("(() => { const d = window.__TIDEMARK_DEBUG__; const p = d.state.players.find((x) => x.id === d.playerId); return {x:p.x,y:p.y,tick:d.state.tick}; })()");
    if (!(afterMove.x > before.x)) throw new Error("Keyboard input did not move the player: " + JSON.stringify({ before, afterMove }));

    const capabilities = await page1.evaluate("window.__TIDEMARK_DEBUG__.capabilities");
    let pulse = null;
    if (capabilities.pulse) {
      await page1.key(" ", "Space", 32, 80);
      const pulseSeen = await waitFor("pulse event", async () => page1.evaluate("window.__TIDEMARK_DEBUG__.lastEvents.some((e) => e.type === 'pulse')"), 2500);
      pulse = pulseSeen === true;
    }

    let reconnect = null;
    if (capabilities.reconnect) {
      const beforeReload = await page1.evaluate("window.__TIDEMARK_DEBUG__.state.tick");
      await page1.evaluate("window.__TIDEMARK_RELOAD_MARKER__ = 'old-page'");
      await page1.cdp.send("Page.reload", { ignoreCache: true });
      await waitFor(
        "page reload to resume the room",
        async () => {
          try {
            return await page1.evaluate(
              "window.__TIDEMARK_RELOAD_MARKER__ === undefined && document.readyState === 'complete' && typeof window.__TIDEMARK_DEBUG__ === 'object' && window.__TIDEMARK_DEBUG__.state && window.__TIDEMARK_DEBUG__.state.status === 'playing' && window.__TIDEMARK_DEBUG__.room === " +
                JSON.stringify(roomCode) +
                " && window.__TIDEMARK_DEBUG__.playerId === 'p1'",
            );
          } catch (error) {
            return false;
          }
        },
        10000,
      );
      const afterReload = await page1.evaluate("window.__TIDEMARK_DEBUG__.state.tick");
      if (!(afterReload >= beforeReload)) throw new Error("reload did not resume the same room state");
      reconnect = {
        resumed: true,
        beforeReload,
        afterReload,
        tokenStored: await page1.evaluate("window.__TIDEMARK_DEBUG__.tokenStored"),
      };
    }

    const tick1 = await page1.evaluate("window.__TIDEMARK_DEBUG__.state.tick");
    const tick2 = await page2.evaluate("window.__TIDEMARK_DEBUG__.state.tick");
    if (!(tick1 > 0 && tick2 > 0)) throw new Error("Snapshots did not advance on both pages");

    const gameScreenshot = await page1.capture("v" + VERSION + "-game.png");
    const secondGameScreenshot = await page2.capture("v" + VERSION + "-game-2.png");

    const allRequests = [...page1.requests, ...page2.requests];
    const externalRequests = allRequests.filter((url) => {
      return !(url.startsWith(base + "/") || url.startsWith("ws://127.0.0.1:" + port + "/") || url.startsWith("http://127.0.0.1:" + port + "/"));
    });
    const consoleErrors = [...page1.consoleErrors, ...page2.consoleErrors];
    const exceptions = [...page1.exceptions, ...page2.exceptions];
    const httpErrors = [...page1.httpErrors, ...page2.httpErrors];

    report = {
      suite: "tidemark-browser-smoke",
      version: VERSION,
      testedCommit: readGitHead(),
      testedAt: new Date().toISOString(),
      browser: versionInfo.Browser || "Chrome",
      server: "loopback ephemeral port",
      room: roomCode,
      checks: {
        twoPagesConnected: true,
        roomCreated: true,
        secondPlayerJoined: true,
        bothReady: true,
        started: true,
        stateAdvancedOnBothPages: true,
        keyboardMovedFirstPlayer: true,
        pulse: pulse,
        pulseCapability: Boolean(capabilities.pulse),
        reconnectCapability: Boolean(capabilities.reconnect),
        reconnectResumed: reconnect ? reconnect.resumed : null,
        noConsoleErrors: consoleErrors.length === 0,
        noUnhandledExceptions: exceptions.length === 0,
        noExternalRequests: externalRequests.length === 0,
        noHttpErrors: httpErrors.length === 0,
      },
      observations: {
        before,
        afterMove,
        reconnect,
        tickFirstPage: tick1,
        tickSecondPage: tick2,
        requests: allRequests.length,
        externalRequests,
        consoleErrors,
        exceptions,
        httpErrors,
      },
      screenshots: [lobbyScreenshot, gameScreenshot, secondGameScreenshot],
    };

    if (consoleErrors.length || exceptions.length || externalRequests.length || httpErrors.length) {
      throw new Error("Browser smoke found console/network errors: " + JSON.stringify(report.observations));
    }
    fs.writeFileSync(path.join(EVIDENCE_DIR, "browser-smoke-v" + VERSION + ".json"), JSON.stringify(report, null, 2) + "\n", "utf8");
    console.log("browser smoke OK: v" + VERSION + ", room " + roomCode + ", screenshot " + gameScreenshot);
  } catch (error) {
    failure = error;
    if (report) {
      fs.writeFileSync(path.join(EVIDENCE_DIR, "browser-smoke-v" + VERSION + "-failed.json"), JSON.stringify({ ...report, error: String(error && error.stack || error) }, null, 2) + "\n", "utf8");
    }
    console.error("browser smoke FAILED:", error && error.stack ? error.stack : error);
  } finally {
    if (page1) page1.cdp.close();
    if (page2) page2.cdp.close();
    if (browserCdp) browserCdp.close();
    if (chrome) {
      try {
        chrome.kill();
      } catch (error) {
        // ignore
      }
      await new Promise((resolve) => {
        chrome.once("exit", resolve);
        setTimeout(resolve, 1500);
      });
    }
    await server.close();
    await sleep(200);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch (error) {
      // Chrome may still hold a lock on some platforms.
    }
  }
  if (failure) process.exitCode = 1;
}

await run();
