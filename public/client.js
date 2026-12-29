import { getMap } from "/shared/core.js";

const STORAGE_KEY = "tidemark.token";
const TILE = 40;
const COLORS = ["#59f0ff", "#ff6f9c", "#b6e86b", "#ffd166"];
const $ = (id) => document.getElementById(id);

const ui = {
  name: $("name"),
  create: $("create"),
  join: $("join"),
  roomCode: $("room-code"),
  status: $("status-message"),
  entry: $("entry"),
  lobbyRoom: $("lobby-room"),
  lobbyCard: $("lobby-card"),
  gameCard: $("game-card"),
  roomCodeDisplay: $("room-code-display"),
  playerList: $("player-list"),
  ready: $("ready"),
  start: $("start"),
  addBot: $("add-bot"),
  mapField: $("map-field"),
  mapSelect: $("map-select"),
  scoreboard: $("scoreboard"),
  timer: $("timer"),
  gameMessage: $("game-message"),
  overlay: $("overlay"),
  overlayTitle: $("overlay-title"),
  overlaySub: $("overlay-sub"),
  versionBadge: $("version-badge"),
  connection: $("connection-status"),
  footerVersion: $("footer-version"),
  stageHint: $("stage-hint"),
  pulseLine: $("pulse-line"),
  pulseState: $("pulse-state"),
  gameHint: $("game-hint"),
  canvas: $("canvas"),
};

const ctx = ui.canvas.getContext("2d");
const app = {
  ws: null,
  welcome: null,
  room: null,
  game: null,
  capabilities: {},
  version: null,
  maps: [],
  seq: 0,
  heldDirs: [],
  lastSentDir: "stop",
  lastStateAt: 0,
  prevPositions: new Map(),
  lastEvents: [],
  token: null,
  reconnectTimer: null,
  reconnectDelay: 1000,
  needsInputResync: false,
  resumePending: false,
  ended: false,
  audio: null,
};

try {
  app.token = sessionStorage.getItem(STORAGE_KEY);
} catch (error) {
  app.token = null;
}

function storeToken(token) {
  app.token = token || null;
  try {
    if (token) sessionStorage.setItem(STORAGE_KEY, token);
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    // storage can be unavailable in privacy modes; reconnect is optional.
  }
}

function setConnection(text, muted) {
  ui.connection.textContent = text;
  ui.connection.classList.toggle("badge--muted", Boolean(muted));
}

function setStatus(text) {
  ui.status.textContent = text || "";
}

function setGameMessage(text) {
  ui.gameMessage.textContent = text || "";
}

function send(message) {
  if (!app.ws || app.ws.readyState !== WebSocket.OPEN) return false;
  try {
    app.ws.send(JSON.stringify(message));
    return true;
  } catch (error) {
    return false;
  }
}

function isPlaying() {
  return Boolean(app.room && app.room.status === "playing" && app.game && app.game.status === "playing" && app.ws && app.ws.readyState === WebSocket.OPEN);
}

function showEntry() {
  ui.entry.classList.remove("hidden");
  ui.lobbyRoom.classList.add("hidden");
  ui.lobbyCard.classList.remove("hidden");
  ui.gameCard.classList.add("hidden");
  ui.overlay.classList.add("hidden");
  ui.mapField.hidden = true;
  ui.addBot.hidden = true;
  ui.pulseLine.hidden = true;
}

function showLobbyRoom() {
  ui.entry.classList.add("hidden");
  ui.lobbyRoom.classList.remove("hidden");
  ui.lobbyCard.classList.remove("hidden");
  ui.gameCard.classList.add("hidden");
  ui.overlay.classList.add("hidden");
}

function showGame() {
  if (document.activeElement && typeof document.activeElement.blur === "function") {
    const tag = document.activeElement.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") document.activeElement.blur();
  }
  ui.lobbyCard.classList.add("hidden");
  ui.gameCard.classList.remove("hidden");
  ui.overlay.classList.toggle("hidden", !(app.game && app.game.status === "ended"));
}

