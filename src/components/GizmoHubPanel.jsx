import React, { useState, useEffect } from "react";
import { PUBLIC_GIZMO_SERVER_URL } from "../lib/gizmo-server";
import { motion } from "framer-motion";
import {
  SquaresFour,
  Wrench,
  Brain,
  ArrowSquareOut,
  MagnifyingGlass,
  Calculator,
  CloudSun,
  BookOpen,
  Cpu,
  Plus,
  Trash,
  Play,
  Image,
  VideoCamera,
  MusicNotes,
  Cube,
  GameController,
  GraduationCap,
  CalendarBlank,
  FolderSimple,
} from "@phosphor-icons/react";

const QUICK_TOOLS = [
  { id: "web_search", label: "Web Search", icon: MagnifyingGlass, argKey: "query", placeholder: "Search the live web..." },
  { id: "calculator", label: "Calculator", icon: Calculator, argKey: "expression", placeholder: "e.g. sqrt(144) * 3.14159" },
  { id: "weather", label: "Weather", icon: CloudSun, argKey: "location", placeholder: "e.g. Stockholm" },
  { id: "wikipedia", label: "Wikipedia", icon: BookOpen, argKey: "query", placeholder: "e.g. Quantum computing" },
  { id: "system_stats", label: "System & GPU", icon: Cpu, argKey: null, placeholder: "Inspect local CPU, RAM & OS" },
];

const WEB_APPS = [
  { label: "Image Studio", desc: "ComfyUI & cloud image gen", icon: Image },
  { label: "Video Studio", desc: "LTX & MiniMax H3 video", icon: VideoCamera },
  { label: "Music & Audio", desc: "Music gen, TTS & voices", icon: MusicNotes },
  { label: "3D Model Studio", desc: "Text-to-3D GLB generator", icon: Cube },
  { label: "Game Studio", desc: "Build & play HTML5 games", icon: GameController },
  { label: "Study Workspace", desc: "Flashcards, quizzes & notes", icon: GraduationCap },
  { label: "Calendar & Meetings", desc: "Google Workspace & briefs", icon: CalendarBlank },
  { label: "Files & Gallery", desc: "Documents & media vault", icon: FolderSimple },
];

