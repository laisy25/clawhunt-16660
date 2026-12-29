export const VERSION = "0.2.0";

export const RULES = Object.freeze({
  capacity: 4,
  minPlayers: 2,
  tickRate: 20,
  tickMs: 50,
  moveEveryTicks: 2,
  scoreCap: 5,
  turnTicks: 3600,
  respawnTicks: 80,
  mapWidth: 19,
  mapHeight: 13,
  pulse: true,
  pulseCooldownTicks: 120,
  pulseStunTicks: 20,
  pulseRadius: 2,
  reconnect: true,
  reconnectGraceTicks: 600,
  botFill: true,
  maps: Object.freeze(["harbor", "breakwater", "sandbar"]),
});

export const DIRS = Object.freeze({
  north: Object.freeze({ x: 0, y: -1 }),
  south: Object.freeze({ x: 0, y: 1 }),
  west: Object.freeze({ x: -1, y: 0 }),
  east: Object.freeze({ x: 1, y: 0 }),
});

export const VALID_DIRS = Object.freeze([...Object.keys(DIRS), "stop"]);
