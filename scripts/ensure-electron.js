const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const electronDir = path.join(__dirname, "..", "node_modules", "electron");
const pathTxt = path.join(electronDir, "path.txt");

if (!fs.existsSync(pathTxt)) {
  console.log("[gizmo-desktop] Electron binary missing (npm ignore-scripts?). Downloading Electron now...");
  const installScript = path.join(electronDir, "install.js");
  if (!fs.existsSync(installScript)) {
    console.error("[gizmo-desktop] node_modules/electron not found. Run `npm install` first.");
    process.exit(1);
  }
  execFileSync(process.execPath, [installScript], { stdio: "inherit" });
}
