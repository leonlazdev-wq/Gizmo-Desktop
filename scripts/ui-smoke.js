const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const electron = require("electron");

const root = path.resolve(__dirname, "..");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-ui-smoke-"));
const profile = path.join(temporary, "profile");
fs.mkdirSync(profile);
let status = 1;
try {
  const args = [];
  if (process.platform === "linux" && process.env.DISPLAY) args.push("--ozone-platform=x11");
  args.push(path.join(root, "ui-smoke", "main.cjs"));
  const result = spawnSync(electron, args, {
    cwd: root, env: { ...process.env, GIZMO_UI_SMOKE_PROFILE: profile }, stdio: "inherit", timeout: 45000,
  });
  if (result.error) console.error(result.error.message);
  status = result.status ?? 1;
} finally {
  try { fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  catch { console.warn("Could not remove temporary UI test profile: " + temporary); }
}
process.exitCode = status;
