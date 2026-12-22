import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus,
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
  Crosshair,
  Target,
  Globe,
  Paperclip,
  Monitor,
  FileCode,
  FileText,
  Image as ImageIcon,
  X,
  Terminal,
  Wrench,
  MagnifyingGlass,
  GitDiff,
  ArrowUpRight,
} from "@phosphor-icons/react";

const EFFORTS = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Med" },
  { id: "high", label: "High" },
  { id: "max", label: "Max" },
];

const QUICK_COMMANDS = [
  { cmd: "/plan ", label: "/plan", desc: "Plan steps first", icon: Target },
  { cmd: "/review", label: "/review", desc: "Review git diff", icon: GitDiff },
  { cmd: "/test", label: "/test", desc: "Run test suite", icon: Terminal },
  { cmd: "/fix ", label: "/fix", desc: "Diagnose & fix", icon: Wrench },
];

const SLASH_COMMANDS = [
  { cmd: "/goal ", desc: "Set an autonomous goal with structured step checklist" },
  { cmd: "/plan ", desc: "Create a step-by-step implementation plan before editing" },
  { cmd: "/review", desc: "Review current git changes for bugs & edge cases" },
  { cmd: "/test", desc: "Run tests in the open workspace and diagnose failures" },
  { cmd: "/fix ", desc: "Diagnose an error or failing test and apply a surgical fix" },
  { cmd: "/research ", desc: "Multi-source web research with citations & artifact" },
  { cmd: "/skydive ", desc: "Hand command directly to Hey Gizmo desktop control" },
  { cmd: "/fast", desc: "Switch Agent Mode to instant Fast Mode" },
  { cmd: "/human", desc: "Switch Agent Mode to Human-paced typing" },
];

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentIcon(att) {
  const kind = String(att?.kind || att?.type || "").toLowerCase();
  const mime = String(att?.mimeType || att?.mime || "").toLowerCase();
  const name = String(att?.name || att?.path || "").toLowerCase();
  if (kind === "screen" || kind === "screenshot" || mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/.test(name)) {
    return kind === "screen" || kind === "screenshot" ? Monitor : ImageIcon;
  }
  if (/\.(js|jsx|ts|tsx|py|go|rs|java|c|cpp|h|css|html|json|yaml|yml|toml|sh|sql|mjs|cjs)$/.test(name)) {
    return FileCode;
  }
  return FileText;
}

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
  activeSkillsCount = 0,
  onOpenSkills,
  onOpenSettings,
  onOpenLogin,
  // Capability toggles & attachments (armed via + menu)
  skydiveEnabled = false,
  onToggleSkydive,
  skydiveActive = false,
  onOpenSkydiveControls,
  onOpenSkydive,
  goalModeEnabled = false,
  onToggleGoalMode,
  browserAgentEnabled = false,
  onToggleBrowserAgent,
  browserActive = false,
  attachments = [],
  onAddAttachments,
  onRemoveAttachment,
  onClearAttachments,
  onAttachFiles,
  onCaptureScreen,
  // Voice wake
  wakeListening = false,
  audioLevel = 0,
  onToggleWake,
  reducedMotion = false,
}) {
  const [plusOpen, setPlusOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [pickingFiles, setPickingFiles] = useState(false);
  const plusRef = useRef(null);
  const dropdownRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    const close = (e) => {
      if (plusRef.current && !plusRef.current.contains(e.target)) {
        setPlusOpen(false);
      }
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setModelOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setPlusOpen(false);
        setModelOpen(false);
      }
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    const nextHeight = Math.min(textarea.scrollHeight, 176);
    textarea.style.height = `${Math.max(nextHeight, 72)}px`;
  }, [value]);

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

  const safeAttachments = Array.isArray(attachments) ? attachments : [];
  const hasArmedChips =
    skydiveEnabled || goalModeEnabled || browserAgentEnabled || safeAttachments.length > 0;
  const armedToggleCount =
    (skydiveEnabled ? 1 : 0) + (goalModeEnabled ? 1 : 0) + (browserAgentEnabled ? 1 : 0);

  const canSend = !busy && (Boolean(value.trim()) || safeAttachments.length > 0);

  const handleKeyDown = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (canSend) onSend?.();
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

  const normalizePickedFiles = (res) => {
    if (!res || res.canceled) return [];
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res.attachments)
        ? res.attachments
        : Array.isArray(res.files)
          ? res.files
          : [];
    return list
      .filter(Boolean)
      .map((f, idx) => ({
        id: f.id || `file-${Date.now()}-${idx}-${f.name || "att"}`,
        kind: f.kind || (String(f.mimeType || "").startsWith("image/") ? "image" : "file"),
        name: f.name || (f.path ? String(f.path).split(/[/\\]/).pop() : `File ${idx + 1}`),
        path: f.path || "",
        size: f.size || 0,
        mimeType: f.mimeType || f.mime || "",
        content: f.content,
        dataUrl: f.dataUrl,
        truncated: Boolean(f.truncated),
      }));
  };

  const handleAttachFiles = async () => {
    if (pickingFiles) return;
    if (typeof onAttachFiles === "function") {
      setPlusOpen(false);
      await onAttachFiles();
      textareaRef.current?.focus();
      return;
    }
    if (typeof window.gizmo?.pickAttachmentFiles !== "function") {
      setPlusOpen(false);
      return;
    }
    setPickingFiles(true);
    try {
      const res = await window.gizmo.pickAttachmentFiles();
      const items = normalizePickedFiles(res);
      if (items.length > 0) onAddAttachments?.(items);
    } catch {
      // Ignore canceled or failed pick gracefully
    } finally {
      setPickingFiles(false);
      setPlusOpen(false);
      textareaRef.current?.focus();
    }
  };

  const handleCaptureScreen = async () => {
    if (capturing) return;
    if (typeof onCaptureScreen === "function") {
      setPlusOpen(false);
      await onCaptureScreen();
      textareaRef.current?.focus();
      return;
    }
    if (typeof window.gizmo?.captureScreenContext !== "function") {
      setPlusOpen(false);
      return;
    }
    setCapturing(true);
    try {
      const res = await window.gizmo.captureScreenContext();
      const item = res?.attachment || res;
      if (item && !res?.canceled && res?.ok !== false && (item.dataUrl || item.base64 || item.path)) {
        const dataUrl =
          item.dataUrl ||
          (item.base64
            ? `data:${item.mimeType || "image/png"};base64,${item.base64}`
            : undefined);
        const now = new Date();
        const stamp = now.toTimeString().slice(0, 5);
        onAddAttachments?.([
          {
            id: item.id || `screen-${Date.now()}`,
            kind: "screenshot",
            name: item.name || item.label || `Screen ${stamp}`,
            path: item.path || "",
            size: item.size || 0,
            mimeType: item.mimeType || "image/png",
            dataUrl,
            width: item.width,
            height: item.height,
          },
        ]);
      }
    } catch {
      // Ignore capture errors gracefully
    } finally {
      setCapturing(false);
      setPlusOpen(false);
      textareaRef.current?.focus();
    }
  };

  const handleQuickCommand = (cmd) => {
    const trimmedCmd = cmd.trim();
    const next = value.trim()
      ? cmd.endsWith(" ")
        ? `${cmd}${value}`
        : value
      : cmd;
    onChange(next);
    setPlusOpen(false);
    // Focus textarea right after applying command
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      if (trimmedCmd && textareaRef.current) {
        const len = next.length;
        textareaRef.current.setSelectionRange(len, len);
      }
    });
  };

  const placeholder =
    mode === "code"
      ? "Ask Gizmo to edit code, inspect files, or click + for tools & /plan..."
      : "Ask Gizmo to research, draft documents, create artifacts, or click + for tools...";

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

        {/* Armed Capability Chips & Attachment Strip */}
        <AnimatePresence initial={false}>
          {hasArmedChips && (
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
              className="overflow-hidden border-b"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5 pb-2">
                {skydiveEnabled && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border accent-soft px-2 py-0.5 text-[11px] font-medium">
                    <Crosshair size={12} weight="bold" className="shrink-0" />
                    <span>Skydive</span>
                    {(wakeListening || skydiveActive) && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                        title="Live desktop control active"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleSkydive?.(false)}
                      aria-label="Disable Skydive"
                      className="ml-0.5 rounded p-0.5 opacity-75 hover:opacity-100 transition-opacity"
                    >
                      <X size={10} weight="bold" />
                    </button>
                  </span>
                )}

                {goalModeEnabled && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border accent-soft px-2 py-0.5 text-[11px] font-medium">
                    <Target size={12} weight="bold" className="shrink-0" />
                    <span>Goal Mode</span>
                    <button
                      type="button"
                      onClick={() => onToggleGoalMode?.(false)}
                      aria-label="Disable Goal Mode"
                      className="ml-0.5 rounded p-0.5 opacity-75 hover:opacity-100 transition-opacity"
                    >
                      <X size={10} weight="bold" />
                    </button>
                  </span>
                )}

                {browserAgentEnabled && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border accent-soft px-2 py-0.5 text-[11px] font-medium">
                    <Globe size={12} weight="bold" className="shrink-0" />
                    <span>Agent Browser</span>
                    {browserActive && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                        title="Browser session active"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleBrowserAgent?.(false)}
                      aria-label="Disable Agent Browser"
                      className="ml-0.5 rounded p-0.5 opacity-75 hover:opacity-100 transition-opacity"
                    >
                      <X size={10} weight="bold" />
                    </button>
                  </span>
                )}

                {safeAttachments.map((att, idx) => {
                  const Icon = getAttachmentIcon(att);
                  const key = att.id || att.path || `${att.name}-${idx}`;
                  const sizeLabel = formatBytes(att.size);
                  const isShot = att.kind === "screenshot" || att.kind === "screen";
                  return (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px]"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--surface-subtle)",
                        color: "var(--text-secondary)",
                      }}
                      title={att.path || att.name}
                    >
                      {att.dataUrl && isShot ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name || "Screen capture"}
                          className="h-3.5 w-5 rounded-[3px] object-cover border shrink-0"
                          style={{ borderColor: "var(--border-subtle)" }}
                        />
                      ) : (
                        <Icon size={12} className="accent-text shrink-0" />
                      )}
                      <span className="max-w-[160px] truncate font-medium">
                        {att.name || "Attachment"}
                      </span>
                      {sizeLabel && (
                        <span
                          className="font-mono text-[9.5px] shrink-0"
                          style={{ color: "var(--text-faint)" }}
                        >
                          {sizeLabel}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment?.(att.id ?? idx)}
                        aria-label={`Remove ${att.name || "attachment"}`}
                        className="ml-0.5 rounded p-0.5 transition-opacity opacity-70 hover:opacity-100"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <X size={10} weight="bold" />
                      </button>
                    </span>
                  );
                })}

                {safeAttachments.length > 1 && onClearAttachments && (
                  <button
                    type="button"
                    onClick={() => onClearAttachments()}
                    className="gizmo-btn rounded-md px-1.5 py-0.5 font-mono text-[10px] hover:underline"
                    style={{ color: "var(--text-faint)" }}
                  >
                    Clear all
                  </button>
                )}
              </div>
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
          aria-label={mode === "code" ? "Message Gizmo in Code mode" : "Message Gizmo in Work mode"}
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14px] leading-relaxed focus:outline-none max-h-44"
          style={{ color: "var(--text-main)" }}
        />

        {/* Controls Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Prominent Tactile "+" Action Menu */}
            <div className="relative" ref={plusRef}>
              <button
                type="button"
                onClick={() => {
                  setModelOpen(false);
                  setPlusOpen((o) => !o);
                }}
                title="Capabilities, Skills, Files & Screen"
                aria-label="Open composer actions"
                aria-expanded={plusOpen}
                className={`gizmo-btn relative flex h-7 w-7 items-center justify-center rounded-lg border ${
                  plusOpen || armedToggleCount > 0 ? "accent-soft" : ""
                }`}
                style={
                  plusOpen || armedToggleCount > 0
                    ? undefined
                    : {
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--surface-hover)",
                        color: "var(--text-main)",
                      }
                }
              >
                <Plus
                  size={15}
                  weight="bold"
                  className={`transition-transform duration-150 ${plusOpen ? "rotate-45" : ""}`}
                />
                {armedToggleCount > 0 && !plusOpen && (
                  <span
                    className="absolute -right-1 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full accent-bg px-0.5 font-mono text-[8.5px] font-bold leading-none"
                    aria-hidden="true"
                  >
                    {armedToggleCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {plusOpen && (
                  <motion.div
                    initial={reducedMotion ? false : { opacity: 0, y: 8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 5, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    style={{ transformOrigin: "bottom left" }}
                    className="gizmo-popover absolute bottom-full left-0 z-40 mb-2 flex w-[316px] max-h-[430px] flex-col overflow-hidden rounded-xl"
                  >
                    <div className="overflow-y-auto p-1.5 space-y-1">
                      {/* Section: Capabilities */}
                      <div
                        className="px-2 pt-1 pb-0.5 text-[10px] font-mono uppercase tracking-wider"
                        style={{ color: "var(--text-faint)" }}
                      >
                        Capabilities
                      </div>

                      {/* Skydive ("Hey Gizmo" Desktop Control) */}
                      <div
                        className={`flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
                          skydiveEnabled ? "accent-soft border" : "gizmo-row-hover border border-transparent"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onToggleSkydive?.(!skydiveEnabled)}
                          className="flex flex-1 min-w-0 items-center gap-2.5 text-left"
                        >
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                            style={{
                              borderColor: skydiveEnabled
                                ? "var(--accent-border)"
                                : "var(--border-subtle)",
                              backgroundColor: skydiveEnabled
                                ? "var(--accent-soft)"
                                : "var(--surface-subtle)",
                              color: skydiveEnabled
                                ? "var(--accent-hover)"
                                : "var(--text-secondary)",
                            }}
                          >
                            <Crosshair size={14} weight={skydiveEnabled ? "fill" : "regular"} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="text-[12px] font-semibold truncate"
                                style={{ color: "var(--text-main)" }}
                              >
                                Skydive
                              </span>
                              {(wakeListening || skydiveActive) && (
                                <span className="inline-flex items-center gap-1 rounded px-1 py-px font-mono text-[9px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                  Live
                                </span>
                              )}
                            </div>
                            <div
                              className="text-[10.5px] truncate"
                              style={{ color: "var(--text-muted)" }}
                            >
                              &quot;Hey Gizmo&quot; desktop control
                            </div>
                          </div>
                        </button>
                        {(onOpenSkydiveControls || onOpenSkydive) && (
                          <button
                            type="button"
                            onClick={() => {
                              setPlusOpen(false);
                              (onOpenSkydiveControls || onOpenSkydive)?.();
                            }}
                            title="Open Skydive controls"
                            className="gizmo-btn rounded-md p-1 opacity-75 hover:opacity-100"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <ArrowUpRight size={13} />
                          </button>
                        )}
                        <TogglePill
                          checked={skydiveEnabled}
                          onClick={() => onToggleSkydive?.(!skydiveEnabled)}
                          label="Toggle Skydive"
                        />
                      </div>

                      {/* Goal Mode (/goal) */}
                      <button
                        type="button"
                        onClick={() => onToggleGoalMode?.(!goalModeEnabled)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                          goalModeEnabled ? "accent-soft border" : "gizmo-row-hover border border-transparent"
                        }`}
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            borderColor: goalModeEnabled
                              ? "var(--accent-border)"
                              : "var(--border-subtle)",
                            backgroundColor: goalModeEnabled
                              ? "var(--accent-soft)"
                              : "var(--surface-subtle)",
                            color: goalModeEnabled
                              ? "var(--accent-hover)"
                              : "var(--text-secondary)",
                          }}
                        >
                          <Target size={14} weight={goalModeEnabled ? "fill" : "regular"} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="text-[12px] font-semibold truncate"
                              style={{ color: "var(--text-main)" }}
                            >
                              Goal Mode
                            </span>
                            <span
                              className="font-mono text-[9.5px]"
                              style={{ color: "var(--text-faint)" }}
                            >
                              /goal
                            </span>
                          </div>
                          <div
                            className="text-[10.5px] truncate"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Structured plan &amp; step checklist
                          </div>
                        </div>
                        <TogglePillVisual checked={goalModeEnabled} />
                      </button>

                      {/* Agent Browser */}
                      <button
                        type="button"
                        onClick={() => onToggleBrowserAgent?.(!browserAgentEnabled)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                          browserAgentEnabled ? "accent-soft border" : "gizmo-row-hover border border-transparent"
                        }`}
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            borderColor: browserAgentEnabled
                              ? "var(--accent-border)"
                              : "var(--border-subtle)",
                            backgroundColor: browserAgentEnabled
                              ? "var(--accent-soft)"
                              : "var(--surface-subtle)",
                            color: browserAgentEnabled
                              ? "var(--accent-hover)"
                              : "var(--text-secondary)",
                          }}
                        >
                          <Globe size={14} weight={browserAgentEnabled ? "fill" : "regular"} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="text-[12px] font-semibold truncate"
                              style={{ color: "var(--text-main)" }}
                            >
                              Agent Browser
                            </span>
                            {browserActive && (
                              <span className="inline-flex items-center rounded px-1 py-px font-mono text-[9px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                Active
                              </span>
                            )}
                          </div>
                          <div
                            className="text-[10.5px] truncate"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Auto-activates when needed
                          </div>
                        </div>
                        <TogglePillVisual checked={browserAgentEnabled} />
                      </button>

                      {/* Divider */}
                      <div
                        className="my-1 border-t"
                        style={{ borderColor: "var(--border-subtle)" }}
                      />

                      {/* Section: Add Context & Tools */}
                      <div
                        className="px-2 pt-0.5 pb-0.5 text-[10px] font-mono uppercase tracking-wider"
                        style={{ color: "var(--text-faint)" }}
                      >
                        Context &amp; Tools
                      </div>

                      {/* Skills */}
                      <button
                        type="button"
                        onClick={() => {
                          setPlusOpen(false);
                          onOpenSkills?.();
                        }}
                        className="gizmo-row-hover flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left"
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--surface-subtle)",
                            color: "var(--accent-hover)",
                          }}
                        >
                          <Sparkle size={14} weight="duotone" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[12px] font-medium"
                            style={{ color: "var(--text-main)" }}
                          >
                            Skills
                          </div>
                          <div
                            className="text-[10.5px] truncate"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Built-in &amp; custom instructions
                          </div>
                        </div>
                        <span
                          className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] shrink-0"
                          style={{
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--surface-active)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {activeSkillsCount} active
                        </span>
                      </button>

                      {/* Attach Files */}
                      <button
                        type="button"
                        onClick={handleAttachFiles}
                        disabled={pickingFiles}
                        className="gizmo-row-hover flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left disabled:opacity-50"
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--surface-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          <Paperclip size={14} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[12px] font-medium"
                            style={{ color: "var(--text-main)" }}
                          >
                            {pickingFiles ? "Selecting files..." : "Attach Files"}
                          </div>
                          <div
                            className="text-[10.5px] truncate"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Add code, docs, or images
                          </div>
                        </div>
                      </button>

                      {/* Capture Screen */}
                      <button
                        type="button"
                        onClick={handleCaptureScreen}
                        disabled={capturing}
                        className="gizmo-row-hover flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left disabled:opacity-50"
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--surface-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          <Monitor size={14} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[12px] font-medium"
                            style={{ color: "var(--text-main)" }}
                          >
                            {capturing ? "Capturing screen..." : "Capture Screen"}
                          </div>
                          <div
                            className="text-[10.5px] truncate"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Attach a live desktop screenshot
                          </div>
                        </div>
                      </button>

                      {/* Divider */}
                      <div
                        className="my-1 border-t"
                        style={{ borderColor: "var(--border-subtle)" }}
                      />

                      {/* Quick Commands */}
                      <div
                        className="px-2 pt-0.5 pb-1 text-[10px] font-mono uppercase tracking-wider"
                        style={{ color: "var(--text-faint)" }}
                      >
                        Quick Commands
                      </div>
                      <div className="grid grid-cols-2 gap-1 px-1 pb-1">
                        {QUICK_COMMANDS.map((q) => {
                          const Icon = q.icon;
                          return (
                            <button
                              key={q.label}
                              type="button"
                              onClick={() => handleQuickCommand(q.cmd)}
                              className="gizmo-row-hover flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left"
                              style={{
                                borderColor: "var(--border-subtle)",
                                backgroundColor: "var(--surface-subtle)",
                              }}
                            >
                              <Icon size={12} className="accent-text shrink-0" />
                              <div className="min-w-0">
                                <div
                                  className="font-mono text-[11px] font-semibold leading-tight"
                                  style={{ color: "var(--text-main)" }}
                                >
                                  {q.label}
                                </div>
                                <div
                                  className="text-[9.5px] truncate"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {q.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Model Picker */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => {
                  setPlusOpen(false);
                  setModelOpen((o) => !o);
                }}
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
                            <div className="text-[10.5px] truncate opacity-80">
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
                          <MagnifyingGlass size={18} className="mx-auto mb-1.5 opacity-50" />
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
                                  group.online
                                    ? "text-emerald-400 shrink-0"
                                    : "shrink-0"
                                }
                                style={
                                  group.online
                                    ? undefined
                                    : { color: "var(--text-faint)" }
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
                                    onSelectModel?.(m.provider, m.id);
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
                    onClick={() => onChangeEffort?.(e.id)}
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
          </div>

          {/* Right Controls: Voice Mic + Send/Stop */}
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
                onClick={() => onSend?.()}
                disabled={!canSend}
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

function TogglePill({ checked, onClick, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={checked}
      className={`relative h-4 w-7 shrink-0 rounded-full p-0.5 transition-colors ${
        checked ? "accent-bg" : ""
      }`}
      style={
        checked
          ? undefined
          : { backgroundColor: "var(--surface-active)" }
      }
    >
      <span
        className={`block h-3 w-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
          checked ? "translate-x-3" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function TogglePillVisual({ checked }) {
  return (
    <span
      aria-hidden="true"
      className={`relative h-4 w-7 shrink-0 rounded-full p-0.5 transition-colors ${
        checked ? "accent-bg" : ""
      }`}
      style={
        checked
          ? undefined
          : { backgroundColor: "var(--surface-active)" }
      }
    >
      <span
        className={`block h-3 w-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
          checked ? "translate-x-3" : "translate-x-0"
        }`}
      />
    </span>
  );
}
