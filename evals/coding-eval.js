#!/usr/bin/env node
// Coding tasks run in temporary directories. Live runs require an explicit --live.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { suite, tasks } = require("./coding-tasks");

const TOOL_NAMES = [
  "list_files", "find_files", "read_file", "file_outline", "grep_search",
  "write_file", "edit_file", "multi_edit", "apply_patch", "revert_file", "run_command", "list_skills", "read_skill",
];

function usage() {
  console.log([
    "Usage:",
    "  node evals/coding-eval.js --demo",
    "  node evals/coding-eval.js --live [--provider NAME] [--model ID]",
    "  node evals/coding-eval.js --prepare DIRECTORY",
    "  node evals/coding-eval.js --score DIRECTORY",
  ].join("\n"));
}

function parseArgs(args) {
  if (!args.length || args.includes("--help") || args.includes("-h")) return { mode: "help" };
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (["--demo", "--live", "--prepare", "--score"].includes(arg)) {
      if (options.mode) throw new Error("Choose one evaluation mode.");
      options.mode = arg.slice(2);
      if (arg === "--prepare" || arg === "--score") {
        if (!args[i + 1] || args[i + 1].startsWith("--")) throw new Error(arg + " requires a directory.");
        options.directory = path.resolve(args[++i]);
      }
    } else if (arg === "--provider" || arg === "--model") {
      if (!args[i + 1] || args[i + 1].startsWith("--")) throw new Error(arg + " requires a value.");
      options[arg.slice(2)] = args[++i];
    } else {
      throw new Error("Unknown option " + arg);
    }
  }
  if (!options.mode) throw new Error("Choose an evaluation mode.");
  if ((options.provider || options.model) && options.mode !== "live") {
    throw new Error("--provider and --model require --live.");
  }
  return options;
}

function materialize(task, directory) {
  fs.mkdirSync(directory);
  const files = {
    "AGENTS.md": "Follow the task instructions. Run node check.cjs after changes.\n",
    "TASK.md": task.prompt + "\n",
    ...task.files,
  };
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function grade(task, directory) {
  if (!fs.existsSync(directory)) return { passed: false, detail: "Task directory is missing." };
  const env = { ...process.env };
  // Nested Node test runners otherwise inherit the parent test runner's context.
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ["-e", task.verify], {
    cwd: directory, env, encoding: "utf8", timeout: 20000, maxBuffer: 1024 * 1024,
  });
  return {
    passed: result.status === 0 && !result.error,
    detail: result.status === 0 && !result.error ? undefined :
      String(result.error?.message || result.stderr || result.stdout || "Verification failed.").slice(0, 1200),
  };
}

function toolCall(tool, params) {
  return "<tool_call>" + JSON.stringify({ tool, params }) + "</tool_call>";
}

// The scripted driver emits a real unified diff for tasks marked usePatch.
function demoPatch(task) {
  const contentLines = (text) => text ? text.replace(/\n$/, "").split("\n") : [];
  return Object.entries(task.demoFiles).map(([name, content]) => {
    const before = contentLines(task.files[name] || "");
    const after = contentLines(content);
    return [
      `diff --git a/${name} b/${name}`,
      ...(!before.length ? ["new file mode 100644"] : []),
      before.length ? `--- a/${name}` : "--- /dev/null", `+++ b/${name}`,
      `@@ -${before.length ? "1," + before.length : "0,0"} +1,${after.length} @@`,
      ...before.map((line) => "-" + line), ...after.map((line) => "+" + line),
    ].join("\n") + "\n";
  }).join("");
}

function demoDriver(task) {
  const reads = Object.keys(task.files).filter((name) => name.startsWith("src/") && !name.endsWith(".md"));
  const steps = [
    ...reads.map((name) => toolCall("read_file", { path: name })),
    ...(task.usePatch ? [toolCall("apply_patch", { patch: demoPatch(task) })] :
      Object.entries(task.demoFiles).map(([name, content]) => toolCall("write_file", { path: name, content }))),
    toolCall("run_command", { command: "node check.cjs" }),
    "Updated the task and ran its checks.",
  ];
  let index = 0;
  return async () => steps[index++] || "Done.";
}

async function runTask(task, root, options, settings) {
  const directory = path.join(root, task.id);
  const data = path.join(root, "data-" + task.id);
  materialize(task, directory);
  fs.mkdirSync(data);
  const { runAgentTurn } = require("../electron/agent-loop");
  const skills = [];
  const started = Date.now();
  let result;
  try {
    result = await runAgentTurn({
      settings: { ...settings, code: { ...settings.code, approvalMode: "suggest" } },
      effort: settings.effort || "medium",
      provider: options.provider || settings.activeProvider,
      model: options.model || settings.activeModel,
      workspacePath: directory,
      skillBaseDir: data,
      userMessage: task.prompt,
      allowedToolNames: TOOL_NAMES,
      signal: AbortSignal.timeout(600000),
      chatCompletionFn: options.mode === "demo" ? demoDriver(task) : undefined,
      requestApproval: async (call) =>
        call.tool !== "run_command" || String(call.params?.command || "").trim() === "node check.cjs",
      onEvent: (event) => {
        if (event.type === "skills_selected") skills.push(...event.skills.map((skill) => skill.name));
      },
    });
  } catch (error) {
    return { id: task.id, passed: false, detail: String(error.message || error).slice(0, 1200),
      elapsedMs: Date.now() - started, selectedSkills: skills };
  }
  const verification = grade(task, directory);
  return {
    id: task.id, ...verification, passed: verification.passed && !result.stopReason,
    detail: result.stopReason ? result.reply.slice(0, 1200) : verification.detail,
    stopReason: result.stopReason || undefined, toolCalls: result.toolCalls.length,
    usedTools: [...new Set(result.toolCalls.map((call) => call.tool))],
    elapsedMs: Date.now() - started, selectedSkills: skills,
  };
}

function report(mode, results, model = {}) {
  return {
    suite, mode, ...model, tasks: results,
    summary: { passed: results.filter((task) => task.passed).length, total: results.length },
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.mode === "help") return usage();
  if (options.mode === "prepare") {
    fs.mkdirSync(options.directory, { recursive: true });
    for (const task of tasks) {
      if (fs.existsSync(path.join(options.directory, task.id))) {
        throw new Error("Task directory already exists: " + task.id);
      }
    }
    for (const task of tasks) materialize(task, path.join(options.directory, task.id));
    console.log("Prepared " + tasks.length + " tasks in " + options.directory);
    return;
  }
  let result;
  if (options.mode === "score") {
    result = report("external", tasks.map((task) => ({ id: task.id, ...grade(task, path.join(options.directory, task.id)) })));
  } else {
    const settings = options.mode === "live" ? require("../electron/settings-store").loadSettings() : {};
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-coding-eval-"));
    try {
      const results = [];
      for (const task of tasks) results.push(await runTask(task, root, options, settings));
      result = report(options.mode, results, options.mode === "live" ? {
        provider: options.provider || settings.activeProvider,
        model: options.model || settings.activeModel,
        effort: settings.effort || "medium",
      } : {});
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.summary.passed !== result.summary.total) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Evaluation stopped: " + error.message);
  process.exitCode = 1;
});
