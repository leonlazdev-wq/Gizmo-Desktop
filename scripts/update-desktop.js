#!/usr/bin/env node
// Update a source checkout on Linux or Windows. Close the app before running.
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { npmInvocation } = require("./npm-command");

const appDir = path.resolve(__dirname, "..");
const args = process.argv.slice(2);

function run(command, commandArgs, capture = false) {
  const result = spawnSync(command, commandArgs, {
    cwd: appDir,
    encoding: "utf8",
    stdio: capture ? "pipe" : "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${commandArgs.join(" ")} failed${capture && result.stderr ? ": " + result.stderr.trim() : "."}`);
  }
  return capture ? result.stdout.trim() : "";
}

function npm(commandArgs) {
  const invocation = npmInvocation(commandArgs);
  run(invocation.command, invocation.args);
}

function update() {
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: node scripts/update-desktop.js [--launch]");
    return;
  }
  if (args.some((arg) => arg !== "--launch")) throw new Error("Usage: node scripts/update-desktop.js [--launch]");
  const [nodeMajor, nodeMinor, nodePatch] = process.versions.node.split(".").map(Number);
  if (
    nodeMajor < 22 ||
    (nodeMajor === 22 && (nodeMinor < 22 || (nodeMinor === 22 && nodePatch < 2)))
  ) {
    throw new Error("Node.js 22.22.2 or newer is required.");
  }
  if (run("git", ["branch", "--show-current"], true) !== "main") {
    throw new Error("Check out the main branch before updating.");
  }

  console.log("Updating Gizmo Desktop in " + appDir);
  run("git", ["pull", "--ff-only", "origin", "main"]);
  console.log("Installing locked dependencies");
  npm(["ci", "--no-audit", "--no-fund"]);
  run(process.execPath, ["scripts/ensure-electron.js"]);
  console.log("Running tests");
  npm(["test"]);
  console.log("Building renderer");
  npm(["run", "build:renderer"]);
  console.log("Gizmo Desktop is up to date.");
  if (args.includes("--launch")) run(process.execPath, ["scripts/start-detached.js"]);
}

try {
  update();
} catch (error) {
  console.error("Update stopped: " + error.message);
  process.exitCode = 1;
}