function resetToEntry() {
  app.room = null;
  app.game = null;
  app.welcome = null;
  app.capabilities = {};
  app.ended = false;
  ui.overlay.classList.add("hidden");
  showEntry();
}

function setCanvasSize(map) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(map.width * TILE * dpr);
  const height = Math.round(map.height * TILE * dpr);
  if (ui.canvas.width !== width || ui.canvas.height !== height) {
    ui.canvas.width = width;
    ui.canvas.height = height;
  }
  return dpr;
}

function populateMaps() {
  ui.mapSelect.replaceChildren();
  for (const id of app.maps) {
    let title = id;
    try {
      title = getMap(id).title || id;
    } catch (error) {
      // Keep the id when a map cannot be described.
    }
    const option = document.createElement("option");
    option.value = id;
    option.textContent = title;
    ui.mapSelect.appendChild(option);
  }
  if (app.maps.length > 1) {
    ui.mapField.hidden = false;
  } else {
    ui.mapField.hidden = true;
  }
  if (app.welcome && app.welcome.mapId && app.maps.includes(app.welcome.mapId)) {
    ui.mapSelect.value = app.welcome.mapId;
  }
}

function renderPlayerList(room) {
  ui.playerList.replaceChildren();
  for (const player of room.players) {
    const item = document.createElement("li");
    const who = document.createElement("span");
    who.className = "who";
    const dot = document.createElement("span");
    dot.className = "score-dot";
    dot.style.background = COLORS[(player.slot - 1) % COLORS.length];
    dot.style.color = COLORS[(player.slot - 1) % COLORS.length];
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = player.name + (app.welcome && player.id === app.welcome.you ? "（你）" : "");
    who.append(dot, name);
    const tags = document.createElement("span");
    if (player.isBot) {
      const tag = document.createElement("span");
      tag.className = "tag tag--bot";
      tag.textContent = "BOT";
      tags.appendChild(tag);
    } else {
      const tag = document.createElement("span");
      tag.className = "tag" + (player.ready ? " tag--ready" : "");
      tag.textContent = player.ready ? "已准备" : "未准备";
      tags.appendChild(tag);
    }
    item.append(who, tags);
    ui.playerList.appendChild(item);
  }
  const me = room.players.find((player) => app.welcome && player.id === app.welcome.you);
  ui.ready.disabled = !me || me.ready;
  ui.ready.textContent = me && me.ready ? "已准备" : "准备";
  const allReady = room.players.length >= room.minPlayers && room.players.every((player) => player.ready);
  ui.start.disabled = !allReady;
  ui.start.textContent = allReady ? "开始对局" : "等待准备";
  ui.addBot.hidden = !app.capabilities.botFill;
  ui.addBot.disabled = room.players.length >= room.capacity;
}

function updateRoom(room) {
  app.room = room;
  if (room.status === "lobby") {
    showLobbyRoom();
    ui.roomCodeDisplay.textContent = room.room;
    renderPlayerList(room);
  } else {
    showGame();
  }
}

function formatTime(seconds) {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return String(minutes).padStart(2, "0") + ":" + String(rest).padStart(2, "0");
}

function renderScoreboard(game) {
  ui.scoreboard.replaceChildren();
  for (const player of game.players) {
    const row = document.createElement("div");
    row.className = "score-row" + (app.welcome && player.id === app.welcome.you ? " score-row--self" : "");
    const dot = document.createElement("span");
    dot.className = "score-dot";
    dot.style.background = COLORS[(player.slot - 1) % COLORS.length];
    dot.style.color = COLORS[(player.slot - 1) % COLORS.length];
    const name = document.createElement("span");
    name.className = "score-name";
    name.append(document.createTextNode(player.name + (app.welcome && player.id === app.welcome.you ? "（你）" : "")));
    if (player.carrying) {
      const carry = document.createElement("span");
      carry.className = "score-carry";
      carry.textContent = "携核心";
      name.appendChild(carry);
    }
    if (player.isBot) {
      const bot = document.createElement("small");
      bot.textContent = " BOT";
      name.appendChild(bot);
    }
    const points = document.createElement("span");
    points.className = "score-points";
    points.textContent = String(player.score);
    row.append(dot, name, points);
    ui.scoreboard.appendChild(row);
  }
}

