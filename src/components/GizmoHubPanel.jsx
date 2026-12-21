import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  SquaresFour,
  Wrench,
  Brain,
  ArrowSquareOut,
  ArrowsClockwise,
  MagnifyingGlass,
  Calculator,
  CloudSun,
  BookOpen,
  Cpu,
  Plus,
  Trash,
  Play,
} from "@phosphor-icons/react";

const QUICK_TOOLS = [
  { id: "web_search", label: "Web Search", icon: MagnifyingGlass, argKey: "query", placeholder: "Search the web..." },
  { id: "calculator", label: "Calculator", icon: Calculator, argKey: "expression", placeholder: "e.g. sqrt(144) * 3.14159" },
  { id: "weather", label: "Weather", icon: CloudSun, argKey: "location", placeholder: "e.g. Stockholm" },
  { id: "wikipedia", label: "Wikipedia", icon: BookOpen, argKey: "query", placeholder: "e.g. Quantum computing" },
  { id: "system_stats", label: "System Stats", icon: Cpu, argKey: null, placeholder: "Inspect local CPU, RAM & OS" },
];

export default function GizmoHubPanel({ settings }) {
  const [subTab, setSubTab] = useState("webapp"); // webapp | tools | memory
  const [iframeKey, setIframeKey] = useState(0);

  // Tools runner state
  const [activeTool, setActiveTool] = useState(QUICK_TOOLS[0]);
  const [toolInput, setToolInput] = useState("");
  const [toolOutput, setToolOutput] = useState(null);
  const [toolBusy, setToolBusy] = useState(false);

  // Memory state
  const [memories, setMemories] = useState([]);
  const [newFact, setNewFact] = useState("");
  const [memSearch, setMemSearch] = useState("");

  const serverBase = (settings?.gizmoServerUrl || "http://127.0.0.1:7861").replace(/\/+$/, "");

  const loadMemories = async (q = "") => {
    if (!window.gizmo) return;
    const res = await window.gizmo.listMemories(q);
    if (res?.items) setMemories(res.items);
  };

  useEffect(() => {
    if (subTab === "memory") loadMemories(memSearch);
  }, [subTab]);

  const runTool = async (e) => {
    e?.preventDefault();
    if (!window.gizmo || toolBusy) return;
    setToolBusy(true);
    const params = activeTool.argKey ? { [activeTool.argKey]: toolInput } : {};
    const res = await window.gizmo.runGizmoTool(activeTool.id, params);
    setToolOutput(res);
    setToolBusy(false);
  };

  const handleAddMemory = async (e) => {
    e.preventDefault();
    if (!newFact.trim() || !window.gizmo) return;
    await window.gizmo.addMemory(newFact.trim());
    setNewFact("");
    loadMemories(memSearch);
  };

  const handleDeleteMemory = async (id) => {
    if (!window.gizmo) return;
    await window.gizmo.deleteMemory(id);
    loadMemories(memSearch);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0c0d11] px-5 py-2.5">
        <div className="flex items-center gap-1.5">
          {[
            { id: "webapp", label: "Full Gizmo Web App (All ~60 Tabs)", icon: SquaresFour },
            { id: "tools", label: "Desktop Tools", icon: Wrench },
            { id: "memory", label: "Memory Bank", icon: Brain },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition ${
                  active
                    ? "bg-white/[0.09] text-zinc-100 border border-white/[0.1]"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 border border-transparent"
                }`}
              >
                <Icon size={14} className={active ? "accent-text" : ""} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {subTab === "webapp" && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-zinc-500 hidden sm:inline">
              {serverBase}
            </span>
            <button
              type="button"
              onClick={() => setIframeKey((k) => k + 1)}
              className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-zinc-300 hover:bg-white/[0.07]"
            >
              <ArrowsClockwise size={13} />
              Reload
            </button>
            <button
              type="button"
              onClick={() => window.gizmo?.openExternal(serverBase)}
              className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-zinc-300 hover:bg-white/[0.07]"
            >
              <ArrowSquareOut size={13} />
              Browser
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Full Gizmo Web App embedded */}
      {subTab === "webapp" && (
        <div className="relative flex-1 bg-[#09090b]">
          <iframe
            key={iframeKey}
            src={serverBase}
            title="Gizmo Web Studio"
            className="h-full w-full border-0 bg-[#09090b]"
            allow="microphone; camera; clipboard-read; clipboard-write"
          />
        </div>
      )}

      {/* Tab 2: Desktop Tools Workbench */}
      {subTab === "tools" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-5">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Gizmo Local &amp; Web Tools
              </h2>
              <p className="text-[12.5px] text-zinc-400">
                Every tool here is available directly to Gizmo in Code Mode and Work Mode — or run them interactively below.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {QUICK_TOOLS.map((t) => {
                const Icon = t.icon;
                const active = activeTool.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTool(t);
                      setToolOutput(null);
                    }}
                    className={`flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                      active
                        ? "accent-soft"
                        : "border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.05]"
                    }`}
                  >
                    <Icon size={18} weight={active ? "duotone" : "regular"} />
                    <span className="text-[12px] font-medium">{t.label}</span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={runTool}
              className="flex items-center gap-2 rounded-xl border border-white/[0.09] bg-[#121318] p-3"
            >
              {activeTool.argKey ? (
                <input
                  type="text"
                  value={toolInput}
                  onChange={(e) => setToolInput(e.target.value)}
                  placeholder={activeTool.placeholder}
                  className="flex-1 rounded-lg border border-white/[0.08] bg-black/40 px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-white/[0.2] focus:outline-none"
                />
              ) : (
                <div className="flex-1 px-2 text-[12.5px] text-zinc-400">
                  {activeTool.placeholder}
                </div>
              )}
              <button
                type="submit"
                disabled={toolBusy || (Boolean(activeTool.argKey) && !toolInput.trim())}
                className="flex items-center gap-1.5 rounded-lg accent-bg px-4 py-2 text-[12.5px] font-semibold text-zinc-950 hover:brightness-110 disabled:opacity-40"
              >
                <Play size={13} weight="fill" />
                {toolBusy ? "Running..." : "Run Tool"}
              </button>
            </form>

            {toolOutput && (
              <motion.pre
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="max-h-96 overflow-auto rounded-xl border border-white/[0.08] bg-[#0c0e12] p-4 font-mono text-[12px] leading-relaxed text-zinc-200 whitespace-pre-wrap"
              >
                {JSON.stringify(toolOutput, null, 2)}
              </motion.pre>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Memory Bank */}
      {subTab === "memory" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-3xl space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-zinc-100">Gizmo Memory Bank</h2>
                <p className="text-[12.5px] text-zinc-400">
                  Saved locally in <code className="font-mono">~/.gizmo-desktop/memory.json</code> and synced with your Gizmo Server when signed in.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadMemories(memSearch)}
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[12px] text-zinc-300 hover:bg-white/[0.07]"
              >
                Refresh
              </button>
            </div>

            <form onSubmit={handleAddMemory} className="flex gap-2">
              <input
                type="text"
                value={newFact}
                onChange={(e) => setNewFact(e.target.value)}
                placeholder="Remember a preference, project detail, or workflow note..."
                className="flex-1 rounded-xl border border-white/[0.09] bg-[#121318] px-3.5 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-white/[0.2] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newFact.trim()}
                className="flex items-center gap-1.5 rounded-xl accent-bg px-4 py-2 text-[12.5px] font-semibold text-zinc-950 disabled:opacity-40"
              >
                <Plus size={14} weight="bold" />
                Save
              </button>
            </form>

            <input
              type="text"
              value={memSearch}
              onChange={(e) => {
                setMemSearch(e.target.value);
                loadMemories(e.target.value);
              }}
              placeholder="Filter memories..."
              className="w-full rounded-lg border border-white/[0.07] bg-black/30 px-3 py-1.5 text-[12px] text-zinc-300 placeholder:text-zinc-500 focus:outline-none"
            />

            <div className="space-y-2">
              {memories.length === 0 ? (
                <div className="py-10 text-center text-[12.5px] text-zinc-600">
                  No saved memories yet. Add one above or ask Gizmo to remember something in chat.
                </div>
              ) : (
                memories.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5 text-[12.5px]"
                  >
                    <div className="text-zinc-200 leading-relaxed">{m.text}</div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                        {m.source || "local"}
                      </span>
                      {m.source !== "gizmo-server" && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMemory(m.id)}
                          className="text-zinc-500 hover:text-rose-400"
                          title="Delete memory"
                        >
                          <Trash size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
