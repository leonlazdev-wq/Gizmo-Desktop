import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  Code,
  Briefcase,
  Globe,
  Crosshair,
  SquaresFour,
  Plus,
  Trash,
  GearSix,
  Circle,
  MagnifyingGlass,
} from "@phosphor-icons/react";

const MODES = [
  { id: "code", label: "Code", key: "1", icon: Code },
  { id: "work", label: "Work", key: "2", icon: Briefcase },
  { id: "agent", label: "Agent", key: "3", icon: Globe },
  { id: "skydive", label: "Skydive", key: "4", icon: Crosshair },
  { id: "hub", label: "Gizmo Hub", key: "5", icon: SquaresFour },
];

export default function Sidebar({
  mode,
  onModeChange,
  sessions,
  activeSessionId,
  onNewSession,
  onSelectSession,
  onDeleteSession,
  onOpenSettings,
  serverOnline,
  localOnline,
  wakeListening,
  reducedMotion,
}) {
  const [threadQuery, setThreadQuery] = useState("");

  const filteredSessions = threadQuery.trim()
    ? sessions.filter((s) =>
        String(s.title || "")
          .toLowerCase()
          .includes(threadQuery.trim().toLowerCase()),
      )
    : sessions;

  return (
    <aside className="gizmo-surface flex h-full w-[236px] shrink-0 flex-col border-r select-none">
      {/* Brand Header */}
      <div
        className="flex h-12 items-center justify-between border-b px-3.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: "var(--bg-primary)",
              borderColor: "var(--accent-border)",
              boxShadow: "var(--inner-highlight)",
            }}
          >
            <svg viewBox="0 0 32 32" className="h-3.5 w-3.5">
              <path d="M7 25L16 6L25 25L16 20.5Z" fill="var(--accent)" />
              <circle cx="16" cy="16.2" r="2.2" fill="var(--bg-primary)" />
            </svg>
          </div>
          <span
            className="truncate text-[13.5px] font-semibold tracking-tight"
            style={{ color: "var(--text-main)" }}
          >
            Gizmo
          </span>
        </div>

        <button
          type="button"
          onClick={onNewSession}
          title="New thread (Ctrl+N)"
          className="gizmo-btn flex h-7 w-7 items-center justify-center rounded-lg border"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <Plus size={14} weight="bold" />
        </button>
      </div>

      {/* Primary Mode Switcher (single source of truth) */}
      <nav
        aria-label="Workspace modes"
        className="border-b px-2.5 py-2.5 space-y-0.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              className={`gizmo-btn relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left ${
                active ? "" : "gizmo-row-hover"
              }`}
              style={{
                color: active ? "var(--text-main)" : "var(--text-muted)",
              }}
            >
              {active && (
                <motion.div
                  layoutId="sidebar-mode-pill"
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 460, damping: 36 }
                  }
                  className="absolute inset-0 rounded-lg border"
                  style={{
                    backgroundColor: "var(--surface-active)",
                    borderColor: "var(--border-subtle)",
                    boxShadow: "var(--inner-highlight)",
                  }}
                />
              )}
              <Icon
                size={15}
                weight={active ? "duotone" : "regular"}
                className="relative z-10 shrink-0"
                style={active ? { color: "var(--accent-hover)" } : undefined}
              />
              <span className="relative z-10 flex-1 truncate text-[12.5px] font-medium">
                {m.label}
              </span>
              {m.id === "skydive" && wakeListening ? (
                <span className="relative z-10 h-2 w-2 rounded-full accent-bg animate-pulse" />
              ) : (
                <span
                  className="relative z-10 font-mono text-[10px]"
                  style={{ color: "var(--text-faint)" }}
                >
                  {m.key}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Threads */}
      <div className="flex flex-1 flex-col overflow-hidden px-2.5 py-2.5">
        <div
          className="mb-2 flex items-center gap-1.5 rounded-lg border px-2 py-1"
          style={{
            backgroundColor: "var(--bg-input)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <MagnifyingGlass
            size={12}
            className="shrink-0"
            style={{ color: "var(--text-faint)" }}
          />
          <input
            type="text"
            value={threadQuery}
            onChange={(e) => setThreadQuery(e.target.value)}
            placeholder="Threads..."
            className="w-full bg-transparent text-[11.5px] focus:outline-none"
            style={{ color: "var(--text-main)" }}
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-0.5 pr-0.5">
          {filteredSessions.length === 0 ? (
            <div
              className="px-2 py-4 text-[11.5px]"
              style={{ color: "var(--text-faint)" }}
            >
              No matching threads.
            </div>
          ) : (
            filteredSessions.map((s) => {
              const active = s.id === activeSessionId;
              return (
                <div
                  key={s.id}
                  onClick={() => onSelectSession(s.id)}
                  className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] ${
                    active ? "" : "gizmo-row-hover"
                  }`}
                  style={{
                    backgroundColor: active ? "var(--surface-active)" : "transparent",
                    color: active ? "var(--text-main)" : "var(--text-muted)",
                    fontWeight: active ? 500 : 400,
                  }}
                >
                  <span className="truncate flex-1">{s.title || "Untitled thread"}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(s.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 rounded p-0.5 transition-opacity hover:text-rose-400"
                    style={{ color: "var(--text-faint)" }}
                    title="Delete thread"
                  >
                    <Trash size={12} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Minimal Footer */}
      <div
        className="border-t px-2.5 py-2.5 space-y-2"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={onOpenSettings}
          className="gizmo-btn flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <GearSix size={14} style={{ color: "var(--text-muted)" }} />
          <span className="flex-1 text-left">Settings</span>
          <span
            className="font-mono text-[10px]"
            style={{ color: "var(--text-faint)" }}
          >
            Ctrl+,
          </span>
        </button>

        <div
          className="flex items-center justify-between px-1 text-[10.5px] font-mono"
          style={{ color: "var(--text-faint)" }}
        >
          <span className="flex items-center gap-1.5">
            <Circle
              size={7}
              weight="fill"
              className={serverOnline ? "text-emerald-400" : "text-slate-600"}
            />
            Gizmo {serverOnline ? "Online" : "Offline"}
          </span>
          <span className="flex items-center gap-1.5">
            <Circle
              size={7}
              weight="fill"
              className={localOnline ? "text-cyan-400" : "text-slate-600"}
            />
            Local {localOnline ? "Ready" : "Off"}
          </span>
        </div>
      </div>
    </aside>
  );
}
