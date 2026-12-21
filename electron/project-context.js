const fs = require("node:fs");
const path = require("node:path");

const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"];
const MAX_INSTRUCTION_CHARS = 12000;

// Read the closest instructions in each directory, from the workspace root
// down to the requested file. AGENTS.md takes precedence within a directory.
function readProjectInstructions(workspaceRoot, target = ".", { file = false, includeRoot = true } = {}) {
  if (!workspaceRoot) return [];
  const root = path.resolve(workspaceRoot);
  const full = path.resolve(root, String(target || "."));
  const relative = path.relative(root, full);
  if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) return [];
  const directory = file ? path.dirname(full) : full;
  const directoryRelative = path.relative(root, directory);
  if (directoryRelative === ".." || directoryRelative.startsWith(".." + path.sep) ||
      path.isAbsolute(directoryRelative)) return [];
  const parts = directoryRelative.split(path.sep).filter(Boolean);
  const results = [];
  let current = root;
  for (let index = 0; index <= parts.length; index++) {
    if (index > 0) current = path.join(current, parts[index - 1]);
    if (index === 0 && !includeRoot) continue;
    for (const name of INSTRUCTION_FILES) {
      try {
        const content = fs.readFileSync(path.join(current, name), "utf8").trim();
        if (!content) continue;
        results.push({
          path: path.relative(root, path.join(current, name)).split(path.sep).join("/"),
          content: content.slice(0, MAX_INSTRUCTION_CHARS),
          truncated: content.length > MAX_INSTRUCTION_CHARS,
        });
        break;
      } catch {
        // The directory may have no instructions or may not exist yet.
      }
    }
  }
  return results;
}

function formatProjectInstructions(instructions = []) {
  if (!instructions.length) return "";
  return [
    "## Project instructions",
    "Follow the instructions for the files you are working on. More specific directories take precedence.",
    ...instructions.map((item) =>
      `### ${item.path}\n${item.content}${item.truncated ? `\n[Read the rest of ${item.path} with read_file.]` : ""}`),
  ].join("\n\n");
}

module.exports = { readProjectInstructions, formatProjectInstructions };
