#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION, RULES } from "../src/shared/version.js";
import { MAPS } from "../src/shared/maps.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = path.join(ROOT, "evidence");
const checks = [];
const failures = [];

function check(label, condition, detail) {
  const ok = Boolean(condition);
  checks.push({ label, ok, detail: detail || null });
  if (!ok) failures.push(label + (detail ? ": " + detail : ""));
  console.log((ok ? "PASS" : "FAIL") + " " + label + (detail ? " - " + detail : ""));
}

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), "utf8");
}

function git(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function gitMaybe(args) {
  try {
    return { ok: true, value: git(args) };
  } catch (error) {
    return { ok: false, value: null };
  }
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

const pkg = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
const inventory = JSON.parse(read("inventory.json"));

check("package.json version matches VERSION", pkg.version === VERSION, VERSION + " / " + pkg.version);
check("package-lock version matches VERSION", lock.version === VERSION, String(lock.version));
check("inventory schema", inventory.schema === "clawhunt.asset-inventory/1", String(inventory.schema));
check("inventory version matches", inventory.version === VERSION, String(inventory.version));
check("this order contains 1 set", inventory.thisOrder && inventory.thisOrder.sets === 1, String(inventory.thisOrder && inventory.thisOrder.sets));
const versionIds = (inventory.thisOrder && inventory.thisOrder.versions || []).map((item) => item.id);
check("inventory lists both versions", versionIds.includes("v0.1.0") && versionIds.includes("v0.2.0"), versionIds.join(", "));
check("inventory maps match maps.js", JSON.stringify(inventory.thisOrder.maps) === JSON.stringify(Object.keys(MAPS)), String(inventory.thisOrder.maps));
check("inventory map count is 3", inventory.thisOrder.maps.length === RULES.maps.length && RULES.maps.length === 3);
check("inventory player range is 2-4", inventory.thisOrder.players && inventory.thisOrder.players.min === 2 && inventory.thisOrder.players.max === 4);
check("inventory code license is MIT", inventory.thisOrder.license && inventory.thisOrder.license.code === "MIT");
check("inventory content license is CC0-1.0", inventory.thisOrder.license && inventory.thisOrder.license.content === "CC0-1.0");
check("runtime dependency is only ws", JSON.stringify(pkg.dependencies) === JSON.stringify({ ws: "8.23.4" }));
check("no dev dependencies", !pkg.devDependencies || Object.keys(pkg.devDependencies).length === 0);
check("inventory marks no stock after this order", inventory.availability && inventory.availability.stockAfterThisOrder === 0);
check("inventory additional capacity is 1/72h", inventory.availability && inventory.availability.additionalWithin72h === 1);
check("inventory sustained capacity is 2/week", inventory.availability && inventory.availability.sustainedPerWeek === 2);

for (const file of [
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "CONTENT-LICENSE.md",
  "THIRD_PARTY_NOTICES.md",
  "inventory.json",
  "manifest.sha256",
  "docs/DELIVERY.md",
  "docs/DESIGN.md",
  "docs/SOURCES.md",
  "docs/ACCEPTANCE.md",
  "src/shared/version.js",
  "src/shared/maps.js",
  "src/shared/core.js",
  "src/shared/bot.js",
  "src/server/server.js",
  "public/index.html",
  "public/client.js",
  "tools/e2e.js",
  "tools/browser-smoke.js",
]) {
  check("required file " + file, fs.existsSync(path.join(ROOT, file)));
}

const manifestPath = path.join(ROOT, "manifest.sha256");
if (fs.existsSync(manifestPath)) {
  const lines = read("manifest.sha256").split("\n").filter(Boolean);
  let hashesOk = true;
  let evidenceListed = false;
  let manifestCovers = true;
  const entries = new Map();
  for (const line of lines) {
    const match = line.match(/^([0-9a-f]{64})  (.+)$/);
    if (!match) {
      hashesOk = false;
      continue;
    }
    const relative = match[2];
    entries.set(relative, match[1]);
    if (relative.startsWith("evidence/")) evidenceListed = true;
    const target = path.join(ROOT, relative);
    if (!fs.existsSync(target) || sha256(target) !== match[1]) hashesOk = false;
  }
  for (const required of ["package.json", "src/shared/core.js", "docs/DELIVERY.md", "inventory.json", "tests/core.test.js", "tools/e2e.js"]) {
    if (!entries.has(required)) manifestCovers = false;
  }
  check("manifest hashes match files", hashesOk, lines.length + " entries");
  check("manifest excludes evidence", !evidenceListed);
  check("manifest covers core deliverables", manifestCovers);
} else {
  check("manifest exists", false);
}

const inside = gitMaybe(["rev-parse", "--is-inside-work-tree"]);
check("git work tree is available", inside.ok && inside.value === "true");
const branch = gitMaybe(["rev-parse", "--abbrev-ref", "HEAD"]);
check("current branch is main", branch.ok && branch.value === "main", String(branch.value));
const tag1 = gitMaybe(["rev-parse", "-q", "--verify", "refs/tags/v0.1.0"]);
const tag2 = gitMaybe(["rev-parse", "-q", "--verify", "refs/tags/v0.2.0"]);
check("tag v0.1.0 exists", tag1.ok);
check("tag v0.2.0 exists", tag2.ok);
const v1Pkg = gitMaybe(["show", "v0.1.0:package.json"]);
const v2Pkg = gitMaybe(["show", "v0.2.0:package.json"]);
check("v0.1.0 tag package version", v1Pkg.ok && JSON.parse(v1Pkg.value).version === "0.1.0");
check("v0.2.0 tag package version", v2Pkg.ok && JSON.parse(v2Pkg.value).version === "0.2.0");
const v1Core = gitMaybe(["show", "v0.1.0:src/shared/version.js"]);
const v2Core = gitMaybe(["show", "v0.2.0:src/shared/version.js"]);
check("v0.1.0 tag engine version", v1Core.ok && v1Core.value.includes('VERSION = "0.1.0"'));
check("v0.2.0 tag engine version", v2Core.ok && v2Core.value.includes('VERSION = "0.2.0"'));
const anc1 = gitMaybe(["merge-base", "--is-ancestor", "v0.1.0", "HEAD"]);
const anc2 = gitMaybe(["merge-base", "--is-ancestor", "v0.2.0", "HEAD"]);
check("v0.1.0 is an ancestor of HEAD", anc1.ok);
check("v0.2.0 is an ancestor of HEAD", anc2.ok);

let testedCommit = null;
try {
  testedCommit = git(["rev-parse", "HEAD"]);
} catch (error) {
  testedCommit = null;
}

const report = {
  suite: "tidemark-inventory-check",
  version: VERSION,
  testedCommit,
  testedAt: new Date().toISOString(),
  checks,
  failures,
  pass: failures.length === 0,
};
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
fs.writeFileSync(path.join(EVIDENCE_DIR, "inventory-check.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log((failures.length === 0 ? "inventory OK" : "inventory FAILED: " + failures.length + " failure(s)"));
if (failures.length > 0) process.exitCode = 1;
