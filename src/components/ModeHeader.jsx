import React from "react";
import { motion } from "framer-motion";
import {
  Code,
  Briefcase,
  Globe,
  Crosshair,
  SquaresFour,
  SidebarSimple,
  CheckCircle,
  CircleNotch,
} from "@phosphor-icons/react";

const TOP_MODES = [
  { id: "code", label: "Code", icon: Code, tint: "#10b981" },
  { id: "work", label: "Work", icon: Briefcase, tint: "#06b6d4" },
  { id: "agent", label: "Agent", icon: Globe, tint: "#f59e0b" },
  { id: "skydive", label: "Skydive", icon: Crosshair, tint: "#34d399" },
  { id: "hub", label: "Gizmo Hub", icon: SquaresFour, tint: "#38bdf8" },
];

export default function ModeHeader({
  mode,
  onModeChange,
  inspectorOpen,
  onToggleInspector,
  onOpenPalette,
  goalPlan,
  workspacePath,
  reducedMotion,
}) {
  const activeMeta = TOP_MODES.find((m) => m.id === mode) || TOP_MODES[0];
  const showInspectorToggle = mode === "code" || mode === "work";
  const doneSteps = (goalPlan?.steps || []).filter((s) => s.status === "done").length;
  const totalSteps = (goalPlan?.steps || []).length;

  return (
    <header className="relative flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#0b0c10]/95 px-4 select-none">
      {/* Subtle animated top ambient mode indicator line */}
      <motion.div
        animate={{ backgroundColor: activeMeta.tint }}
        transition={{ duration: reducedMotion ? 0 : 0.38, ease: [0.23, 1, 0.32, 1] }}
        className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] opacity-65"
      />

      {/* Left: Animated Mode Segmented Bar */}
      <div className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-black/35 p-1">
        {TOP_MODES.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
                active ? "text-zinc-50" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {active && (
                <motion.div
                  layoutId="top-mode-bar-pill"
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 460, damping: 34 }
                  }
                  className="absolute inset-0 rounded-lg border border-white/[0.1] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                />
              )}
              <Icon
                size={14}
                weight={active ? "duotone" : "regular"}
                className="relative z-10"
                style={active ? { color: m.tint } : undefined}
              />
              <span className="relative z-10">{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Right: Active Goal Pill + Workspace Context + Inspector Toggle */}
      <div className="flex items-center gap-2.5">
        {totalSteps > 0 && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            className="hidden md:flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-mono text-emerald-300"
          >
            {doneSteps === totalSteps ? (
              <CheckCircle size={13} weight="fill" />
            ) : (
              <CircleNotch size={13} className="animate-spin" />
            )}
            <span className="max-w-[160px] truncate">{goalPlan.title}</span>
            <span className="opacity-75">
              {doneSteps}/{totalSteps}
            </span>
          </motion.div>
        )}

        {mode === "code" && workspacePath && (
          <span className="hidden lg:inline-block max-w-[200px] truncate rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-1 font-mono text-[11px] text-zinc-400">
            {workspacePath.split(/[\\/]/).filter(Boolean).pop()}
          </span>
        )}

        <button
          type="button"
          onClick={onOpenPalette}
          title="Open Command Palette (Ctrl+K)"
          className="hidden sm:flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-1 text-[11px] font-mono text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition"
        >
          <span>Commands</span>
          <kbd className="rounded bg-black/40 px-1 text-[10px] text-zinc-500">Ctrl+K</kbd>
        </button>

        {showInspectorToggle && (
          <button
            type="button"
            onClick={onToggleInspector}
            title={inspectorOpen ? "Hide right studio panel" : "Show right studio panel"}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] transition active:scale-[0.97] ${
              inspectorOpen
                ? "border-white/[0.12] bg-white/[0.06] text-zinc-200"
                : "border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <SidebarSimple size={14} weight={inspectorOpen ? "duotone" : "regular"} />
            <span className="hidden sm:inline">Studio</span>
          </button>
        )}
      </div>
    </header>
  );
}
