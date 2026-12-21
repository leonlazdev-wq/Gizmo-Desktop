import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const installer = fileURLToPath(new URL("../scripts/install-shortcut.sh", import.meta.url));
const packageFile = fileURLToPath(new URL("../package.json", import.meta.url));

test("Linux launcher uses the Electron desktop identity and hides the old launcher", {
  skip: process.platform !== "linux",
}, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-launcher-"));
  try {
    const bin = path.join(root, "bin");
    const apps = path.join(root, ".local/share/applications");
    fs.mkdirSync(bin);
    fs.mkdirSync(apps, { recursive: true });
    // Keep optional desktop utilities out of the isolated installation.
    for (const command of ["dirname", "mkdir", "chmod", "cp", "grep"]) {
      const executable = execFileSync("/bin/sh", ["-c", "command -v " + command], { encoding: "utf8" }).trim();
      fs.symlinkSync(executable, path.join(bin, command));
    }
    const legacy = path.join(apps, "gizmo-desktop.desktop");
    fs.writeFileSync(legacy, "[Desktop Entry]\nName=Gizmo Desktop\n" +
      "Comment=Code Mode, Work Mode, Agent Mode, and Hey Gizmo Skydive desktop control\n");
    execFileSync("/bin/bash", [installer], {
      env: { ...process.env, HOME: root, PATH: bin, XDG_DESKTOP_DIR: path.join(root, "Desktop") },
    });
    const pkg = JSON.parse(fs.readFileSync(packageFile, "utf8"));
    const launcher = fs.readFileSync(path.join(apps, pkg.desktopName), "utf8");
    assert.match(launcher, /StartupWMClass=com\.gizmoai\.desktop/);
    assert.match(launcher, /Exec=/);
    assert.match(fs.readFileSync(legacy, "utf8"), /NoDisplay=true/);
    assert.equal(pkg.build.linux.syncDesktopName, true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