function updateGame(game) {
  app.game = game;
  app.lastStateAt = performance.now();
  ui.versionBadge.textContent = "v" + game.version;
  ui.footerVersion.textContent = "TIDEMARK v" + game.version;
  renderScoreboard(game);
  ui.timer.textContent = formatTime((game.turnTicks - game.tick) / 20);
  ui.pulseLine.hidden = !app.capabilities.pulse;
  if (app.capabilities.pulse) {
    const me = game.players.find((player) => app.welcome && player.id === app.welcome.you);
    if (!me) {
      ui.pulseState.textContent = "—";
    } else if ((me.stunnedUntilTick || 0) > game.tick) {
      ui.pulseState.textContent = "定身";
    } else if ((me.pulseReadyAt || 0) > game.tick) {
      ui.pulseState.textContent = "冷却 " + Math.max(0, (me.pulseReadyAt - game.tick) / 20).toFixed(1) + "s";
    } else {
      ui.pulseState.textContent = "就绪";
    }
  }
  let mapTitle = "";
  try {
    mapTitle = getMap(game.mapId).title || game.mapId;
  } catch (error) {
    mapTitle = game.mapId;
  }
  ui.stageHint.textContent = game.status === "ended"
    ? "对局结束。可刷新页面开始新房间。"
    : "地图 " + mapTitle + " · 20 Hz 权威服务器 · " + (app.capabilities.pulse ? "空格键脉冲；" : "") + "WASD / 方向键移动。";
  ui.gameHint.textContent = app.capabilities.pulse
    ? "WASD / 方向键移动；空格脉冲（6 s 冷却，定身 1 s）。带回核心到己方码头得分。"
    : "WASD / 方向键移动。带回核心到己方码头得分。";

  if (game.status === "ended") {
    const topName = game.winner === "draw"
      ? "平局"
      : (game.players.find((player) => player.id === game.winner) || {}).name || game.winner;
    ui.overlayTitle.textContent = game.winner === "draw" ? "平局" : topName + " 获胜";
    ui.overlaySub.textContent = game.endReason === "time" ? "时间到 · 比分 " + scoreSummary(game) : "率先达到 " + game.scoreCap + " 分";
    ui.overlay.classList.remove("hidden");
    app.ended = true;
  } else {
    ui.overlay.classList.add("hidden");
  }

  if (app.needsInputResync && game.status === "playing") {
    app.needsInputResync = false;
    app.lastSentDir = currentDir();
    sendInput({ dir: currentDir() });
  }
}

function scoreSummary(game) {
  return game.players.map((player) => player.name + " " + player.score).join(" · ");
}

function handleEvent(message) {
  app.lastEvents.push(message);
  if (app.lastEvents.length > 100) app.lastEvents.shift();
  switch (message.type) {
    case "pickup":
      beep(660, 70, "triangle");
      setGameMessage("核心已拾取");
      break;
    case "deliver":
      beep(880, 90, "triangle");
      setGameMessage("得分！");
      break;
    case "pulse":
      beep(220, 90, "sawtooth");
      break;
    case "stun":
      beep(140, 70, "square");
      setGameMessage("被脉冲定身");
      break;
    case "takeover":
      setGameMessage("离线超时，bot 接管");
      break;
    case "end":
      beep(990, 180, "sine");
      break;
    default:
      break;
  }
}

