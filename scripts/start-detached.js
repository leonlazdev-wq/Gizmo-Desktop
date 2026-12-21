#!/usr/bin/env node
/**
 * Launches Gizmo Desktop detached from the terminal so closing the terminal
 * window never shuts down the desktop app.
 */
const path = require("node:path");
const fs = require("node:fs");
const { spawn, execFileSync } = require("node:child_process");

const appDir = path.resolve(__dirname, "..");

// 1. Ensure Electron binary exists (handles npm ignore-scripts=true automatically)
execFileSync(process.execPath, [path.join(__dirname, "ensure-electron.js")], {
  cwd: appDir,
  stdio: "inherit",
});

// 2. Build renderer if dist/ is missing or --build was requested
const distIndex = path.join(appDir, "dist", "index.html");
if (!fs.existsSync(distIndex) || process.argv.includes("--build")) {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  execFileSync(npmCmd, ["run", "build:renderer"], { cwd: appDir, stdio: "inherit" });
}

// 3. Resolve exact Electron binary path
const electronBinary = require(path.join(appDir, "node_modules", "electron"));
const extraArgs = process.argv.slice(2).filter((a) => a !== "--build");

const child = spawn(electronBinary, [appDir, ...extraArgs], {
  cwd: appDir,
  detached: true,
  stdio: "ignore",
  env: {
    ...process.env,
    ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
  },
});

child.unref();
console.log("Gizmo Desktop launched in the background (PID " + child.pid + "). You can close this terminal safely.");
