function npmInvocation(args, platform = process.platform, env = process.env) {
  if (platform === "win32") {
    // The callers pass fixed npm commands and arguments.
    return {
      command: env.ComSpec || env.COMSPEC || "cmd.exe",
      args: ["/d", "/s", "/c", ["npm.cmd", ...args].join(" ")],
    };
  }
  return { command: "npm", args };
}

module.exports = { npmInvocation };
