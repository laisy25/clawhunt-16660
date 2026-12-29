import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { VERSION, RULES } from "../src/shared/version.js";
import { MAPS } from "../src/shared/maps.js";
import { getMap } from "../src/shared/core.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), "utf8");
}

function exists(relative) {
  return fs.existsSync(path.join(ROOT, relative));
}

test("package metadata, engine version and dependency set agree", () => {
  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  assert.equal(VERSION, "0.2.0");
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.type, "module");
  assert.equal(pkg.engines.node, ">=20");
  assert.deepEqual(pkg.dependencies, { ws: "8.23.4" });
  assert.ok(!pkg.devDependencies || Object.keys(pkg.devDependencies).length === 0);
  assert.equal(lock.version, VERSION);
  assert.deepEqual(Object.keys(lock.packages || {}).sort(), ["", "node_modules/ws"]);
  assert.equal(RULES.capacity, 4);
  assert.equal(RULES.minPlayers, 2);
  assert.equal(RULES.pulse, true);
  assert.equal(RULES.reconnect, true);
  assert.equal(RULES.botFill, true);
  assert.equal(RULES.reconnectGraceTicks, 600);
  assert.equal(RULES.pulseCooldownTicks, 120);
  assert.equal(RULES.pulseStunTicks, 20);
  assert.equal(RULES.pulseRadius, 2);
});

test("the release maps are 19x13 with four docks and three nodes", () => {
  assert.deepEqual(Object.keys(MAPS), ["harbor", "breakwater", "sandbar"]);
  for (const id of Object.keys(MAPS)) {
    const map = getMap(id);
    assert.equal(map.width, 19);
    assert.equal(map.height, 13);
    assert.equal(Object.keys(map.docks).length, 4);
    assert.equal(map.nodes.length, 3);
  }
});

test("delivery, design, provenance and acceptance documents are present", () => {
  for (const file of [
    "README.md",
    "CHANGELOG.md",
    "LICENSE",
    "CONTENT-LICENSE.md",
    "THIRD_PARTY_NOTICES.md",
    "package.json",
    "package-lock.json",
    "manifest.sha256",
    "inventory.json",
    ".gitattributes",
    "docs/DESIGN.md",
    "docs/DELIVERY.md",
    "docs/SOURCES.md",
    "docs/ACCEPTANCE.md",
    "src/shared/version.js",
    "src/shared/maps.js",
    "src/shared/core.js",
    "src/shared/bot.js",
    "src/server/server.js",
    "src/server/main.js",
    "src/server/hash.js",
    "public/index.html",
    "public/styles.css",
    "public/client.js",
    "public/assets/logo.svg",
    "public/assets/favicon.svg",
    "tests/core.test.js",
    "tests/bot.test.js",
    "tests/server.test.js",
    "tests/structure.test.js",
    "tools/e2e.js",
    "tools/bot-client.js",
    "tools/browser-smoke.js",
    "tools/verify-inventory.js",
    "tools/verify-provenance.js",
    "tools/replay-fixture.js",
    "tools/make-manifest.js",
  ]) {
    assert.ok(exists(file), "missing " + file);
  }
});

test("licenses and source statements cover the required rights", () => {
  const license = read("LICENSE");
  const contentLicense = read("CONTENT-LICENSE.md");
  const notices = read("THIRD_PARTY_NOTICES.md");
  const sources = read("docs/SOURCES.md");
  assert.match(license, /MIT License/);
  assert.match(license, /Permission is hereby granted/);
  assert.match(contentLicense, /CC0 1\.0/);
  assert.match(contentLicense, /Creative Commons Legal Code/);
  assert.match(notices, /Node\.js/);
  assert.match(notices, /`ws`/);
  assert.match(notices, /Chrome/);
  assert.match(sources, /AI/);
  assert.match(sources, /training/i);
  assert.match(sources, /modification/i);
  assert.match(sources, /MIT/);
  assert.match(sources, /CC0/);
  assert.match(sources, /No real production data/i);
  assert.match(sources, /https:\/\/github\.com\/laisy25\/clawhunt-16660/);
});

test("README and delivery documents describe the two versions and supply", () => {
  const readme = read("README.md");
  assert.match(readme, /TIDEMARK/);
  assert.match(readme, /v0\.1\.0/);
  assert.match(readme, /v0\.2\.0/);
  assert.match(readme, /2–4/);
  assert.match(readme, /pulse/i);
  assert.match(readme, /reconnect/i);
  assert.match(readme, /inventory\.json/);
  assert.match(readme, /MIT/);
  assert.match(readme, /CC0/);
  assert.match(readme, /https:\/\/github\.com\/laisy25\/clawhunt-16660/);
  const delivery = read("docs/DELIVERY.md");
  assert.match(delivery, /delivery structure and file formats/i);
  assert.match(delivery, /stock after this order: 0/i);
  assert.match(delivery, /one set/i);
  assert.match(delivery, /1 set per 72 hours/i);
});

