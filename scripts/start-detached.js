#!/usr/bin/env node
/**
 * Launches Gizmo Desktop detached from the terminal so closing the terminal
 * window never shuts down the desktop app.
 */
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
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

// Keep the most recent launch's errors available after the terminal closes.
const stateHome = process.platform === "win32"
  ? process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local")
  : process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state");
const logDir = path.join(stateHome, "gizmo-desktop");
const logPath = path.join(logDir, "launch.log");
fs.mkdirSync(logDir, { recursive: true });
const logFd = fs.openSync(logPath, "w");
let child;
try {
  child = spawn(electronBinary, [appDir, ...extraArgs], {
    cwd: appDir,
    detached: true,
    stdio: ["ignore", "ignore", logFd],
    env: {
      ...process.env,
      ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
    },
  });
} finally {
  fs.closeSync(logFd);
}

// Catch missing binaries and immediate startup failures before detaching.
const startup = setTimeout(() => {
  child.unref();
  console.log("Gizmo Desktop launched in the background (PID " + child.pid + ").");
  console.log("Launch log: " + logPath);
}, 1200);
child.once("error", (error) => {
  clearTimeout(startup);
  console.error("Could not launch Gizmo Desktop: " + error.message);
  console.error("Launch log: " + logPath);
  process.exitCode = 1;
});
child.once("exit", (code, signal) => {
  clearTimeout(startup);
  if (code === 0) {
    console.log("Gizmo Desktop exited cleanly. It may already be running.");
  } else {
    console.error("Gizmo Desktop exited during startup (" + (signal || code) + ").");
    console.error("Launch log: " + logPath);
    process.exitCode = 1;
  }
});
