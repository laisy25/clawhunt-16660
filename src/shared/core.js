import { VERSION, RULES, DIRS, VALID_DIRS } from "./version.js";
import { MAPS } from "./maps.js";

const mapCache = new Map();
const DIR_SET = new Set(VALID_DIRS);

function coordKey(x, y) {
  return x + "," + y;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function reachable(map, start, targets) {
  const seen = new Set([coordKey(start.x, start.y)]);
  const queue = [start];
  const targetKeys = new Set(targets.map((t) => coordKey(t.x, t.y)));
  let found = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head];
    if (targetKeys.has(coordKey(cell.x, cell.y))) found += 1;
    for (const dir of Object.values(DIRS)) {
      const nx = cell.x + dir.x;
      const ny = cell.y + dir.y;
      const key = coordKey(nx, ny);
      if (seen.has(key) || map.wallSet.has(key)) continue;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      seen.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  return found === targetKeys.size;
}

export function getMap(mapId) {
  if (mapCache.has(mapId)) return mapCache.get(mapId);
  const def = MAPS[mapId];
  assert(def, "Unknown map: " + mapId);
  const rows = def.rows;
  assert(Array.isArray(rows) && rows.length === RULES.mapHeight, "Map height must be " + RULES.mapHeight + ": " + mapId);
  const width = rows[0].length;
  assert(width === RULES.mapWidth, "Map width must be " + RULES.mapWidth + ": " + mapId);

  const walls = [];
  const wallSet = new Set();
  const docks = {};
  const nodes = [];
  for (let y = 0; y < rows.length; y += 1) {
    assert(rows[y].length === width, "Map row width mismatch: " + mapId + " row " + y);
    for (let x = 0; x < width; x += 1) {
      const ch = rows[y][x];
      if (ch === "#") {
        walls.push({ x, y });
        wallSet.add(coordKey(x, y));
      } else if (ch === ".") {
        // floor
      } else if (ch >= "A" && ch <= "Z") {
        const slot = ch.charCodeAt(0) - 64;
        assert(!docks[slot], "Duplicate dock " + ch + ": " + mapId);
        docks[slot] = { x, y };
      } else if (ch >= "1" && ch <= "9") {
        nodes.push({ x, y });
      } else {
        throw new Error("Unknown map cell '" + ch + "' in " + mapId);
      }
    }
  }

  for (let x = 0; x < width; x += 1) {
    assert(rows[0][x] === "#" && rows[rows.length - 1][x] === "#", "Map border must be wall: " + mapId);
  }
  for (let y = 0; y < rows.length; y += 1) {
    assert(rows[y][0] === "#" && rows[y][width - 1] === "#", "Map border must be wall: " + mapId);
  }

  assert(nodes.length === 3, "Map needs exactly 3 core nodes: " + mapId);
  assert(Object.keys(docks).length === RULES.capacity, "Map dock count must equal capacity " + RULES.capacity + ": " + mapId);
  for (let slot = 1; slot <= RULES.capacity; slot += 1) {
    assert(docks[slot], "Missing dock for slot " + slot + ": " + mapId);
    for (const node of nodes) {
      assert(reachable({ width, height: rows.length, wallSet }, docks[slot], [node]), "Dock " + slot + " cannot reach node in " + mapId);
    }
  }
  for (const node of nodes) {
    assert(!wallSet.has(coordKey(node.x, node.y)), "Node overlaps wall: " + mapId);
  }

  const parsed = {
    id: def.id,
    title: def.title,
    rows,
    width,
    height: rows.length,
    walls,
    wallSet,
    docks,
    nodes,
  };
  mapCache.set(mapId, parsed);
  return parsed;
}

export function isWall(map, x, y) {
  return x < 0 || y < 0 || x >= map.width || y >= map.height || map.wallSet.has(coordKey(x, y));
}

export function createMatch(options) {
  const { mapId, seed, players } = options || {};
  const map = getMap(mapId);
  assert(Array.isArray(players), "players must be an array");
  assert(players.length >= RULES.minPlayers, "Not enough players");
  assert(players.length <= RULES.capacity, "Too many players");
  const slots = new Set();
  const ids = new Set();
  const ordered = [...players].sort((a, b) => a.slot - b.slot);
  for (const player of ordered) {
    assert(Number.isInteger(player.slot) && player.slot >= 1 && player.slot <= RULES.capacity, "Invalid player slot");
    assert(!slots.has(player.slot), "Duplicate player slot");
    assert(typeof player.id === "string" && player.id.length > 0, "Invalid player id");
    assert(!ids.has(player.id), "Duplicate player id");
    assert(map.docks[player.slot], "No dock for slot " + player.slot);
    slots.add(player.slot);
    ids.add(player.id);
  }

  return {
    version: VERSION,
    mapId,
    seed: Number.isInteger(seed) ? (seed >>> 0) : 0,
    tick: 0,
    status: "playing",
    players: ordered.map((player) => ({
      id: player.id,
      name: String(player.name || player.id),
      slot: player.slot,
      x: map.docks[player.slot].x,
      y: map.docks[player.slot].y,
      dir: "stop",
      carrying: false,
      score: 0,
      connected: true,
      isBot: Boolean(player.isBot),
      botControlled: Boolean(player.isBot),
      stunnedUntilTick: 0,
      pulseReadyAt: 0,
    })),
    nodes: map.nodes.map((node) => ({ x: node.x, y: node.y, active: true, respawnAt: null })),
    winner: null,
    endReason: null,
  };
}

export function snapshotFor(state) {
  return {
    version: state.version,
    mapId: state.mapId,
    seed: state.seed,
    tick: state.tick,
    status: state.status,
    winner: state.winner,
    endReason: state.endReason,
    scoreCap: RULES.scoreCap,
    turnTicks: RULES.turnTicks,
    players: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      slot: player.slot,
      x: player.x,
      y: player.y,
      dir: player.dir,
      carrying: player.carrying,
      score: player.score,
      connected: player.connected,
      isBot: player.isBot,
      botControlled: player.botControlled,
      stunnedUntilTick: player.stunnedUntilTick,
      pulseReadyAt: player.pulseReadyAt,
    })),
    nodes: state.nodes.map((node) => ({
      x: node.x,
      y: node.y,
      active: node.active,
      respawnAt: node.respawnAt,
    })),
  };
}

