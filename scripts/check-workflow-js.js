"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const workflows = [
  ".github/workflows/live-relay.yml",
  ".github/workflows/picks-relay.yml",
  ".github/workflows/paper-bot.yml"
];
let checked = 0;
let failed = false;

for (const workflow of workflows) {
  const source = fs.readFileSync(workflow, "utf8");
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^\s*cat > ([^ ]+\.js) <<'([A-Z0-9_]+)'\s*$/);
    if (!match) continue;
    const [, filename, marker] = match;
    const body = [];
    let found = false;
    for (i = i + 1; i < lines.length; i++) {
      if (lines[i].trim() === marker) { found = true; break; }
      body.push(lines[i].replace(/^ {10}/, ""));
    }
    if (!found) {
      console.error(workflow + ": missing heredoc terminator for " + filename);
      failed = true;
      continue;
    }
    const temp = path.join(os.tmpdir(), "workflow-js-" + process.pid + "-" + checked + ".js");
    fs.writeFileSync(temp, body.join("\n"));
    const result = spawnSync(process.execPath, ["--check", temp], { encoding: "utf8" });
    checked++;
    if (result.status !== 0) {
      console.error(workflow + " :: " + filename + "\n" + (result.stderr || result.stdout));
      failed = true;
    }
    fs.rmSync(temp, { force: true });
  }
}
if (!checked) {
  console.error("No embedded JavaScript heredocs were found.");
  process.exit(1);
}
if (failed) process.exit(1);
console.log("Embedded workflow JavaScript syntax: " + checked + " blocks passed.");
