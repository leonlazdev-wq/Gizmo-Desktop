import React from "react";
import { motion } from "framer-motion";
import {
  Code,
  Briefcase,
  Globe,
  Crosshair,
  SquaresFour,
  FolderOpen,
  GitBranch,
  Plus,
  Trash,
  Sparkle,
  GearSix,
  Circle,
  Microphone,
} from "@phosphor-icons/react";

const MODES = [
  { id: "code", label: "Code Mode", sub: "Repo, goals, diffs & shell", icon: Code },
  { id: "work", label: "Work Mode", sub: "Docs, artifacts & research", icon: Briefcase },
  { id: "agent", label: "Agent Mode", sub: "Browser automation", icon: Globe },
  { id: "skydive", label: "Skydive", sub: "Hey Gizmo desktop", icon: Crosshair },
  { id: "hub", label: "Gizmo Hub", sub: "All web tabs, tools & memory", icon: SquaresFour },
];

export default function Sidebar({
  mode,
  onModeChange,
  workspacePath,
  gitInfo,
  onPickWorkspace,
  sessions,
  activeSessionId,
  onNewSession,
  onSelectSession,
  onDeleteSession,
  skillsCount,
  onOpenSkills,
  onOpenSettings,
  serverOnline,
  localOnline,
  wakeListening,
  onToggleWake,
}) {
  const repoName = workspacePath
    ? workspacePath.split(/[\\/]/).filter(Boolean).pop()
    : "No folder open";

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0c0d10] select-none">
      {/* Brand header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 border border-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
            <svg viewBox="0 0 32 32" className="h-4 w-4">
              <path d="M8 25L16 7L24 25L16 20.5Z" fill="var(--accent)" />
              <circle cx="16" cy="16.5" r="2.1" fill="#09090b" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold tracking-tight text-zinc-100">
              Gizmo Desktop
            </div>
            <div className="text-[10.5px] font-mono text-zinc-500">v1.0 Studio</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onNewSession}
          title="New conversation (Ctrl+N)"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-zinc-300 transition hover:bg-white/[0.08] hover:text-white active:scale-[0.96]"
        >
          <Plus size={14} weight="bold" />
        </button>
      </div>

      {/* Mode Selector */}
      <div className="p-2.5 space-y-1 border-b border-white/[0.06]">
        <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
          Workspace Modes
        </div>
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              className={`relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition active:scale-[0.985] ${
                active ? "text-zinc-50" : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
              }`}
            >
              {active && (
                <motion.div
                  layoutId="sidebar-mode-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg border border-white/[0.09] bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                />
              )}
              <Icon
                size={16}
                weight={active ? "duotone" : "regular"}
                className="relative z-10 shrink-0"
                style={active ? { color: "var(--accent)" } : undefined}
              />
              <div className="relative z-10 min-w-0 flex-1">
                <div className="text-[12.5px] font-medium leading-tight">{m.label}</div>
                <div className="truncate text-[10.5px] text-zinc-500">{m.sub}</div>
              </div>
              {m.id === "skydive" && wakeListening && (
                <span className="relative z-10 flex h-2 w-2 rounded-full accent-bg animate-pulse" />
              )}
            </button>
          );
        })}
      </div>

      {/* Active Workspace / Repo Pill */}
      <div className="px-2.5 py-2.5 border-b border-white/[0.06]">
        <button
          type="button"
          onClick={onPickWorkspace}
          className="group flex w-full items-center gap-2.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-2 text-left transition hover:border-white/[0.14] hover:bg-white/[0.045] active:scale-[0.985]"
        >
          <FolderOpen size={15} className="shrink-0 text-zinc-400 group-hover:text-zinc-200" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium text-zinc-200">{repoName}</div>
            <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-zinc-500">
              {gitInfo?.isRepo ? (
                <>
                  <GitBranch size={11} />
                  <span className="truncate">{gitInfo.branch}</span>
                  {gitInfo.changedCount > 0 && (
                    <span className="accent-text">+{gitInfo.changedCount}</span>
                  )}
                </>
              ) : (
                <span>Click to open repo</span>
              )}
            </div>
          </div>
        </button>
      </div>

      {/* Sessions List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5">
        <div className="px-2 pb-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
          Recent Threads
        </div>
        {sessions.length === 0 ? (
          <div className="px-2 py-4 text-[12px] text-zinc-600">
            Start a thread in Code or Work mode.
          </div>
        ) : (
          <div className="space-y-0.5">
            {sessions.map((s) => {
              const active = s.id === activeSessionId;
              return (
                <div
                  key={s.id}
                  onClick={() => onSelectSession(s.id)}
                  className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] transition ${
                    active
                      ? "bg-white/[0.07] text-zinc-100"
                      : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                  }`}
                >
                  <span className="truncate flex-1">{s.title || "Untitled thread"}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(s.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-zinc-500 hover:text-rose-400 transition"
                    title="Delete thread"
                  >
                    <Trash size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Actions & Status Footer */}
      <div className="border-t border-white/[0.06] p-2.5 space-y-1.5">
        <button
          type="button"
          onClick={onToggleWake}
          className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition active:scale-[0.985] ${
            wakeListening
              ? "accent-soft"
              : "border-white/[0.07] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.05]"
          }`}
        >
          <span className="flex items-center gap-2">
            <Microphone size={14} weight={wakeListening ? "fill" : "regular"} />
            {wakeListening ? 'Listening: "Hey Gizmo"' : 'Enable "Hey Gizmo"'}
          </span>
          <span className="font-mono text-[10px] opacity-70">Ctrl+Shift+G</span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onOpenSkills}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5 text-[12px] text-zinc-300 transition hover:bg-white/[0.06] hover:text-white active:scale-[0.97]"
          >
            <Sparkle size={14} />
            <span>Skills</span>
            <span className="rounded bg-white/[0.07] px-1 font-mono text-[10px] text-zinc-400">
              {skillsCount}
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5 text-[12px] text-zinc-300 transition hover:bg-white/[0.06] hover:text-white active:scale-[0.97]"
          >
            <GearSix size={14} />
            <span>Settings</span>
          </button>
        </div>

        <div className="flex items-center justify-between px-1.5 pt-1 text-[10.5px] font-mono text-zinc-500">
          <span className="flex items-center gap-1.5">
            <Circle
              size={7}
              weight="fill"
              className={serverOnline ? "text-emerald-400" : "text-zinc-600"}
            />
            Gizmo {serverOnline ? "Online" : "Offline"}
          </span>
          <span className="flex items-center gap-1.5">
            <Circle
              size={7}
              weight="fill"
              className={localOnline ? "text-emerald-400" : "text-zinc-600"}
            />
            Local {localOnline ? "Ready" : "Off"}
          </span>
        </div>
      </div>
    </aside>
  );
}
