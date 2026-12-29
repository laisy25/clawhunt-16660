import { RULES } from "./version.js";
import { getMap } from "./core.js";

const DIR_ORDER = [
  ["north", { x: 0, y: -1 }],
  ["south", { x: 0, y: 1 }],
  ["west", { x: -1, y: 0 }],
  ["east", { x: 1, y: 0 }],
];

function coordKey(x, y) {
  return x + "," + y;
}

function bfs(map, start, blocked) {
  const distances = new Map();
  const firstStep = new Map();
  const startKey = coordKey(start.x, start.y);
  distances.set(startKey, 0);
  const queue = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head];
    const cellKey = coordKey(cell.x, cell.y);
    const distance = distances.get(cellKey);
    for (const [direction, delta] of DIR_ORDER) {
      const nx = cell.x + delta.x;
      const ny = cell.y + delta.y;
      const nextKey = coordKey(nx, ny);
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      if (map.wallSet.has(nextKey) || blocked.has(nextKey)) continue;
      if (distances.has(nextKey)) continue;
      distances.set(nextKey, distance + 1);
      firstStep.set(nextKey, cellKey === startKey ? direction : firstStep.get(cellKey));
      queue.push({ x: nx, y: ny });
    }
  }
  return { distances, firstStep };
}

function candidateStep(map, start, candidates, blocked) {
  const { distances, firstStep } = bfs(map, start, blocked);
  let best = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const key = coordKey(candidate.x, candidate.y);
    const distance = distances.get(key);
    if (distance === undefined) continue;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { target: candidate, distance };
    }
  }
  if (!best) return null;
  const targetKey = coordKey(best.target.x, best.target.y);
  if (best.distance === 0) return { dir: "stop", target: best.target, distance: 0 };
  return { dir: firstStep.get(targetKey) || "stop", target: best.target, distance: best.distance };
}

export function chooseBotInput(state, playerId) {
  if (!state || state.status !== "playing") return { dir: "stop" };
  const player = state.players.find((item) => item.id === playerId);
  if (!player) return { dir: "stop" };
  if (state.tick < (player.stunnedUntilTick || 0)) return { dir: "stop" };

  let action = null;
  if (RULES.pulse && state.tick >= (player.pulseReadyAt || 0)) {
    const nearOpponent = state.players.some((other) => {
      if (other.id === player.id) return false;
      return Math.abs(other.x - player.x) + Math.abs(other.y - player.y) <= RULES.pulseRadius;
    });
    if (nearOpponent) action = "pulse";
  }

  const map = getMap(state.mapId);
  const start = { x: player.x, y: player.y };
  const candidates = [];
  if (player.carrying) {
    candidates.push(map.docks[player.slot]);
  } else {
    const activeNodes = state.nodes.filter((node) => node.active);
    for (const node of activeNodes) candidates.push({ x: node.x, y: node.y });
    if (candidates.length === 0) {
      for (const node of state.nodes) candidates.push({ x: node.x, y: node.y });
    }
  }
  if (candidates.length === 0) {
    return action ? { dir: "stop", action } : { dir: "stop" };
  }

  const blocked = new Set();
  for (const other of state.players) {
    if (other.id === player.id) continue;
    blocked.add(coordKey(other.x, other.y));
  }
  let step = candidateStep(map, start, candidates, blocked);
  if (!step) step = candidateStep(map, start, candidates, new Set());
  if (!step) {
    return action ? { dir: "stop", action } : { dir: "stop" };
  }
  return action ? { dir: step.dir, action } : { dir: step.dir };
}