function handleMessage(message) {
  switch (message.t) {
    case "welcome": {
      app.welcome = message;
      app.resumePending = false;
      app.version = message.version;
      app.capabilities = message.capabilities || {};
      app.maps = Array.isArray(message.maps) ? message.maps : [];
      app.needsInputResync = true;
      if (message.token) storeToken(message.token);
      else storeToken(null);
      ui.versionBadge.textContent = "v" + message.version;
      ui.footerVersion.textContent = "TIDEMARK v" + message.version;
      ui.ready.disabled = false;
      ui.addBot.hidden = !app.capabilities.botFill;
      ui.pulseLine.hidden = !app.capabilities.pulse;
      populateMaps();
      setStatus("");
      setGameMessage("");
      if (message.status === "playing" || message.status === "ended") showGame();
      else showLobbyRoom();
      break;
    }
    case "room": {
      updateRoom(message);
      break;
    }
    case "state": {
      const previous = app.game;
      const previousPositions = new Map();
      if (previous && previous.mapId === message.mapId) {
        for (const player of previous.players) previousPositions.set(player.id, { x: player.x, y: player.y });
      }
      app.prevPositions = previousPositions;
      updateGame(message);
      showGame();
      break;
    }
    case "event": {
      handleEvent(message);
      break;
    }
    case "end": {
      app.ended = true;
      break;
    }
    case "error": {
      handleError(message);
      break;
    }
    default:
      break;
  }
}

function handleError(message) {
  const code = message.code;
  if (app.resumePending && (code === "UNSUPPORTED" || code === "RESUME_NOT_FOUND" || code === "RESUME_UNAVAILABLE" || code === "GAME_OVER")) {
    app.resumePending = false;
    storeToken(null);
    resetToEntry();
    setStatus(code === "UNSUPPORTED" ? "此版本不支持断线重连，请重新加入。" : "会话已结束，请重新加入。");
    return;
  }
  setStatus(message.message || "操作失败");
}

function currentDir() {
  return app.heldDirs.length ? app.heldDirs[app.heldDirs.length - 1] : "stop";
}

function sendInput(extra) {
  if (!app.game || app.game.status !== "playing") return;
  if (!app.ws || app.ws.readyState !== WebSocket.OPEN) return;
  app.seq += 1;
  send({ t: "input", seq: app.seq, ...extra });
}

function syncDirection(force) {
  const dir = currentDir();
  if (!force && dir === app.lastSentDir) return;
  app.lastSentDir = dir;
  sendInput({ dir });
}

function ensureAudio() {
  if (app.audio) {
    if (app.audio.state === "suspended") app.audio.resume().catch(() => {});
    return;
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) app.audio = new AudioCtx();
  } catch (error) {
    app.audio = null;
  }
}

function beep(freq, duration, type) {
  try {
    ensureAudio();
    if (!app.audio) return;
    const oscillator = app.audio.createOscillator();
    const gain = app.audio.createGain();
    oscillator.type = type || "sine";
    oscillator.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, app.audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.035, app.audio.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, app.audio.currentTime + duration / 1000);
    oscillator.connect(gain).connect(app.audio.destination);
    oscillator.start();
    oscillator.stop(app.audio.currentTime + duration / 1000 + 0.02);
  } catch (error) {
    // Audio is optional; never break the game loop.
  }
}

