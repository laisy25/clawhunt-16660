export const VERSION = "0.1.0";

export const RULES = Object.freeze({
  capacity: 2,
  minPlayers: 2,
  tickRate: 20,
  tickMs: 50,
  moveEveryTicks: 2,
  scoreCap: 5,
  turnTicks: 3600,
  respawnTicks: 80,
  mapWidth: 15,
  mapHeight: 11,
  pulse: false,
  reconnect: false,
  botFill: false,
  maps: Object.freeze(["harbor-15"]),
});

export const DIRS = Object.freeze({
  north: Object.freeze({ x: 0, y: -1 }),
  south: Object.freeze({ x: 0, y: 1 }),
  west: Object.freeze({ x: -1, y: 0 }),
  east: Object.freeze({ x: 1, y: 0 }),
});

export const VALID_DIRS = Object.freeze([...Object.keys(DIRS), "stop"]);
