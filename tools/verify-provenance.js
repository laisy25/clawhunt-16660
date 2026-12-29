#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/shared/version.js";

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

function walkText(dir, relativeBase, files) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "evidence") continue;
    const full = path.join(dir, entry.name);
    const relative = path.posix.join(relativeBase, entry.name);
    if (entry.isDirectory()) {
      walkText(full, relative, files);
    } else if (entry.isFile() && /\.(js|mjs|json|md|txt|html|css|svg|gitattributes|gitignore)$/.test(entry.name)) {
      files.push(relative);
    }
  }
}

const pkg = JSON.parse(read("package.json"));
const inventory = JSON.parse(read("inventory.json"));

check("version is 0.2.0", VERSION === "0.2.0");
check("only declared runtime dependency is ws", JSON.stringify(pkg.dependencies) === JSON.stringify({ ws: "8.23.4" }));
check("no dev dependencies are declared", !pkg.devDependencies || Object.keys(pkg.devDependencies).length === 0);
check("MIT code license is present", /MIT License/.test(read("LICENSE")) && /Permission is hereby granted/.test(read("LICENSE")));
check("CC0 content license is present", /CC0 1\.0/.test(read("CONTENT-LICENSE.md")) && /Creative Commons Legal Code/.test(read("CONTENT-LICENSE.md")));
check("third-party notices name Node.js, ws and Chrome", /Node\.js/.test(read("THIRD_PARTY_NOTICES.md")) && /`ws`/.test(read("THIRD_PARTY_NOTICES.md")) && /Chrome/.test(read("THIRD_PARTY_NOTICES.md")));
check("SOURCES states AI training/evaluation permission", /AI/.test(read("docs/SOURCES.md")) && /training/i.test(read("docs/SOURCES.md")) && /MIT/.test(read("docs/SOURCES.md")) && /CC0/.test(read("docs/SOURCES.md")));
check("README states the public repository", /https:\/\/github\.com\/laisy25\/clawhunt-16660/.test(read("README.md")));
check("inventory stock count is honest (0 after this order)", inventory.availability && inventory.availability.stockAfterThisOrder === 0);
check("inventory claims no extra stock", /not.*stock|不.*现货|库存/i.test(read("inventory.json")));

const files = [];
walkText(ROOT, "", files);
const textFiles = files.filter(
  (relative) => !relative.startsWith("manifest.sha256") && relative !== "tools/verify-provenance.js",
);
const forbidden = [
  { label: "local Windows user path", regex: /[A-Za-z]:\\Users\\/i },
  { label: "unix user home path", regex: /\/(?:Users|home)\/[A-Za-z0-9._-]+\// },
  { label: "openai secret prefix", regex: /\bsk-[A-Za-z0-9]{20,}/ },
  { label: "clawhunt token prefix", regex: /\bcph_[A-Za-z0-9]+/i },
  { label: "github token prefix", regex: /\bgh[opsu]_[A-Za-z0-9]{20,}/ },
  { label: "private key block", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: "webhook secret field", regex: /webhook_secret/i },
];
let clean = true;
for (const relative of textFiles) {
  const content = read(relative);
  for (const item of forbidden) {
    if (item.regex.test(content)) {
      clean = false;
      check("no " + item.label + " in " + relative, false);
    }
  }
}
check("no obvious credentials or personal paths in text files", clean, textFiles.length + " files scanned");

const browserFiles = ["public/index.html", "public/styles.css", "public/client.js", "public/assets/logo.svg", "public/assets/favicon.svg"];
const allowedUrl = /https?:\/\/(?:www\.w3\.org\/2000\/svg|github\.com\/websockets\/ws)/;
let noExternal = true;
for (const relative of browserFiles) {
  const urls = read(relative).match(/https?:\/\/[^\s"'<>)]+/g) || [];
  for (const url of urls) {
    if (!allowedUrl.test(url)) {
      noExternal = false;
      check("browser file has no external URL: " + relative + " " + url, false);
    }
  }
}
check("browser files contain no external resource URLs", noExternal);
check("no third-party image/audio/font files are present", !fs.readdirSync(path.join(ROOT, "public"), { recursive: true }).some((entry) => /\.(woff2?|ttf|otf|mp3|wav|ogg|jpg|jpeg|gif|webp)$/i.test(String(entry))));
check("no package-lock dependency other than ws", Object.keys(JSON.parse(read("package-lock.json")).packages || {}).every((key) => key === "" || key === "node_modules/ws"));

let testedCommit = null;
try {
  testedCommit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
} catch (error) {
  testedCommit = null;
}

const report = {
  suite: "tidemark-provenance-check",
  version: VERSION,
  testedCommit,
  testedAt: new Date().toISOString(),
  checks,
  failures,
  pass: failures.length === 0,
};
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
fs.writeFileSync(path.join(EVIDENCE_DIR, "provenance-check.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(failures.length === 0 ? "provenance OK" : "provenance FAILED: " + failures.length + " failure(s)");
if (failures.length > 0) process.exitCode = 1;
