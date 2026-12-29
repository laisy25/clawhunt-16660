#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = path.join(ROOT, "manifest.sha256");
const EXCLUDED_DIRS = new Set([".git", "node_modules", "evidence"]);
const EXCLUDED_FILES = new Set(["manifest.sha256"]);

function walk(dir, relativeBase, files) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), path.posix.join(relativeBase, entry.name), files);
    } else if (entry.isFile()) {
      const relative = path.posix.join(relativeBase, entry.name);
      if (EXCLUDED_FILES.has(relative)) continue;
      files.push(relative);
    }
  }
}

const files = [];
walk(ROOT, "", files);
files.sort();
const lines = [];
for (const relative of files) {
  const data = fs.readFileSync(path.join(ROOT, relative));
  const digest = crypto.createHash("sha256").update(data).digest("hex");
  lines.push(digest + "  " + relative);
}
fs.writeFileSync(OUTPUT, lines.join("\n") + "\n", "utf8");
console.log("manifest.sha256: " + lines.length + " files");
