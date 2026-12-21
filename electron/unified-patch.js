const { spawnSync } = require("node:child_process");

const MAX_PATCH_BYTES = 1024 * 1024;
const MAX_PATCH_FILES = 50;

function git(workspace, args, input) {
  const result = spawnSync("git", args, {
    cwd: workspace, input, encoding: "utf8", timeout: 15000, maxBuffer: 4 * MAX_PATCH_BYTES,
    windowsHide: true,
  });
  if (result.error) throw new Error(`Could not run Git: ${result.error.message}`);
  return result;
}

function patchInput(value) {
  const patch = String(value ?? "");
  if (!patch.trim()) throw new Error("apply_patch requires a unified diff.");
  if (Buffer.byteLength(patch, "utf8") > MAX_PATCH_BYTES) throw new Error("Patch exceeds the 1 MB limit.");
  if (/^(?:GIT binary patch|Binary files |rename (?:from|to) |copy (?:from|to) |old mode |new mode )/m.test(patch)) {
    throw new Error("apply_patch supports text changes without renames, copies, or mode changes.");
  }
  for (const match of patch.matchAll(/^(?:new file mode|deleted file mode) (\S+)/gm)) {
    if (!["100644", "100755"].includes(match[1])) throw new Error("apply_patch supports regular text files only.");
  }
  return patch.endsWith("\n") ? patch : patch + "\n";
}

function directoryArgs(workspace) {
  const result = git(workspace, ["rev-parse", "--show-prefix"]);
  const prefix = result.status === 0 ? result.stdout.replace(/\r?\n$/, "") : "";
  return { prefix, args: prefix ? ["--directory=" + prefix.replace(/\/$/, "")] : [] };
}

// Git reports paths relative to the repository root, even when the workspace is a subdirectory.
function inspectUnifiedPatch(workspace, value) {
  if (!workspace) throw new Error("Open a workspace folder before applying a patch.");
  const patch = patchInput(value);
  const { prefix, args } = directoryArgs(workspace);
  const stat = git(workspace, ["apply", ...args, "--numstat", "-z", "-"], patch);
  if (stat.status !== 0) throw new Error(`Invalid unified diff: ${stat.stderr.trim() || "Git could not parse it."}`);
  const files = stat.stdout.split("\0").filter(Boolean).map((record) => {
    const match = /^(\d+)\t(\d+)\t([\s\S]+)$/.exec(record);
    if (!match) throw new Error("apply_patch supports regular text changes only.");
    const reported = match[3];
    if (prefix && !reported.startsWith(prefix)) throw new Error("Patch path is outside the open workspace.");
    const relative = prefix ? reported.slice(prefix.length) : reported;
    if (!relative) throw new Error("Patch contains an empty file path.");
    return relative;
  });
  if (!files.length || files.length > MAX_PATCH_FILES) {
    throw new Error(`Patch must change between 1 and ${MAX_PATCH_FILES} text files.`);
  }
  if (new Set(files).size !== files.length) throw new Error("Patch lists the same file more than once.");
  return { patch, files };
}

function applyUnifiedPatch(workspace, patch) {
  const directory = directoryArgs(workspace).args;
  for (const args of [
    ["apply", ...directory, "--check", "--whitespace=nowarn", "-"],
    ["apply", ...directory, "--whitespace=nowarn", "-"],
  ]) {
    // Let Git match either LF or CRLF. The caller restores each file's original line endings.
    const result = git(workspace, ["-c", "core.autocrlf=true", ...args], patch);
    if (result.status !== 0) throw new Error(`Patch could not be applied: ${result.stderr.trim() || "Git rejected it."}`);
  }
}

module.exports = { inspectUnifiedPatch, applyUnifiedPatch };
