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
  SignIn,
  Check,
  Key,
  ShieldCheck,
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
  authRequired,
  authState,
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
  onOpenLogin,
  wakeListening,
  audioLevel,
  onToggleWake,
  reducedMotion,
}) {
  const [modelOpen, setModelOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const dropdownRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    const close = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setModelOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setModelOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const isSignedIn = Boolean(authState?.authenticated);
  const isAdmin = String(authState?.role || "").toLowerCase() === "admin";
  const showSignInBanner = !isSignedIn || Boolean(authRequired);

  const currentModelObj = (modelGroups || [])
    .flatMap((g) => g.models || [])
    .find((m) => m.provider === activeProvider && m.id === activeModel);

  const modelLabel =
    currentModelObj?.label ||
    (activeModel === "auto"
      ? isSignedIn
        ? "Gizmo Auto"
        : "Select model"
      : activeModel || "Select model");

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!busy && value.trim()) onSend();
    }
  };

  const handleRefresh = async () => {
    if (!onRefreshModels || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshModels();
    } finally {
      setRefreshing(false);
    }
  };

  const placeholder =
    mode === "code"
      ? "Ask Gizmo to edit code, inspect files, or type /plan, /review, /test..."
      : "Ask Gizmo to research, draft documents, create artifacts, or type /goal...";

  const slashQuery =
    value.startsWith("/") && !value.includes(" ") ? value.toLowerCase() : null;
  const slashMatches =
    slashQuery !== null
      ? SLASH_COMMANDS.filter((s) =>
          s.cmd.trim().toLowerCase().startsWith(slashQuery),
        )
      : [];

  return (
    <div className="px-6 pb-5 pt-2">
      <div
        className="relative mx-auto max-w-3xl rounded-2xl border transition-colors"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--inner-highlight), var(--shadow-elevated)",
        }}
      >
        {/* Slash Commands Autocomplete Popover */}
        <AnimatePresence>
          {slashMatches.length > 0 && (
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.97 }}
              transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
              style={{ transformOrigin: "bottom center" }}
              className="gizmo-popover absolute bottom-full left-2 right-2 z-40 mb-2 overflow-hidden rounded-xl p-1.5"
            >
              <div
                className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider"
                style={{ color: "var(--text-faint)" }}
              >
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
                  className="gizmo-row-hover flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12px]"
                >
                  <span className="font-mono font-semibold accent-text">
                    {item.cmd.trim()}
                  </span>
                  <span
                    className="truncate"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {item.desc}
                  </span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Prompt Input */}
        <textarea
          ref={textareaRef}
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14px] leading-relaxed focus:outline-none max-h-44"
          style={{ color: "var(--text-main)" }}
        />

        {/* Controls Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Model Picker */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setModelOpen((o) => !o)}
                className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium"
                style={{
                  borderColor: modelOpen
                    ? "var(--accent-border)"
                    : "var(--border-subtle)",
                  backgroundColor: "var(--surface-subtle)",
                  color: "var(--text-main)",
                }}
              >
                <Cpu size={13} className="accent-text shrink-0" />
                <span className="max-w-[185px] truncate">{modelLabel}</span>
                <CaretDown
                  size={11}
                  style={{ color: "var(--text-muted)" }}
                  className={`transition-transform duration-150 ${modelOpen ? "rotate-180" : ""}`}
                />
              </button>

              <AnimatePresence>
                {modelOpen && (
                  <motion.div
                    initial={reducedMotion ? false : { opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    style={{ transformOrigin: "bottom left" }}
                    className="gizmo-popover absolute bottom-full left-0 z-40 mb-2 flex w-[340px] max-h-[300px] flex-col overflow-hidden rounded-xl"
                  >
                    {/* Dropdown Header */}
                    <div
                      className="flex items-center justify-between border-b px-3 py-2 shrink-0"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="text-[10.5px] font-mono uppercase tracking-wider"
                          style={{ color: "var(--text-muted)" }}
                        >
                          Models
                        </span>
                        {isSignedIn && (
                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[9.5px] accent-soft border">
                            {isAdmin && <ShieldCheck size={10} weight="fill" />}
                            {isAdmin ? "Admin" : "User"}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleRefresh}
                        className="gizmo-btn rounded p-1"
                        style={{ color: "var(--text-muted)" }}
                        title="Refresh models"
                      >
                        <ArrowsClockwise
                          size={13}
                          className={refreshing ? "animate-spin accent-text" : ""}
                        />
                      </button>
                    </div>

                    {/* Scrollable Model Groups */}
                    <div className="flex-1 overflow-y-auto p-1.5 space-y-1.5">
                      {/* Inline Sign-In Prompt when signed out */}
                      {showSignInBanner && (
                        <button
                          type="button"
                          onClick={() => {
                            setModelOpen(false);
                            onOpenLogin?.();
                          }}
                          className="gizmo-btn flex w-full items-center gap-2.5 rounded-lg border accent-soft px-2.5 py-2 text-left"
                        >
                          <SignIn size={15} weight="bold" className="shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-semibold leading-tight">
                              Sign in to unlock Gizmo models
                            </div>
                            <div
                              className="text-[10.5px] truncate opacity-80"
                            >
                              Home PC Qwen/Muse, NIM Free Tier &amp; account keys
                            </div>
                          </div>
                        </button>
                      )}

                      {(modelGroups || []).length === 0 ? (
                        <div
                          className="px-3 py-5 text-center text-[12px]"
                          style={{ color: "var(--text-muted)" }}
                        >
                          No local or API models detected yet.
                        </div>
                      ) : (
                        (modelGroups || []).map((group) => (
                          <div key={group.id} className="space-y-0.5">
                            <div
                              className="flex items-center justify-between gap-2 px-2 py-1 text-[10px] font-mono uppercase tracking-wider"
                              style={{ color: "var(--text-faint)" }}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                {group.adminOnly && (
                                  <ShieldCheck
                                    size={11}
                                    weight="fill"
                                    className="accent-text shrink-0"
                                  />
                                )}
                                <span className="truncate">{group.label}</span>
                              </span>
                              <span
                                className={
                                  group.online ? "text-emerald-400 shrink-0" : "text-slate-500 shrink-0"
                                }
                              >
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
                                className="gizmo-row-hover w-full rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-amber-400"
                              >
                                + Add Model ID in Settings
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
                                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] ${
                                    selected
                                      ? "accent-soft border"
                                      : "gizmo-row-hover"
                                  }`}
                                  style={
                                    selected
                                      ? undefined
                                      : { color: "var(--text-secondary)" }
                                  }
                                >
                                  <span className="flex items-center gap-1.5 truncate flex-1 min-w-0">
                                    {m.loaded && (
                                      <span
                                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                                        title="Currently loaded in GPU memory"
                                      />
                                    )}
                                    <span className="truncate">{m.label}</span>
                                  </span>
                                  <span className="flex items-center gap-1.5 shrink-0">
                                    {m.vision && (
                                      <Eye
                                        size={12}
                                        style={{ color: "var(--text-muted)" }}
                                        title="Vision capable"
                                      />
                                    )}
                                    {selected && <Check size={12} weight="bold" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ))
                      )}
                    </div>

                    {/* Compact Footer */}
                    <div
                      className="flex items-center justify-between border-t px-2.5 py-1.5 shrink-0"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModelOpen(false);
                          onOpenSettings?.();
                        }}
                        className="gizmo-row-hover flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <Key size={12} className="accent-text" />
                        <span>Manage API Keys &amp; Local Runtimes</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Effort Segmented Control */}
            <div
              className="flex items-center rounded-lg border p-0.5"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-input)",
              }}
            >
              {EFFORTS.map((e) => {
                const active = effort === e.id;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onChangeEffort(e.id)}
                    className="relative rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                    style={{
                      color: active ? "var(--text-main)" : "var(--text-muted)",
                    }}
                  >
                    {active && (
                      <motion.div
                        layoutId="composer-effort-pill"
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { type: "spring", stiffness: 460, damping: 36 }
                        }
                        className="absolute inset-0 rounded-md"
                        style={{ backgroundColor: "var(--surface-active)" }}
                      />
                    )}
                    <span className="relative z-10">{e.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Code Approval Policy (Code Mode only) */}
            {mode === "code" && onChangeApprovalMode && (
              <select
                value={approvalMode || "auto_edit"}
                onChange={(e) => onChangeApprovalMode(e.target.value)}
                title="Approval policy for file edits & shell commands"
                className="gizmo-input rounded-lg px-2 py-1 text-[11px] font-mono"
              >
                <option value="suggest">Suggest</option>
                <option value="auto_edit">Auto Edit</option>
                <option value="full_auto">Full Auto</option>
              </select>
            )}

            {/* Single Skills Trigger */}
            <button
              type="button"
              onClick={onOpenSkills}
              title="Manage active Skills"
              className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px]"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
                color: "var(--text-muted)",
              }}
            >
              <Sparkle size={12} className="accent-text" />
              <span>Skills</span>
              {activeSkillsCount > 0 && (
                <span
                  className="rounded px-1 font-mono text-[10px]"
                  style={{
                    backgroundColor: "var(--surface-active)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {activeSkillsCount}
                </span>
              )}
            </button>
          </div>

          {/* Right Controls: Single Mic + Send/Stop */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleWake}
              title='Voice "Hey Gizmo" (Ctrl+Shift+G)'
              className={`gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] ${
                wakeListening ? "accent-soft" : ""
              }`}
              style={
                wakeListening
                  ? undefined
                  : {
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--surface-subtle)",
                      color: "var(--text-muted)",
                    }
              }
            >
              <Microphone size={14} weight={wakeListening ? "fill" : "regular"} />
              {wakeListening && (
                <div className="flex items-end gap-0.5 h-3">
                  {[0.5, 1, 0.7].map((mul, idx) => (
                    <span
                      key={idx}
                      className="w-0.5 rounded-full accent-bg transition-all duration-75"
                      style={{
                        height: `${Math.max(3, Math.min(12, audioLevel * 12 * mul + 3))}px`,
                      }}
                    />
                  ))}
                </div>
              )}
            </button>

            {busy ? (
              <button
                type="button"
                onClick={onStop}
                className="gizmo-btn flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-[12px] font-medium text-rose-300 hover:bg-rose-500/25"
              >
                <Stop size={13} weight="fill" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!value.trim()}
                className="gizmo-btn flex items-center gap-1.5 rounded-lg accent-bg px-3.5 py-1.5 text-[12px] font-semibold hover:brightness-110 disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <PaperPlaneTilt size={13} weight="fill" />
                <span>Send</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