export function step(state, inputs = {}) {
  const events = [];
  if (state.status !== "playing") return events;
  const map = getMap(state.mapId);
  state.tick += 1;
  const tick = state.tick;

  for (const player of state.players) {
    const input = inputs[player.id];
    if (!input || typeof input.dir !== "string") continue;
    if (DIR_SET.has(input.dir)) player.dir = input.dir;
  }

  if (RULES.pulse) {
    const pulses = [];
    for (const player of state.players) {
      const input = inputs[player.id];
      if (!input || input.action !== "pulse") continue;
      if (tick < player.stunnedUntilTick) continue;
      if (tick < player.pulseReadyAt) continue;
      pulses.push(player);
    }
    for (const pulser of pulses) {
      pulser.pulseReadyAt = tick + RULES.pulseCooldownTicks;
      events.push({ type: "pulse", tick, player: pulser.id, x: pulser.x, y: pulser.y });
      for (const target of state.players) {
        if (target === pulser) continue;
        const distance = Math.abs(target.x - pulser.x) + Math.abs(target.y - pulser.y);
        if (distance > RULES.pulseRadius) continue;
        target.stunnedUntilTick = Math.max(target.stunnedUntilTick, tick + RULES.pulseStunTicks);
        events.push({ type: "stun", tick, by: pulser.id, player: target.id });
      }
    }
  }

  if (tick % RULES.moveEveryTicks === 0) {
    for (const player of state.players) {
      if (player.dir === "stop") continue;
      if (tick < player.stunnedUntilTick) continue;
      const delta = DIRS[player.dir];
      if (!delta) continue;
      const nx = player.x + delta.x;
      const ny = player.y + delta.y;
      if (isWall(map, nx, ny)) continue;
      if (state.players.some((other) => other !== player && other.x === nx && other.y === ny)) continue;
      player.x = nx;
      player.y = ny;
      events.push({ type: "move", tick, player: player.id, x: nx, y: ny });
    }
  }

  for (const node of state.nodes) {
    if (!node.active && tick >= node.respawnAt) {
      node.active = true;
      node.respawnAt = null;
      events.push({ type: "respawn", tick, x: node.x, y: node.y });
    }
  }

  for (const player of state.players) {
    const dock = map.docks[player.slot];
    if (player.carrying && player.x === dock.x && player.y === dock.y) {
      player.carrying = false;
      player.score += 1;
      events.push({ type: "deliver", tick, player: player.id, score: player.score });
    } else if (!player.carrying) {
      const node = state.nodes.find((item) => item.active && item.x === player.x && item.y === player.y);
      if (node) {
        node.active = false;
        node.respawnAt = tick + RULES.respawnTicks;
        player.carrying = true;
        events.push({ type: "pickup", tick, player: player.id, x: node.x, y: node.y });
      }
    }
  }

  const maxScore = Math.max(...state.players.map((player) => player.score));
  let winner = null;
  let reason = null;
  if (maxScore >= RULES.scoreCap) {
    const top = state.players.filter((player) => player.score === maxScore);
    winner = top.length === 1 ? top[0].id : "draw";
    reason = "score";
  } else if (tick >= RULES.turnTicks) {
    const top = state.players.filter((player) => player.score === maxScore);
    winner = top.length === 1 ? top[0].id : "draw";
    reason = "time";
  }
  if (winner) {
    state.status = "ended";
    state.winner = winner;
    state.endReason = reason;
    events.push({ type: "end", tick, winner, reason });
  }

  return events;
}