export default function GizmoHubPanel({ settings }) {
  const [subTab, setSubTab] = useState("webapp"); // webapp | launcher | tools | memory
  const [webAppStatus, setWebAppStatus] = useState("");

  const [activeTool, setActiveTool] = useState(QUICK_TOOLS[0]);
  const [toolInput, setToolInput] = useState("");
  const [toolOutput, setToolOutput] = useState(null);
  const [toolBusy, setToolBusy] = useState(false);

  const [memories, setMemories] = useState([]);
  const [newFact, setNewFact] = useState("");
  const [memSearch, setMemSearch] = useState("");

  const serverBase = (settings?.gizmoServerUrl || PUBLIC_GIZMO_SERVER_URL).replace(/\/+$/, "");

  const openWebApp = async () => {
    try {
      const result = await window.gizmo?.openGizmoWebApp?.(serverBase);
      setWebAppStatus(result?.ok ? "Gizmo Web App opened." : result?.error || "Could not open Gizmo.");
    } catch (error) {
      setWebAppStatus(error?.message || "Could not open Gizmo.");
    }
  };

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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#101319] px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "webapp", label: "Live Gizmo Web App", icon: SquaresFour },
            { id: "launcher", label: "All Studios", icon: Image },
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
                    ? "bg-white/[0.09] text-white border border-white/[0.12]"
                    : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200 border border-transparent"
                }`}
              >
                <Icon size={14} className={active ? "accent-text" : ""} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-slate-500 hidden sm:inline">
            {serverBase}
          </span>
          {subTab === "webapp" && (
            <button
              type="button"
              onClick={openWebApp}
              className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-slate-300 hover:bg-white/[0.07]"
            >
              <ArrowSquareOut size={13} />
              Open / Focus
            </button>
          )}
          <button
            type="button"
            onClick={() => window.gizmo?.openExternal(serverBase)}
            className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-slate-300 hover:bg-white/[0.07]"
          >
            <ArrowSquareOut size={13} />
            Open External
          </button>
        </div>
      </div>

      {/* Tab 1: Live Gizmo Web App */}
      {subTab === "webapp" && (
        <div className="flex flex-1 items-center justify-center bg-[#0d0f12] p-6">
          <div className="max-w-lg rounded-2xl border border-white/[0.09] bg-[#141820] p-7 text-center shadow-xl">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-400/10 text-cyan-300">
              <SquaresFour size={24} weight="duotone" />
            </div>
            <h2 className="text-lg font-semibold text-slate-100">Open the full Gizmo Web App</h2>
            <p className="mt-2 text-[13px] leading-6 text-slate-400">
              Gizmo blocks being framed inside other sites. Open it in its protected desktop window to use the web tools and sign in. The sign-in session is kept for future launches.
            </p>
            <button
              type="button"
              onClick={openWebApp}
              className="mt-5 rounded-xl accent-bg px-5 py-2.5 text-[13px] font-semibold text-slate-950 hover:brightness-110"
            >
              Open Gizmo Web App
            </button>
            {webAppStatus && <p className="mt-3 text-[11px] text-slate-500" role="status">{webAppStatus}</p>}
          </div>
        </div>
      )}

      {/* Tab 2: All Gizmo Web Studios Grid */}
      {subTab === "launcher" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-5">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">Every Gizmo Studio in One Place</h2>
              <p className="text-[13px] text-slate-400">
                Open a studio through your saved Gizmo Web App sign-in session.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {WEB_APPS.map((app, i) => {
                const Icon = app.icon;
                return (
                  <motion.button
                    key={app.label}
                    type="button"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.03, duration: 0.22 }}
                    onClick={() => setSubTab("webapp")}
                    className="gizmo-glass flex flex-col items-start rounded-2xl p-4 text-left transition hover:border-cyan-400/35 hover:-translate-y-0.5"
                  >
                    <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08]">
                      <Icon size={19} weight="duotone" className="accent-text" />
                    </div>
                    <div className="text-[13.5px] font-semibold text-slate-100">{app.label}</div>
                    <div className="mt-0.5 text-[11.5px] text-slate-400">{app.desc}</div>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Desktop Tools Workbench */}
      {subTab === "tools" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-5">
            <div>
              <h2 className="text-base font-semibold">Gizmo Local &amp; Web Tools</h2>
              <p className="text-[12.5px] text-slate-400">
                Available automatically to Gizmo in Code Mode &amp; Work Mode — or run any tool directly below.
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
                        : "border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]"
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
              className="flex items-center gap-2 rounded-xl border border-white/[0.09] bg-[#141820] p-3"
            >
              {activeTool.argKey ? (
                <input
                  type="text"
                  value={toolInput}
                  onChange={(e) => setToolInput(e.target.value)}
                  placeholder={activeTool.placeholder}
                  className="flex-1 rounded-lg border border-white/[0.08] bg-black/40 px-3 py-2 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-white/[0.2] focus:outline-none"
                />
              ) : (
                <div className="flex-1 px-2 text-[12.5px] text-slate-400">
                  {activeTool.placeholder}
                </div>
              )}
              <button
                type="submit"
                disabled={toolBusy || (Boolean(activeTool.argKey) && !toolInput.trim())}
                className="flex items-center gap-1.5 rounded-lg accent-bg px-4 py-2 text-[12.5px] font-semibold text-slate-950 hover:brightness-110 disabled:opacity-40"
              >
                <Play size={13} weight="fill" />
                {toolBusy ? "Running..." : "Run Tool"}
              </button>
            </form>

            {toolOutput && (
              <motion.pre
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="max-h-96 overflow-auto rounded-xl border border-white/[0.08] bg-[#0b0e13] p-4 font-mono text-[12px] leading-relaxed text-slate-200 whitespace-pre-wrap"
              >
                {JSON.stringify(toolOutput, null, 2)}
              </motion.pre>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Memory Bank */}
      {subTab === "memory" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-3xl space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">Gizmo Memory Bank</h2>
                <p className="text-[12.5px] text-slate-400">
                  Saved locally in <code className="font-mono">~/.gizmo-desktop/memory.json</code> and synced with your Gizmo Server when signed in.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadMemories(memSearch)}
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[12px] text-slate-300 hover:bg-white/[0.07]"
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
                className="flex-1 rounded-xl border border-white/[0.09] bg-[#141820] px-3.5 py-2 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-white/[0.2] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newFact.trim()}
                className="flex items-center gap-1.5 rounded-xl accent-bg px-4 py-2 text-[12.5px] font-semibold text-slate-950 disabled:opacity-40"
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
              className="w-full rounded-lg border border-white/[0.07] bg-black/30 px-3 py-1.5 text-[12px] text-slate-300 placeholder:text-slate-500 focus:outline-none"
            />

            <div className="space-y-2">
              {memories.length === 0 ? (
                <div className="py-10 text-center text-[12.5px] text-slate-600">
                  No saved memories yet.
                </div>
              ) : (
                memories.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-[12.5px]"
                  >
                    <div className="text-slate-200 leading-relaxed">{m.text}</div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                        {m.source || "local"}
                      </span>
                      {m.source !== "gizmo-server" && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMemory(m.id)}
                          className="text-slate-500 hover:text-rose-400"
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