function handleKeyDown(event) {
  if (event.target && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA" || event.target.tagName === "SELECT" || event.target.isContentEditable)) return;
  if (!app.game || app.game.status !== "playing") return;
  if (event.code === "Space") {
    if (!app.capabilities.pulse) return;
    event.preventDefault();
    if (event.repeat) return;
    ensureAudio();
    sendInput({ action: "pulse" });
    return;
  }
  const dir = keyToDir(event.code);
  if (!dir) return;
  event.preventDefault();
  if (event.repeat) return;
  if (!app.heldDirs.includes(dir)) app.heldDirs.push(dir);
  syncDirection(false);
}

function handleKeyUp(event) {
  const dir = keyToDir(event.code);
  if (!dir) return;
  const index = app.heldDirs.indexOf(dir);
  if (index >= 0) app.heldDirs.splice(index, 1);
  if (!app.game || app.game.status !== "playing") return;
  syncDirection(false);
}

function keyToDir(code) {
  switch (code) {
    case "ArrowUp":
    case "KeyW":
      return "north";
    case "ArrowDown":
    case "KeyS":
      return "south";
    case "ArrowLeft":
    case "KeyA":
      return "west";
    case "ArrowRight":
    case "KeyD":
      return "east";
    default:
      return null;
  }
}

function reconnect() {
  if (app.reconnectTimer) return;
  app.reconnectTimer = setTimeout(() => {
    app.reconnectTimer = null;
    connect();
  }, app.reconnectDelay);
  app.reconnectDelay = Math.min(app.reconnectDelay * 2, 5000);
}

function connect() {
  if (app.ws && (app.ws.readyState === WebSocket.OPEN || app.ws.readyState === WebSocket.CONNECTING)) return;
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  let ws;
  try {
    ws = new WebSocket(scheme + "://" + location.host + "/ws");
  } catch (error) {
    setConnection("连接失败", true);
    reconnect();
    return;
  }
  app.ws = ws;
  setConnection("连接中…", true);
  ws.addEventListener("open", () => {
    app.reconnectDelay = 1000;
    setConnection("在线", false);
    if (app.token) {
      app.resumePending = true;
      send({ t: "resume", token: app.token });
    } else {
      showEntry();
    }
  });
  ws.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch (error) {
      return;
    }
    if (app.ws !== ws) return;
    handleMessage(message);
  });
  ws.addEventListener("close", () => {
    if (app.ws === ws) app.ws = null;
    setConnection("已断开", true);
    setStatus("连接中断，正在重连…");
    reconnect();
  });
  ws.addEventListener("error", () => {
    // The close event schedules reconnection.
  });
}

