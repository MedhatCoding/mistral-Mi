"use strict";
const fs = require("node:fs");
const vm = require("node:vm");

const targets = [
  [".github/workflows/picks-relay.yml", "cat > picks_body.js <<'PICKS_EOF'", "PICKS_EOF"],
  [".github/workflows/paper-bot.yml", "cat > bot_body.js <<'BOT_EOF'", "BOT_EOF"],
  [".github/workflows/live-relay.yml", "cat > mansa_live.js <<'MANSA_EOF'", "MANSA_EOF"],
  [".github/workflows/live-relay.yml", "cat > idxall_build.js <<'IXALL_EOF'", "IXALL_EOF"],
  [".github/workflows/live-relay.yml", "cat > need_patch.js <<'PATCH_EOF'", "PATCH_EOF"],
  [".github/workflows/live-relay.yml", "cat > merge_patch.js <<'MERGE_EOF'", "MERGE_EOF"]
];

for (const [file, startMarker, endMarker] of targets) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const start = lines.findIndex(line => line.includes(startMarker));
  if (start < 0) throw new Error("Missing heredoc start: " + file + " / " + startMarker);
  const end = lines.findIndex((line, i) => i > start && line.trim() === endMarker);
  if (end < 0) throw new Error("Missing heredoc end: " + file + " / " + endMarker);
  const code = lines.slice(start + 1, end).map(line => line.startsWith("          ") ? line.slice(10) : line).join("\n");
  new vm.Script(code, { filename: file + " :: " + startMarker });
  console.log("syntax OK: " + file + " / " + startMarker);
}
