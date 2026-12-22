import React, { useState } from "react";
import {
  Code,
  Briefcase,
  SquaresFour,
  Plus,
  Trash,
  GearSix,
  Circle,
  MagnifyingGlass,
  Image,
} from "@phosphor-icons/react";
import GizmoLogo from "./GizmoLogo";

export default function Sidebar({
  mode,
  onModeChange,
  sessions,
  activeSessionId,
  onNewSession,
  onSelectSession,
  onDeleteSession,
  onOpenSettings,
  onOpenMedia,
  serverOnline,
  localOnline,
  wakeListening,
}) {
  const [threadQuery, setThreadQuery] = useState("");

  const filteredSessions = threadQuery.trim()
    ? sessions.filter((s) =>
        String(s.title || "")
          .toLowerCase()
          .includes(threadQuery.trim().toLowerCase()),
      )
    : sessions;

  const hubActive = mode === "hub";

  return (
    <aside className="gizmo-surface flex h-full w-[236px] shrink-0 flex-col border-r select-none">
      {/* Brand Header */}
      <div
        className="flex h-12 items-center justify-between border-b px-3.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <GizmoLogo size={26} />
          <span
            className="truncate text-[13.5px] font-semibold tracking-tight"
            style={{ color: "var(--text-main)" }}
          >
            Gizmo Desktop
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

      {/* Threads List */}
      <div className="flex flex-1 flex-col overflow-hidden px-2.5 py-2.5">
        <div className="mb-2 flex items-center justify-between px-1">
          <span
            className="font-mono text-[10px] uppercase tracking-wider"
            style={{ color: "var(--text-faint)" }}
          >
            Threads
          </span>
          <span
            className="font-mono text-[10px]"
            style={{ color: "var(--text-faint)" }}
          >
            {sessions.length}
          </span>
        </div>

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
            placeholder="Search threads..."
            aria-label="Search threads"
            className="w-full bg-transparent text-[11.5px] focus:outline-none"
            style={{ color: "var(--text-main)" }}
          />
          {threadQuery && (
            <button
              type="button"
              onClick={() => setThreadQuery("")}
              aria-label="Clear thread search"
              className="gizmo-btn flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px]"
              style={{ color: "var(--text-faint)" }}
            >
              ×
            </button>
          )}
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
              const active = s.id === activeSessionId && !hubActive;
              const ThreadIcon = s.mode === "work" ? Briefcase : Code;
              return (
                <div
                  key={s.id}
                  onClick={() => onSelectSession(s.id)}
                  className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] ${
                    active ? "" : "gizmo-row-hover"
                  }`}
                  style={{
                    backgroundColor: active ? "var(--surface-active)" : "transparent",
                    color: active ? "var(--text-main)" : "var(--text-muted)",
                    fontWeight: active ? 500 : 400,
                    boxShadow: active ? "var(--inner-highlight)" : "none",
                  }}
                >
                  <ThreadIcon
                    size={13}
                    weight={active ? "duotone" : "regular"}
                    className="shrink-0 opacity-75"
                    style={active ? { color: "var(--accent-hover)" } : undefined}
                  />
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

      {/* Compact Bottom Utility Bar */}
      <div
        className="border-t px-2.5 py-2.5 space-y-1.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button type="button" onClick={onOpenMedia}
          className="gizmo-btn flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-subtle)", color: "var(--text-secondary)" }}>
          <Image size={14} style={{ color: "var(--text-muted)" }} />
          <span className="flex-1 text-left">Media Studio</span>
        </button>
        <button
          type="button"
          onClick={() => onModeChange(hubActive ? "code" : "hub")}
          className={`gizmo-btn flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium ${
            hubActive ? "accent-soft" : ""
          }`}
          style={
            hubActive
              ? undefined
              : {
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-subtle)",
                  color: "var(--text-secondary)",
                }
          }
        >
          <SquaresFour
            size={14}
            weight={hubActive ? "duotone" : "regular"}
            className={hubActive ? "accent-text" : ""}
            style={hubActive ? undefined : { color: "var(--text-muted)" }}
          />
          <span className="flex-1 text-left">Gizmo Hub</span>
          <span
            className="font-mono text-[10px]"
            style={{ color: hubActive ? "var(--accent-hover)" : "var(--text-faint)" }}
          >
            {hubActive ? "Open" : "Web"}
          </span>
        </button>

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
          className="flex items-center justify-between px-1 pt-0.5 text-[10.5px] font-mono"
          style={{ color: "var(--text-faint)" }}
        >
          <span className="flex items-center gap-1.5">
            <Circle
              size={7}
              weight="fill"
              className={
                wakeListening
                  ? "text-cyan-400 animate-pulse"
                  : serverOnline
                    ? "text-emerald-400"
                    : "text-slate-600"
              }
            />
            {wakeListening ? "Listening" : serverOnline ? "Gizmo Online" : "Offline"}
          </span>
          <span className="flex items-center gap-1.5">
            <Circle
              size={7}
              weight="fill"
              className={localOnline ? "text-cyan-400" : "text-slate-600"}
            />
            {localOnline ? "Local Ready" : "Local Off"}
          </span>
        </div>
      </div>
    </aside>
  );
}
