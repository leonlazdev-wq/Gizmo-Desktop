const path = require("node:path");
const { spawn } = require("node:child_process");

function boundedOutput(limit) {
  let text = "";
  let truncated = false;
  const half = Math.floor(limit / 2);
  return {
    add(chunk) {
      if (!truncated) {
        text += chunk;
        if (text.length <= limit) return;
        truncated = true;
        text = text.slice(0, half) + "\n[... output truncated ...]\n" + text.slice(-half);
      } else {
        const marker = "\n[... output truncated ...]\n";
        const head = text.slice(0, half);
        const tail = (text.slice(half + marker.length) + chunk).slice(-half);
        text = head + marker + tail;
      }
    },
    value: () => text.trim(),
    truncated: () => truncated,
  };
}

// A command owns a process group on Unix so stopping a test also stops its children.
function runCommand(workspaceRoot, command, timeoutMs = 30000, { signal, onOutput } = {}) {
  const empty = { ok: false, exitCode: null, timedOut: false, canceled: false, stdout: "", stderr: "",
    stdoutTruncated: false, stderrTruncated: false };
  if (signal?.aborted) return Promise.resolve({ ...empty, canceled: true });
  if (typeof command !== "string" || !command.trim()) {
    return Promise.resolve({ ...empty, stderr: "A command is required." });
  }
  const cwd = workspaceRoot ? path.resolve(workspaceRoot) : process.cwd();
  const windows = process.platform === "win32";
  const shell = windows ? process.env.COMSPEC || "cmd.exe" : "/bin/bash";
  const args = windows ? ["/d", "/s", "/c", command] : ["-lc", command];
  const duration = Math.min(600000, Math.max(1000, Number(timeoutMs) || 30000));

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(shell, args, {
        cwd, detached: !windows, windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" },
      });
    } catch (error) {
      resolve({ ...empty, stderr: error.message });
      return;
    }
    const stdout = boundedOutput(32000);
    const stderr = boundedOutput(16000);
    let timedOut = false;
    let canceled = false;
    let settled = false;
    let forceTimer;
    let reapTimer;
    let flushTimer;
    const pending = { stdout: "", stderr: "" };

    const emit = () => {
      clearTimeout(flushTimer);
      flushTimer = null;
      for (const stream of ["stdout", "stderr"]) {
        const text = pending[stream];
        pending[stream] = "";
        if (text && onOutput) {
          try { onOutput({ stream, text }); } catch { /* Output listeners cannot stop the command. */ }
        }
      }
    };
    const killGroup = (force) => {
      if (!child.pid) return;
      if (windows) {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        killer.on("error", () => { try { child.kill(); } catch {} });
        killer.on("close", (code) => { if (code !== 0) { try { child.kill(); } catch {} } });
      } else {
        try { process.kill(-child.pid, force ? "SIGKILL" : "SIGTERM"); }
        catch { try { child.kill(force ? "SIGKILL" : "SIGTERM"); } catch {} }
      }
    };
    const finish = (code, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(forceTimer);
      clearTimeout(reapTimer);
      signal?.removeEventListener("abort", abort);
      if ((timedOut || canceled) && !windows) killGroup(true);
      emit();
      resolve({
        ok: code === 0 && !timedOut && !canceled && !error,
        exitCode: code, timedOut, canceled,
        stdout: stdout.value(), stderr: [stderr.value(), error?.message].filter(Boolean).join("\n"),
        stdoutTruncated: stdout.truncated(), stderrTruncated: stderr.truncated(),
      });
    };
    const stop = (reason) => {
      if (settled || timedOut || canceled) return;
      timedOut = reason === "timeout";
      canceled = reason === "cancel";
      killGroup(false);
      if (!windows) forceTimer = setTimeout(() => killGroup(true), 1000);
      // A detached descendant may keep a pipe open after the shell exits.
      reapTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(null);
      }, 4000);
    };
    const abort = () => stop("cancel");
    const timer = setTimeout(() => stop("timeout"), duration);
    for (const [stream, output] of [["stdout", stdout], ["stderr", stderr]]) {
      child[stream].setEncoding("utf8");
      child[stream].on("data", (chunk) => {
        output.add(chunk);
        if (!onOutput) return;
        pending[stream] = (pending[stream] + chunk).slice(-8192);
        if (!flushTimer) flushTimer = setTimeout(emit, 75);
      });
    }
    child.on("error", (error) => finish(-1, error));
    child.on("close", (code) => finish(code));
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

module.exports = { runCommand };