test("inventory is one set with honest availability and boundaries", () => {
  const inventory = JSON.parse(read("inventory.json"));
  assert.equal(inventory.schema, "clawhunt.asset-inventory/1");
  assert.equal(inventory.version, "0.2.0");
  assert.equal(inventory.thisOrder.sets, 1);
  assert.deepEqual(inventory.thisOrder.maps, ["harbor", "breakwater", "sandbar"]);
  assert.equal(inventory.thisOrder.players.min, 2);
  assert.equal(inventory.thisOrder.players.max, 4);
  assert.equal(inventory.thisOrder.license.code, "MIT");
  assert.equal(inventory.thisOrder.license.content, "CC0-1.0");
  assert.equal(inventory.thisOrder.externalRuntimeAssets, 0);
  assert.deepEqual(
    inventory.thisOrder.versions.map((item) => item.id),
    ["v0.1.0", "v0.2.0"],
  );
  assert.ok(inventory.thisOrder.versions.every((item) => item.runnable === true));
  assert.equal(inventory.availability.stockAfterThisOrder, 0);
  assert.equal(inventory.availability.additionalWithin72h, 1);
  assert.equal(inventory.availability.sustainedPerWeek, 2);
  assert.match(inventory.availability.noStockClaim, /not.*stock|不.*现货|库存/i);
  assert.match(inventory.boundaries.excluded.join(" "), /trajectory|轨迹/i);
});

test("manifest matches every core file and excludes evidence", () => {
  const manifest = read("manifest.sha256").split("\n").filter(Boolean);
  const entries = new Map();
  for (const line of manifest) {
    const match = line.match(/^([0-9a-f]{64})  (.+)$/);
    assert.ok(match, "malformed manifest line: " + line);
    entries.set(match[2], match[1]);
    assert.ok(!match[2].startsWith("evidence/"), "evidence must not be in manifest");
    const target = path.join(ROOT, match[2]);
    assert.ok(fs.existsSync(target), "manifest target missing: " + match[2]);
    const digest = crypto.createHash("sha256").update(fs.readFileSync(target)).digest("hex");
    assert.equal(digest, match[1], "manifest hash mismatch: " + match[2]);
  }
  for (const file of [
    "package.json",
    "package-lock.json",
    "README.md",
    "LICENSE",
    "CONTENT-LICENSE.md",
    "inventory.json",
    "docs/DESIGN.md",
    "docs/DELIVERY.md",
    "docs/SOURCES.md",
    "docs/ACCEPTANCE.md",
    "src/shared/core.js",
    "src/shared/bot.js",
    "src/server/server.js",
    "public/client.js",
    "tests/core.test.js",
    "tools/e2e.js",
  ]) {
    assert.ok(entries.has(file), "manifest must cover " + file);
  }
});

test("browser files contain no external resource URLs and no third-party media", () => {
  const allowed = /https?:\/\/(?:www\.w3\.org\/2000\/svg|github\.com\/websockets\/ws)/;
  for (const file of [
    "public/index.html",
    "public/styles.css",
    "public/client.js",
    "public/assets/logo.svg",
    "public/assets/favicon.svg",
  ]) {
    const urls = read(file).match(/https?:\/\/[^\s"'<>)]+/g) || [];
    for (const url of urls) assert.match(url, allowed, "unexpected external URL in " + file + ": " + url);
  }
  const media = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const relative = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) walk(relative);
      else if (/\.(woff2?|ttf|otf|mp3|wav|ogg|jpg|jpeg|gif|webp)$/i.test(entry.name)) media.push(relative);
    }
  };
  walk("public");
  assert.deepEqual(media, []);
});

test("new server and client code is present for the release features", () => {
  const server = read("src/server/server.js");
  const client = read("public/client.js");
  const core = read("src/shared/core.js");
  assert.match(server, /chooseBotInput/);
  assert.match(server, /disconnectGraceTicks/);
  assert.match(server, /"resume"/);
  assert.match(server, /"addBot"/);
  assert.match(client, /reconnect/);
  assert.match(client, /action: "pulse"/);
  assert.match(client, /__TIDEMARK_DEBUG__/);
  assert.match(core, /pulseCooldownTicks/);
  assert.match(core, /pulseStunTicks/);
});
