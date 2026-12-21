import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  PaperPlaneTilt,
  Stop,
  CaretDown,
  Sparkle,
  Microphone,
  ArrowsClockwise,
  Eye,
  Cpu,
} from "@phosphor-icons/react";

const EFFORTS = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Med" },
  { id: "high", label: "High" },
  { id: "max", label: "Max" },
];

const SLASH_COMMANDS = [
  { cmd: "/goal ", desc: "Set an autonomous coding/work goal with live step checklist" },
  { cmd: "/plan ", desc: "Create a step-by-step implementation plan before editing" },
  { cmd: "/review", desc: "Review current git changes for bugs & edge cases" },
  { cmd: "/test", desc: "Run tests in the open workspace and diagnose failures" },
  { cmd: "/research ", desc: "Multi-source web research with citations & artifact" },
  { cmd: "/skydive ", desc: "Hand command directly to Hey Gizmo desktop control" },
  { cmd: "/fast", desc: "Switch Agent Mode to instant Fast Mode" },
  { cmd: "/human", desc: "Switch Agent Mode to Human-paced typing" },
];

export default function Composer({
  mode,
  value,
  onChange,
  onSend,
  onStop,
  busy,
  modelGroups,
  activeProvider,
  activeModel,
  onSelectModel,
  onRefreshModels,
  effort,
  onChangeEffort,
  approvalMode,
  onChangeApprovalMode,
  activeSkillsCount,
  onOpenSkills,
  onOpenSettings,
  wakeListening,
  audioLevel,
  onToggleWake,
}) {
  const [modelOpen, setModelOpen] = useState(false);
  const dropdownRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    const close = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setModelOpen(false);
      }
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  const currentModelObj = (modelGroups || [])
    .flatMap((g) => g.models || [])
    .find((m) => m.provider === activeProvider && m.id === activeModel);

  const modelLabel =
    currentModelObj?.label ||
    (activeModel === "auto" ? "Gizmo Auto" : activeModel || "Select model");

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!busy && value.trim()) onSend();
    }
  };

  const placeholder =
    mode === "code"
      ? "Ask Gizmo to inspect files, edit code, or type /goal, /plan, /review, /test..."
      : "Ask Gizmo to research, draft, create artifacts, or type /goal, /research, /skydive...";

  const slashQuery = value.startsWith("/") && !value.includes(" ") ? value.toLowerCase() : null;
  const slashMatches =
    slashQuery !== null
      ? SLASH_COMMANDS.filter((s) => s.cmd.trim().toLowerCase().startsWith(slashQuery))
      : [];

  return (
    <div className="px-5 pb-5 pt-2">
      <div className="relative mx-auto max-w-4xl rounded-2xl border border-white/[0.1] bg-[#121318] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_12px_40px_rgba(0,0,0,0.45)] transition focus-within:border-white/[0.18]">
        {/* Slash Commands Autocomplete Popover */}
        <AnimatePresence>
          {slashMatches.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.98 }}
              transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
              className="absolute bottom-full left-3 right-3 z-40 mb-2 overflow-hidden rounded-xl border border-white/[0.1] bg-[#14161d] p-1.5 shadow-2xl"
            >
              <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                Slash Commands
              </div>
              {slashMatches.map((item) => (
                <button
                  key={item.cmd}
                  type="button"
                  onClick={() => {
                    onChange(item.cmd);
                    textareaRef.current?.focus();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12px] hover:bg-white/[0.06] transition"
                >
                  <span className="font-mono font-semibold accent-text">{item.cmd.trim()}</span>
                  <span className="truncate text-zinc-400">{item.desc}</span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        {/* Textarea */}
        <textarea
          ref={textareaRef}
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none max-h-48"
        />

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Model Picker */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setModelOpen((o) => !o)}
                className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:bg-white/[0.07] active:scale-[0.98]"
              >
                <Cpu size={14} className="accent-text" />
                <span className="max-w-[190px] truncate">{modelLabel}</span>
                <CaretDown size={12} className="text-zinc-500" />
              </button>

              <AnimatePresence>
                {modelOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    className="absolute bottom-full left-0 z-40 mb-2 w-80 max-h-80 overflow-y-auto rounded-xl border border-white/[0.1] bg-[#14161c] p-1.5 shadow-2xl"
                  >
                    <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-white/[0.06]">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        Models & Local Runtimes
                      </span>
                      <button
                        type="button"
                        onClick={() => onRefreshModels?.()}
                        className="rounded p-1 text-zinc-400 hover:bg-white/[0.07] hover:text-white"
                        title="Refresh available models"
                      >
                        <ArrowsClockwise size={13} />
                      </button>
                    </div>
                    {(modelGroups || []).map((group) => (
                      <div key={group.id} className="py-1">
                        <div className="flex items-center justify-between px-2.5 py-1 text-[10.5px] font-mono text-zinc-500">
                          <span>{group.label}</span>
                          <span className={group.online ? "text-emerald-400" : "text-zinc-600"}>
                            {group.online ? "Online" : "Offline"}
                          </span>
                        </div>
                        {group.needsModelId && (
                          <button
                            type="button"
                            onClick={() => {
                              setModelOpen(false);
                              onOpenSettings?.();
                            }}
                            className="w-full rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-amber-300/90 hover:bg-white/[0.05]"
                          >
                            + Add your Model ID in Settings → API Keys
                          </button>
                        )}
                        {(group.models || []).map((m) => {
                          const selected =
                            m.provider === activeProvider && m.id === activeModel;
                          return (
                            <button
                              key={`${m.provider}:${m.id}`}
                              type="button"
                              onClick={() => {
                                onSelectModel(m.provider, m.id);
                                setModelOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition ${
                                selected
                                  ? "accent-soft border"
                                  : "text-zinc-300 hover:bg-white/[0.06]"
                              }`}
                            >
                              <span className="truncate">{m.label}</span>
                              {m.vision && (
                                <Eye
                                  size={13}
                                  className="shrink-0 text-zinc-400"
                                  title="Vision capable (supports Skydive)"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Effort Segmented Control */}
            <div className="flex items-center rounded-lg border border-white/[0.08] bg-black/30 p-0.5">
              {EFFORTS.map((e) => {
                const active = effort === e.id;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onChangeEffort(e.id)}
                    className={`relative rounded-md px-2 py-1 text-[11px] font-medium transition ${
                      active ? "text-zinc-50" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {active && (
                      <motion.div
                        layoutId="composer-effort-pill"
                        transition={{ type: "spring", stiffness: 450, damping: 35 }}
                        className="absolute inset-0 rounded-md bg-white/[0.1]"
                      />
                    )}
                    <span className="relative z-10">{e.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Codex Approval Mode Selector (Code Mode) */}
            {mode === "code" && onChangeApprovalMode && (
              <select
                value={approvalMode || "auto_edit"}
                onChange={(e) => onChangeApprovalMode(e.target.value)}
                title="Codex approval policy for file edits & shell commands"
                className="rounded-lg border border-white/[0.08] bg-black/40 px-2 py-1.5 text-[11px] font-mono text-zinc-300 focus:border-white/[0.2] focus:outline-none"
              >
                <option value="suggest">Suggest</option>
                <option value="auto_edit">Auto Edit</option>
                <option value="full_auto">Full Auto</option>
              </select>
            )}

            {/* Active Skills Chip */}
            <button
              type="button"
              onClick={onOpenSkills}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-[11.5px] text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-200 active:scale-[0.98]"
            >
              <Sparkle size={13} className="accent-text" />
              <span>{activeSkillsCount} Skills</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Voice / Hey Gizmo trigger */}
            <button
              type="button"
              onClick={onToggleWake}
              title='Toggle "Hey Gizmo" voice listening'
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] transition active:scale-[0.96] ${
                wakeListening
                  ? "accent-soft"
                  : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
              }`}
            >
              <Microphone size={14} weight={wakeListening ? "fill" : "regular"} />
              {wakeListening && (
                <div className="flex items-end gap-0.5 h-3">
                  {[0.5, 1, 0.7].map((mul, idx) => (
                    <span
                      key={idx}
                      className="w-0.5 rounded-full accent-bg transition-all duration-75"
                      style={{ height: `${Math.max(3, Math.min(12, audioLevel * 12 * mul + 3))}px` }}
                    />
                  ))}
                </div>
              )}
            </button>

            {/* Send / Stop */}
            {busy ? (
              <button
                type="button"
                onClick={onStop}
                className="flex items-center gap-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 px-3 py-1.5 text-[12.5px] font-medium text-rose-200 transition hover:bg-rose-500/30 active:scale-[0.97]"
              >
                <Stop size={14} weight="fill" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!value.trim()}
                className="flex items-center gap-1.5 rounded-lg accent-bg px-3.5 py-1.5 text-[12.5px] font-semibold text-zinc-950 transition hover:brightness-110 disabled:opacity-35 disabled:cursor-not-allowed active:scale-[0.97]"
              >
                <PaperPlaneTilt size={14} weight="fill" />
                <span>Send</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