function roundRect(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function drawIdle() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const width = ui.canvas.width;
  const height = ui.canvas.height;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#081522");
  gradient.addColorStop(1, "#0d2033");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "rgba(89, 240, 255, 0.08)";
  ctx.lineWidth = 1;
  for (let x = 0; x < width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.fillStyle = "#59f0ff";
  ctx.font = "800 52px 'Segoe UI', 'Microsoft YaHei', sans-serif";
  ctx.fillText("TIDEMARK", width / 2, height / 2 - 6);
  ctx.fillStyle = "#91a9be";
  ctx.font = "500 20px 'Segoe UI', 'Microsoft YaHei', sans-serif";
  ctx.fillText("潮痕争夺 · 创建或加入房间", width / 2, height / 2 + 36);
}

function draw() {
  requestAnimationFrame(draw);
  if (!app.game) {
    drawIdle();
    return;
  }
  let map;
  try {
    map = getMap(app.game.mapId);
  } catch (error) {
    drawIdle();
    return;
  }
  const dpr = setCanvasSize(map);
  const width = map.width * TILE;
  const height = map.height * TILE;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#08131f";
  ctx.fillRect(0, 0, width, height);
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "rgba(18, 43, 65, 0.62)" : "rgba(12, 31, 49, 0.62)";
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
  }

  for (const wall of map.walls) {
    const x = wall.x * TILE;
    const y = wall.y * TILE;
    ctx.fillStyle = "#17364d";
    roundRect(ctx, x + 2, y + 2, TILE - 4, TILE - 4, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(89, 240, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "rgba(89, 240, 255, 0.09)";
    roundRect(ctx, x + 7, y + 7, TILE - 14, TILE - 14, 5);
    ctx.fill();
  }

  for (const [slotText, dock] of Object.entries(map.docks)) {
    const slot = Number(slotText);
    const color = COLORS[(slot - 1) % COLORS.length];
    const x = dock.x * TILE;
    const y = dock.y * TILE;
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = color;
    roundRect(ctx, x + 3, y + 3, TILE - 6, TILE - 6, 9);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 2;
    roundRect(ctx, x + 4, y + 4, TILE - 8, TILE - 8, 9);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.font = "700 11px 'Segoe UI', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("P" + slot, x + TILE / 2, y + TILE / 2);
  }

  for (let index = 0; index < map.nodes.length; index += 1) {
    const node = map.nodes[index];
    const nodeState = app.game.nodes[index];
    const cx = node.x * TILE + TILE / 2;
    const cy = node.y * TILE + TILE / 2;
    ctx.save();
    ctx.fillStyle = "rgba(255, 209, 102, 0.09)";
    ctx.beginPath();
    ctx.arc(cx, cy, TILE * 0.44, 0, Math.PI * 2);
    ctx.fill();
    if (nodeState && nodeState.active) {
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = 18;
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
      ctx.beginPath();
      ctx.arc(cx - 3, cy - 3, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = "rgba(255, 209, 102, 0.32)";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * 0.22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  const alpha = Math.min(1, (performance.now() - app.lastStateAt) / 100);
  const eased = 1 - Math.pow(1 - alpha, 2);
  for (const player of app.game.players) {
    const color = COLORS[(player.slot - 1) % COLORS.length];
    const previous = app.prevPositions.get(player.id) || { x: player.x, y: player.y };
    const px = (previous.x + (player.x - previous.x) * eased) * TILE + TILE / 2;
    const py = (previous.y + (player.y - previous.y) * eased) * TILE + TILE / 2;
    const stunned = (player.stunnedUntilTick || 0) > app.game.tick;
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    ctx.ellipse(px, py + 10, 15, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = stunned ? 6 : 14;
    ctx.beginPath();
    ctx.arc(px, py, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = app.welcome && player.id === app.welcome.you ? "#ffffff" : "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = app.welcome && player.id === app.welcome.you ? 3 : 2;
    ctx.beginPath();
    ctx.arc(px, py, 14, 0, Math.PI * 2);
    ctx.stroke();
    if (stunned) {
      ctx.strokeStyle = "rgba(255, 111, 156, 0.9)";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(px, py, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (player.carrying) {
      ctx.fillStyle = "#ffd166";
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(px + 11, py - 12, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = "rgba(232, 242, 251, 0.92)";
    ctx.font = "600 10px 'Segoe UI', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(player.name, px, py - 23);
    ctx.restore();
  }
}

function startRealtimeUi() {
  ui.create.addEventListener("click", () => {
    ensureAudio();
    setStatus("");
    if (!send({ t: "create", name: ui.name.value })) setStatus("尚未连接服务器。");
  });
  ui.join.addEventListener("click", () => {
    ensureAudio();
    setStatus("");
    const code = ui.roomCode.value.trim().toUpperCase();
    if (code.length !== 4) {
      setStatus("请输入 4 位房间码。");
      return;
    }
    if (!send({ t: "join", room: code, name: ui.name.value })) setStatus("尚未连接服务器。");
  });
  ui.roomCode.addEventListener("keydown", (event) => {
    if (event.key === "Enter") ui.join.click();
  });
  ui.name.addEventListener("keydown", (event) => {
    if (event.key === "Enter") ui.create.click();
  });
  ui.ready.addEventListener("click", () => {
    ensureAudio();
    send({ t: "ready", ready: true });
  });
  ui.start.addEventListener("click", () => {
    ensureAudio();
    const message = { t: "start" };
    if (app.capabilities && app.capabilities.pulse && app.maps.length > 1) message.map = ui.mapSelect.value;
    send(message);
  });
  ui.addBot.addEventListener("click", () => {
    send({ t: "addBot" });
  });
  window.addEventListener("keydown", handleKeyDown, { passive: false });
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", () => {
    app.heldDirs = [];
    if (app.game && app.game.status === "playing") syncDirection(false);
  });
}

window.__TIDEMARK_DEBUG__ = {
  get version() { return app.welcome ? app.welcome.version : null; },
  get state() { return app.game; },
  get room() { return app.room ? app.room.room : app.welcome ? app.welcome.room : null; },
  get playerId() { return app.welcome ? app.welcome.you : null; },
  get status() { return app.room ? app.room.status : null; },
  get capabilities() { return app.capabilities; },
  get lastEvents() { return app.lastEvents.slice(); },
  get tokenStored() { return Boolean(app.token); },
};

startRealtimeUi();
connect();
requestAnimationFrame(draw);
