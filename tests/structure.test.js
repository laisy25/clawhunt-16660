import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/shared/version.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), "utf8");
}

test("package metadata and version agree", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.type, "module");
  assert.equal(pkg.engine || pkg.engines.node, ">=20");
  assert.equal(pkg.dependencies.ws, "8.23.4");
  assert.ok(fs.existsSync(path.join(ROOT, "package-lock.json")));
});

test("required repository files exist", () => {
  for (const file of [
    "README.md",
    "LICENSE",
    "CONTENT-LICENSE.md",
    "THIRD_PARTY_NOTICES.md",
    "package.json",
    "package-lock.json",
    ".gitattributes",
    "public/index.html",
    "public/styles.css",
    "public/client.js",
    "public/assets/logo.svg",
    "public/assets/favicon.svg",
    "src/shared/core.js",
    "src/shared/maps.js",
    "src/shared/version.js",
    "src/server/server.js",
    "src/server/main.js",
    "src/server/hash.js",
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), "missing " + file);
  }
});

test("licenses identify MIT code and CC0 content", () => {
  assert.match(read("LICENSE"), /MIT License/);
  assert.match(read("LICENSE"), /Permission is hereby granted/);
  assert.match(read("CONTENT-LICENSE.md"), /CC0 1\.0/);
  assert.match(read("CONTENT-LICENSE.md"), /Creative Commons Legal Code/);
  assert.match(read("THIRD_PARTY_NOTICES.md"), /`ws`/);
  assert.match(read("THIRD_PARTY_NOTICES.md"), /MIT/);
});

test("browser files do not reference external resources", () => {
  const allowed = /https?:\/\/(www\.w3\.org\/2000\/svg|github\.com\/websockets\/ws)/;
  for (const file of ["public/index.html", "public/styles.css", "public/client.js", "public/assets/logo.svg", "public/assets/favicon.svg"]) {
    const content = read(file);
    const urls = content.match(/https?:\/\/[^\s"'<>)]+/g) || [];
    for (const url of urls) {
      assert.match(url, allowed, "unexpected external URL in " + file + ": " + url);
    }
  }
});

test("v0.1 documents the honest feature set", () => {
  const readme = read("README.md");
  assert.match(readme, /Version 0\.1\.0/);
  assert.match(readme, /2 players/);
  assert.match(readme, /15×11/);
  assert.match(readme, /No pulse and no reconnect/);
});
