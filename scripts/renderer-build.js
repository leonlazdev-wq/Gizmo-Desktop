const { execFileSync } = require("node:child_process");
const { npmInvocation } = require("./npm-command");

function rendererBuildInvocation(platform = process.platform, env = process.env) {
  return npmInvocation(["run", "build:renderer"], platform, env);
}

function buildRenderer(appDir) {
  const { command, args } = rendererBuildInvocation();
  execFileSync(command, args, { cwd: appDir, stdio: "inherit" });
}

module.exports = { rendererBuildInvocation, buildRenderer };
