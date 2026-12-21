import React, { useState, useEffect } from "react";
import { PUBLIC_GIZMO_SERVER_URL } from "../lib/gizmo-server";
import { motion } from "framer-motion";
import {
  Globe,
  Lightning,
  Keyboard,
  Play,
  Stop,
  ArrowsClockwise,
  WarningCircle,
  CheckCircle,
} from "@phosphor-icons/react";

export default function AgentPanel({ settings, onSaveSettings }) {
  const [task, setTask] = useState("");
  const [speedMode, setSpeedMode] = useState(settings?.agent?.speedMode || "fast");
  const [status, setStatus] = useState(null);
  const [logs, setLogs] = useState([]);
  const [busy, setBusy] = useState(false);

  const addLog = (msg, ok = true) => {
    setLogs((prev) => [
      { id: Date.now() + Math.random(), time: new Date().toLocaleTimeString(), msg, ok },
      ...prev.slice(0, 29),
    ]);
  };

  const refreshStatus = async () => {
    if (!window.gizmo) return;
    const res = await window.gizmo.agentStatus();
    setStatus(res);
  };

  useEffect(() => {
    refreshStatus();
    const timer = setInterval(refreshStatus, 5000);
    return () => clearInterval(timer);
  }, []);

  const changeSpeed = (next) => {
    setSpeedMode(next);
    onSaveSettings?.({ agent: { speedMode: next } });
  };

  const handleRun = async (e) => {
    e.preventDefault();
    if (!task.trim() || busy) return;
    setBusy(true);
    addLog(
      `Dispatching Agent Mode task (${speedMode === "fast" ? "FAST instant" : "HUMAN paced"}): ${task.trim()}`,
    );
    const res = await window.gizmo.agentRunTask(task.trim(), speedMode);
    if (res?.ok) {
      addLog("Browser agent accepted task and is running on Gizmo Server.");
    } else {
      addLog(`Could not start task: ${res?.error || "Check Gizmo Server login in Settings"}`, false);
    }
    setBusy(false);
    refreshStatus();
  };

  const handleStop = async () => {
    const res = await window.gizmo.agentStop();
    addLog(res?.ok ? "Sent stop signal to browser agent." : `Stop error: ${res?.error}`, res?.ok);
    refreshStatus();
  };

  const serverBase = (settings?.gizmoServerUrl || PUBLIC_GIZMO_SERVER_URL).replace(/\/+$/, "");

  return (
    <div className="flex flex-1 flex-col overflow-y-auto p-6">
      <div className="mx-auto w-full max-w-4xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04]">
              <Globe size={22} weight="duotone" className="accent-text" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
                Agent Mode · Browser Automation
              </h1>
              <p className="text-[12.5px] text-zinc-400">
                Drives Gizmo&apos;s autonomous browser engine with batch actions, parallel research, and speed control.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={refreshStatus}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[12px] text-zinc-300 hover:bg-white/[0.07] transition"
          >
            <ArrowsClockwise size={14} />
            <span>Refresh Status</span>
          </button>
        </div>

        {/* Speed Mode Card */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => changeSpeed("fast")}
            className={`relative rounded-xl border p-4 text-left transition active:scale-[0.99] ${
              speedMode === "fast"
                ? "accent-soft"
                : "border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.04]"
            }`}
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                <Lightning size={16} weight="duotone" />
                Fast Mode (Instant)
              </span>
              {speedMode === "fast" && (
                <span className="font-mono text-[10px] uppercase tracking-wider">Active</span>
              )}
            </div>
            <p className="text-[12px] opacity-80 leading-relaxed">
              Instant bulk typing, zero artificial pauses, batch tool execution, and parallel multi-page research.
            </p>
          </button>

          <button
            type="button"
            onClick={() => changeSpeed("human")}
            className={`relative rounded-xl border p-4 text-left transition active:scale-[0.99] ${
              speedMode === "human"
                ? "accent-soft"
                : "border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.04]"
            }`}
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                <Keyboard size={16} weight="duotone" />
                Human Mode (Paced)
              </span>
              {speedMode === "human" && (
                <span className="font-mono text-[10px] uppercase tracking-wider">Active</span>
              )}
            </div>
            <p className="text-[12px] opacity-80 leading-relaxed">
              Types at realistic human speed (45–65 WPM) with natural word, clause, and sentence pauses for schoolwork.
            </p>
          </button>
        </div>

        {/* Task Launcher */}
        <form
          onSubmit={handleRun}
          className="rounded-2xl border border-white/[0.09] bg-[#121318] p-4 space-y-3"
        >
          <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            Browser Agent Objective
          </label>
          <textarea
            rows={3}
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="e.g. Open Google Docs, read the worksheet, research the 3 questions in parallel, and fill in the answers..."
            className="w-full resize-none rounded-xl border border-white/[0.08] bg-black/30 p-3 text-[13.5px] text-zinc-100 placeholder:text-zinc-500 focus:border-white/[0.2] focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11.5px] font-mono text-zinc-500">
              Server: {serverBase} ·{" "}
              {status?.ok ? (
                <span className="text-emerald-400">Connected ({status.state || "ready"})</span>
              ) : (
                <span className="text-amber-400">
                  {status?.error || "Sign in to Gizmo Server in Settings"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleStop}
                className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/15 px-3 py-1.5 text-[12px] font-medium text-rose-200 hover:bg-rose-500/25 transition"
              >
                <Stop size={13} weight="fill" />
                Stop Run
              </button>
              <button
                type="submit"
                disabled={busy || !task.trim()}
                className="flex items-center gap-1.5 rounded-lg accent-bg px-4 py-1.5 text-[12.5px] font-semibold text-zinc-950 hover:brightness-110 disabled:opacity-40 transition"
              >
                <Play size={13} weight="fill" />
                Run Agent
              </button>
            </div>
          </div>
        </form>

        {/* Activity Feed */}
        <div className="rounded-2xl border border-white/[0.07] bg-[#0e1014] p-4 space-y-2.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
            Session Activity
          </div>
          {logs.length === 0 ? (
            <div className="py-6 text-center text-[12.5px] text-zinc-600">
              No browser runs dispatched yet in this session.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {logs.map((l) => (
                <motion.div
                  key={l.id}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="flex items-start gap-2 rounded-lg bg-white/[0.02] px-3 py-2 text-[12px]"
                >
                  {l.ok ? (
                    <CheckCircle size={14} className="text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <WarningCircle size={14} className="text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <span className="font-mono text-[10.5px] text-zinc-500 shrink-0 mt-0.5">
                    {l.time}
                  </span>
                  <span className="text-zinc-200">{l.msg}</span>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
