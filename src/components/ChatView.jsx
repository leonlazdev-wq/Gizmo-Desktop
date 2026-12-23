import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { marked } from "marked";
import {
  TerminalWindow,
  Globe,
  Crosshair,
  CheckCircle,
  WarningCircle,
  CircleNotch,
  CaretRight,
  Copy,
  Check,
  ArrowCounterClockwise,
  ArrowUpRight,
  FileText,
  FileCode,
  FolderOpen,
  MagnifyingGlass,
  GitBranch,
  ListChecks,
  Sparkle,
  PencilSimple,
  Image,
  VideoCamera,
  MusicNotes,
  Brain,
} from "@phosphor-icons/react";
import GizmoLogo from "./GizmoLogo";
import { modelRecoveryFor } from "../lib/model-recovery.mjs";
import MediaOutputs from "./MediaOutputs";

marked.setOptions({ breaks: true, gfm: true });

function diffStats(diffStr) {
  if (!diffStr) return null;
  let add = 0;
  let del = 0;
  for (const line of String(diffStr).split(/\r?\n/)) {
    if (line.startsWith("+") && !line.startsWith("+++")) add++;
    else if (line.startsWith("-") && !line.startsWith("---")) del++;
  }
  return { add, del };
}

function sanitizeAssistantMarkdown(text) {
  return String(text || "")
    .replace(/<(?:tool_call|function_call|tool_use|invoke)>[\s\S]*?<\/(?:tool_call|function_call|tool_use|invoke)>/gi, "")
    .replace(/<\/?(?:tool_call|function_call|tool_use|invoke)>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatModelBadge(provider, model) {
  const p = String(provider || "").trim().toLowerCase();
  const m = String(model || "auto").trim();
  if (p === "gizmo") {
    if (m.includes(":")) {
      const idx = m.indexOf(":");
      const sub = m.slice(0, idx).toLowerCase();
      const rest = m.slice(idx + 1);
      const labels = {
        local: "Home PC",
        nvidia: "NVIDIA NIM",
        freellmapi: "FreeLLMAPI",
        opencode: "OpenCode",
        xkiro: "xKiro",
        openai: "OpenAI",
        anthropic: "Anthropic",
        gemini: "Gemini",
        openrouter: "OpenRouter",
      };
      return `${labels[sub] || sub} · ${rest}`;
    }
    return m === "auto" ? "Gizmo Auto" : `Gizmo · ${m}`;
  }
  const providerLabels = {
    ollama: "Ollama",
    llama: "llama.cpp",
    lmstudio: "LM Studio",
    nvidia: "NVIDIA NIM",
    openai: "OpenAI",
    anthropic: "Anthropic",
    gemini: "Gemini",
    openrouter: "OpenRouter",
    custom: "Custom",
  };
  return `${providerLabels[p] || p} · ${m}`;
}

function getLocalModelState(provider, model, modelGroups, modelStatus) {
  const p = String(provider || "").toLowerCase();
  const id = String(model || "");
  const homeModel = p === "gizmo" && id.startsWith("local:");
  if (!homeModel && !["ollama", "llama", "lmstudio"].includes(p)) return null;

  const selected = (modelGroups || []).flatMap((group) => group.models || [])
    .find((item) => item.provider === p && item.id === id);
  const backend = modelStatus?.[homeModel ? "gizmo" : p];
  const label = String(selected?.label || id.replace(/^local:/, "") || p);
  let state = backend?.online ? "Runtime online" : "Runtime offline";
  if (homeModel && selected?.loaded === true) state = "Loaded on Home PC";
  else if (homeModel && selected && selected.loaded === false) state = "Available · not loaded";
  else if (p === "ollama") {
    if (!backend?.online) state = "Ollama offline";
    else if (selected?.loaded === true) state = "Loaded in memory";
    else if (selected?.loadedKnown) state = "Available · not loaded";
    else state = "Available · load state unknown";
  } else if (p === "llama" || p === "lmstudio") {
    if (!backend?.online) state = "Runtime offline";
    else state = selected ? "Loaded" : "Runtime online · model not reported";
  }
  return { label, state, online: Boolean(backend?.online) };
}

function formatDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(1)}s`;
}

function isBrowserTool(name) {
  return (
    name === "browser_test_feature" ||
    name === "browser_research" ||
    name === "agent_browser_run"
  );
}

function isSkydiveTool(name) {
  return String(name || "").startsWith("skydive");
}

function isMediaTool(name) {
  return ["generate_image", "generate_video", "generate_music"].includes(name);
}

function getToolMeta(tool) {
  switch (tool) {
    case "generate_image": return { label: "Generated image", Icon: Image };
    case "generate_video": return { label: "Generated video", Icon: VideoCamera };
    case "generate_music": return { label: "Generated music", Icon: MusicNotes };
    case "list_files":
    case "list_dir":
      return { label: "Listed files", Icon: FolderOpen };
    case "find_files":
      return { label: "Found files", Icon: FolderOpen };
    case "read_file":
      return { label: "Read file", Icon: FileCode };
    case "file_outline":
      return { label: "File outline", Icon: FileCode };
    case "grep_search":
    case "search_code":
      return { label: "Searched code", Icon: MagnifyingGlass };
    case "edit_file":
      return { label: "Edited file", Icon: PencilSimple };
    case "multi_edit":
      return { label: "Multi-edited file", Icon: PencilSimple };
    case "apply_patch":
      return { label: "Applied patch", Icon: PencilSimple };
    case "write_file":
      return { label: "Wrote file", Icon: PencilSimple };
    case "revert_file":
      return { label: "Reverted file", Icon: ArrowCounterClockwise };
    case "run_command":
      return { label: "Ran command", Icon: TerminalWindow };
    case "git_status":
      return { label: "Git status", Icon: GitBranch };
    case "git_diff":
      return { label: "Git diff", Icon: GitBranch };
    case "git_log":
      return { label: "Git history", Icon: GitBranch };
    case "goal_plan":
    case "set_goal_plan":
      return { label: "Updated goal plan", Icon: ListChecks };
    case "create_artifact":
      return { label: "Created artifact", Icon: Sparkle };
    case "browser_test_feature":
      return { label: "Tested in browser", Icon: Globe };
    case "browser_research":
      return { label: "Researched web", Icon: Globe };
    case "agent_browser_run":
      return { label: "Browser agent", Icon: Globe };
    case "web_search":
    case "fetch_url":
    case "wikipedia":
      return { label: "Web lookup", Icon: Globe };
    case "skydive_run":
    case "skydive_screenshot":
      return { label: "Skydive desktop", Icon: Crosshair };
    default:
      return { label: tool || "Tool", Icon: TerminalWindow };
  }
}

function ThinkingBlock({ text, live = false }) {
  const [open, setOpen] = useState(Boolean(live));
  if (!text || !text.trim()) return null;
  const wordCount = text.trim().split(/\s+/).length;
  return (
    <div
      className="my-2 overflow-hidden rounded-xl border"
      style={{
        borderColor: "var(--border-subtle)",
        backgroundColor: "var(--bg-secondary)",
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px]"
      >
        <CaretRight
          size={12}
          style={{ color: "var(--text-faint)" }}
          className={`transition-transform duration-150 shrink-0 ${open ? "rotate-90" : ""}`}
        />
        {live ? (
          <CircleNotch size={13} className="animate-spin accent-text shrink-0" />
        ) : (
          <Brain size={13} className="accent-text shrink-0" />
        )}
        <span className="font-medium" style={{ color: "var(--text-secondary)" }}>
          {live ? "Thinking..." : "Thought process"}
        </span>
        <span
          className="ml-auto font-mono text-[10.5px]"
          style={{ color: "var(--text-faint)" }}
        >
          {wordCount} words
        </span>
      </button>
      {open && (
        <div
          className="border-t px-3.5 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--code-bg)",
            color: "var(--text-muted)",
          }}
        >
          {text.trim()}
        </div>
      )}
    </div>
  );
}

function ToolCallCard({ call, onRevertFile, onOpenInspectorTab }) {
  const [open, setOpen] = useState(Boolean(call.result?.result?.diff || call.tool === "run_command" || isMediaTool(call.tool)));
  const [revertError, setRevertError] = useState("");
  const [revertedPaths, setRevertedPaths] = useState([]);
  const [reverting, setReverting] = useState(false);
  const requestRevert = async (path, revision) => {
    setReverting(true);
    setRevertError("");
    try {
      const result = await onRevertFile(path, revision);
      if (!result?.ok) throw new Error(result?.error || "Revert failed");
      setRevertedPaths((paths) => [...paths, path]);
    } catch (error) {
      setRevertError(error.message || "Revert failed");
    } finally {
      setReverting(false);
    }
  };
  const browserCall = isBrowserTool(call.tool);
  const skydiveCall = isSkydiveTool(call.tool);
  const { label, Icon: ToolIcon } = getToolMeta(call.tool);

  const statusIcon =
    call.status === "running" || call.status === "awaiting_approval" ? (
      <CircleNotch size={14} className="animate-spin accent-text shrink-0" />
    ) : call.status === "error" ? (
      <WarningCircle size={14} className="text-rose-400 shrink-0" />
    ) : (
      <CheckCircle size={14} className="text-emerald-400 shrink-0" />
    );

  const summaryArg =
    call.params?.path ||
    call.params?.url ||
    call.params?.query_or_url ||
    call.params?.command ||
    call.params?.task ||
    call.params?.query ||
    call.params?.pattern ||
    call.params?.title ||
    call.params?.goal ||
    call.params?.prompt ||
    call.params?.dir ||
    "";

  const lineRange =
    call.tool === "read_file" && (call.params?.start_line || call.params?.end_line)
      ? `:${call.params?.start_line || 1}-${call.params?.end_line || ""}`
      : "";

  const stats = diffStats(call.result?.result?.diff);
  const durationLabel = formatDuration(call.durationMs);

  return (
    <div
      className="my-1.5 overflow-hidden rounded-xl border"
      style={{
        borderColor: browserCall
          ? "var(--accent-border)"
          : call.status === "error"
            ? "rgba(244, 63, 94, 0.3)"
            : "var(--border-subtle)",
        backgroundColor: "var(--bg-secondary)",
      }}
    >
      <div className="flex w-full items-center gap-2 px-3 py-2 text-[12px] transition-colors">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex flex-1 min-w-0 items-center gap-2 text-left"
        >
          <CaretRight
            size={12}
            style={{ color: "var(--text-faint)" }}
            className={`transition-transform duration-150 shrink-0 ${open ? "rotate-90" : ""}`}
          />
          {statusIcon}
          <ToolIcon
            size={14}
            className={`shrink-0 ${browserCall || skydiveCall ? "accent-text" : ""}`}
            style={browserCall || skydiveCall ? undefined : { color: "var(--text-muted)" }}
          />
          <span
            className="font-medium shrink-0"
            style={{ color: "var(--text-main)" }}
          >
            {label}
          </span>
          {summaryArg && (
            <span
              className="truncate font-mono text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              {String(summaryArg).slice(0, 72)}{lineRange}
            </span>
          )}
        </button>

        {stats && (
          <span className="flex items-center gap-1.5 font-mono text-[10.5px] shrink-0">
            <span className="text-emerald-400">+{stats.add}</span>
            <span className="text-rose-400">-{stats.del}</span>
          </span>
        )}

        {durationLabel && (
          <span
            className="font-mono text-[10px] shrink-0"
            style={{ color: "var(--text-faint)" }}
          >
            {durationLabel}
          </span>
        )}

        {(browserCall || skydiveCall) && onOpenInspectorTab && (
          <button
            type="button"
            onClick={() => onOpenInspectorTab(browserCall ? "browser" : "skydive")}
            className="gizmo-btn flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-mono accent-soft shrink-0"
            title={browserCall ? "Inspect live browser view" : "Inspect live Skydive view"}
          >
            <span>Inspect</span>
            <ArrowUpRight size={10} />
          </button>
        )}

        {call.result?.result?.canRevert && call.result?.result?.revision && call.params?.path && onRevertFile &&
          !revertedPaths.includes(call.params.path) && (
          <button
            type="button"
            disabled={reverting}
            onClick={() => requestRevert(call.params.path, call.result.result.revision)}
            className="gizmo-btn flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-mono text-amber-400 hover:bg-amber-500/20 shrink-0"
            title="Revert this edit"
          >
            <ArrowCounterClockwise size={11} />
            Revert
          </button>
        )}
      </div>

      {revertError && <p role="alert" className="px-3 py-1 text-[11px] text-rose-300">{revertError}</p>}
      {open && (
        <div
          className="border-t p-3 font-mono text-[11.5px] space-y-2 overflow-x-auto"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--code-bg)",
          }}
        >
          {call.tool === "apply_patch" && Array.isArray(call.result?.result?.files) && (
            <div className="space-y-1">
              {call.result.result.files.map((file) => (
                <div key={file.path} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate" style={{ color: "var(--text-secondary)" }}>{file.path}</span>
                  {file.canRevert && file.revision && onRevertFile && !revertedPaths.includes(file.path) && (
                    <button type="button" aria-label={`Revert ${file.path}`} disabled={reverting}
                      onClick={() => requestRevert(file.path, file.revision)}
                      className="gizmo-btn flex items-center gap-1 rounded-md border border-amber-500/30 px-2 py-0.5 text-amber-400">
                      <ArrowCounterClockwise size={11} /> Revert
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!call.result?.result?.diff && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                Arguments ({call.tool})
              </div>
              <pre className="text-slate-300 whitespace-pre-wrap break-all">
                {JSON.stringify(call.params || {}, null, 2)}
              </pre>
            </div>
          )}
          {call.tool === "run_command" && (call.output || call.result?.result) && (
            <div className="space-y-2">
              {["stdout", "stderr"].map((stream) => {
                const text = call.result?.result?.[stream] ?? call.output?.[stream];
                return text ? (
                  <div key={stream}>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">{stream}</div>
                    <pre className={`max-h-60 overflow-y-auto whitespace-pre-wrap break-all ${stream === "stderr" ? "text-rose-300" : "text-slate-300"}`}>
                      {text}
                    </pre>
                  </div>
                ) : null;
              })}
              {call.result?.result && (
                <div className="text-[11px] text-slate-400">
                  {call.result.result.canceled ? "Stopped" : call.result.result.timedOut ? "Timed out" :
                    `Exit code ${call.result.result.exitCode ?? "unknown"}`}
                </div>
              )}
            </div>
          )}
          {call.tool === "run_command" && call.result?.error && (
            <p className="text-rose-300">{call.result.error}</p>
          )}
          {isMediaTool(call.tool) && call.output?.stdout && call.status === "running" && (
            <pre className="whitespace-pre-wrap text-slate-400">{call.output.stdout}</pre>
          )}
          {isMediaTool(call.tool) && call.result?.result?.outputs && <MediaOutputs outputs={call.result.result.outputs} />}
          {call.result && call.tool !== "run_command" && !(isMediaTool(call.tool) && call.result?.result?.outputs) && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                {call.result?.result?.diff ? "File Diff" : call.status === "error" ? "Error" : "Output"}
              </div>
              {call.result?.result?.diff ? (
                <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap break-all">
                  {String(call.result.result.diff)
                    .split(/\r?\n/)
                    .map((line, i) => (
                      <div
                        key={i}
                        className={
                          line.startsWith("+") && !line.startsWith("+++")
                            ? "text-emerald-300 bg-emerald-500/10 px-1.5"
                            : line.startsWith("-") && !line.startsWith("---")
                              ? "text-rose-300 bg-rose-500/10 px-1.5"
                              : "text-slate-400 px-1.5"
                        }
                      >
                        {line || " "}
                      </div>
                    ))}
                </pre>
              ) : (
                <pre
                  className={`max-h-56 overflow-y-auto whitespace-pre-wrap break-all ${
                    call.status === "error" ? "text-rose-300" : "text-slate-400"
                  }`}
                >
                  {JSON.stringify(call.result, null, 2).slice(0, 4000)}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="gizmo-btn flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
      style={{ color: "var(--text-muted)" }}
    >
      {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
      <span>{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

const CODE_STARTERS = [
  { label: "Map this repo", prompt: "Inspect this repo, map the entry points, and create a goal plan" },
  { label: "Review git diff", prompt: "/review" },
  { label: "Run tests & fix", prompt: "/test" },
  { label: "Plan a feature", prompt: "/plan Build a clean new feature in this project" },
];

const WORK_STARTERS = [
  { label: "Deep research", prompt: "/research Compare the best local vision models for Linux desktops" },
  { label: "Draft a brief", prompt: "Draft a structured project brief and save it as a Work Artifact" },
  { label: "Study & quiz", prompt: "Explain how transformers work step-by-step and quiz me after" },
  { label: "Quick analysis", prompt: "Summarize key trade-offs between SQLite, DuckDB, and Postgres" },
];

function ModelRecovery({ recovery, onLoadModel, onContinue }) {
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await onLoadModel?.(recovery.model);
      if (result?.error) setError(result.error);
      else if (result?.loadedModel) setLoaded(true);
    } catch (err) {
      setError(err.message || "Model loading failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-2 space-y-2">
      {loaded ? (
        <p className="text-[12px] text-emerald-400">Model loaded. Continue when ready.</p>
      ) : (
        <>
          <button type="button" disabled={loading} onClick={load}
            className="gizmo-btn accent-soft rounded-lg border px-3 py-1.5 text-[12px] disabled:opacity-60">
            {loading ? "Loading model..." : "Load selected model"}
          </button>
          <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
            You can also choose another model in the model picker.
          </p>
        </>
      )}
      {error && <p className="text-[12px] text-rose-300">{error}</p>}
      {loaded && (
        <button type="button" onClick={onContinue}
          className="gizmo-btn accent-soft rounded-lg border px-3 py-1.5 text-[12px]">
          Continue work
        </button>
      )}
    </div>
  );
}

export default function ChatView({
  mode,
  messages,
  streamingText,
  streamingThinking,
  streamingTools,
  streamingStatus,
  pendingToolApproval,
  onApproveTool,
  onRevertFile,
  onOpenInspectorTab,
  busy,
  onQuickPrompt,
  onLoadModel,
  reducedMotion,
  activeProvider,
  activeModel,
  modelGroups,
  modelStatus,
}) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText, streamingThinking, streamingTools]);

  const starters = mode === "code" ? CODE_STARTERS : WORK_STARTERS;
  const activeTool = (streamingTools || []).find((t) => t.status === "running");
  const localModel = getLocalModelState(activeProvider, activeModel, modelGroups, modelStatus);

  if (!messages.length && !busy) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 overflow-y-auto">
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
          className="flex w-full max-w-xl flex-col items-center text-center"
        >
          <div className="mb-5">
            <GizmoLogo size={48} glow />
          </div>

          <h1
            className="text-[24px] font-semibold tracking-tight"
            style={{ color: "var(--text-main)" }}
          >
            {mode === "code" ? "What should we build?" : "What are we working on?"}
          </h1>

          <p
            className="mt-1.5 text-[13.5px] max-w-[44ch]"
            style={{ color: "var(--text-muted)" }}
          >
            {mode === "code"
              ? "Inspect repositories, edit files with inline diffs, run tests, and verify UI live in the browser."
              : "Research live sources, draft documents, build artifacts, and automate desktop tasks."}
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
            {starters.map((item, idx) => (
              <motion.button
                key={item.label}
                type="button"
                initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  delay: reducedMotion ? 0 : 0.04 * idx + 0.06,
                  duration: 0.2,
                  ease: [0.23, 1, 0.32, 1],
                }}
                onClick={() => onQuickPrompt?.(item.prompt)}
                className="gizmo-btn group flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <span>{item.label}</span>
                <ArrowUpRight
                  size={12}
                  className="opacity-50 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 accent-text"
                />
              </motion.button>
            ))}
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-3xl space-y-6">
        {messages.map((msg, i) => {
          const recovery = modelRecoveryFor(msg);
          return (
          <motion.div
            key={msg.id || i}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className={msg.role === "user" ? "flex flex-col items-end gap-1.5" : ""}
          >
            {msg.role === "user" ? (
              <>
                {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                  <div className="flex max-w-[82%] flex-wrap justify-end gap-1.5">
                    {msg.attachments.map((att, idx) => (
                      <span
                        key={att.id || idx}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-mono"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--surface-subtle)",
                          color: "var(--text-muted)",
                        }}
                      >
                        {att.kind === "screenshot" ? (
                          <Image size={12} className="accent-text shrink-0" />
                        ) : (
                          <FileText size={12} className="accent-text shrink-0" />
                        )}
                        <span className="max-w-[160px] truncate">{att.name || "Attachment"}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div
                  className="max-w-[82%] rounded-2xl border px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--accent-border)",
                    color: "var(--text-main)",
                  }}
                >
                  {msg.content}
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <div
                    className="flex items-center gap-2 text-[11px] font-mono"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <GizmoLogo size={18} />
                    <span
                      className="font-semibold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Gizmo
                    </span>
                    {msg.provider && (
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: "var(--surface-subtle)",
                          color: "var(--text-muted)",
                        }}
                      >
                        {formatModelBadge(msg.provider, msg.model)}
                      </span>
                    )}
                    {msg.effort && <span>{msg.effort}</span>}
                  </div>
                  <CopyButton text={sanitizeAssistantMarkdown(msg.content)} />
                </div>

                {msg.thinking && <ThinkingBlock text={msg.thinking} />}

                {msg.contextCompacted && (
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Earlier context was condensed to fit the conversation budget.
                  </div>
                )}

                {Array.isArray(msg.selectedSkills) && msg.selectedSkills.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5" aria-label="Skills used for this response">
                    <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>Skills</span>
                    {msg.selectedSkills.map((skill) => (
                      <span key={skill.id} title={`${skill.source} skill`}
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                        style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
                        <Sparkle size={11} className="accent-text" aria-hidden="true" />
                        {skill.name}
                      </span>
                    ))}
                  </div>
                )}

                {Array.isArray(msg.toolCalls) &&
                  msg.toolCalls.map((call) => (
                    <ToolCallCard
                      key={call.id}
                      call={call}
                      onRevertFile={onRevertFile}
                      onOpenInspectorTab={onOpenInspectorTab}
                    />
                  ))}

                {msg.error ? (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-[13px] text-rose-300">
                    {msg.error}
                  </div>
                ) : (
                  <div
                    className="gizmo-prose"
                    dangerouslySetInnerHTML={{
                      __html: marked.parse(sanitizeAssistantMarkdown(
                        recovery && !msg.modelRecovery
                          ? "The selected local model is no longer loaded on the Gizmo server. " +
                            "Load it again or choose another model."
                          : msg.content,
                      )),
                    }}
                  />
                )}
                {recovery && i === messages.length - 1 && !busy && (
                  <ModelRecovery recovery={recovery} onLoadModel={onLoadModel}
                    onContinue={() => onQuickPrompt?.(
                      "Continue the previous task from the current state. Inspect completed tool actions and " +
                      "avoid repeating completed changes, then finish and verify the remaining work."
                    )} />
                )}
                {msg.stopReason && !recovery && i === messages.length - 1 && !busy && (
                  <button type="button" className="gizmo-btn accent-soft mt-2 rounded-lg border px-3 py-1.5 text-[12px]"
                    onClick={() => onQuickPrompt?.(
                      "Continue the previous task from the current state. Inspect the completed tool actions and workspace as needed. " +
                      "Avoid repeating completed changes, then finish and verify the remaining work."
                    )}>
                    Continue work
                  </button>
                )}
              </div>
            )}
          </motion.div>
          );
        })}

        {busy && (
          <div className="space-y-2">
            <div
              className="flex items-center gap-2.5 text-[11.5px] font-mono"
              style={{ color: "var(--text-muted)" }}
            >
              <CircleNotch size={14} className="animate-spin accent-text" />
              <span>
                {activeTool
                  ? `${getToolMeta(activeTool.tool).label}...`
                  : streamingStatus || (streamingThinking && !streamingText
                    ? "Gizmo is thinking…"
                    : streamingText
                      ? "Gizmo is writing…"
                      : localModel
                        ? localModel.online
                          ? `Waiting for ${localModel.label}…`
                          : `Connecting to ${localModel.label}…`
                        : "Waiting for the model…")}
              </span>
            </div>
            {localModel && (
              <div
                role="status"
                className="ml-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] font-mono"
                style={{ color: "var(--text-faint)" }}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${localModel.online ? "bg-emerald-400" : "bg-rose-400"}`}
                />
                <span>Local model: {localModel.label}</span>
                <span aria-hidden="true">·</span>
                <span>{localModel.state}</span>
              </div>
            )}
            <div className="gizmo-shimmer-bar w-44" />

            {streamingThinking && <ThinkingBlock text={streamingThinking} live />}

            {(streamingTools || []).map((call) => (
              <ToolCallCard
                key={call.id}
                call={call}
                onRevertFile={onRevertFile}
                onOpenInspectorTab={onOpenInspectorTab}
              />
            ))}
            {pendingToolApproval && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold text-amber-300">
                    Approval Required: {pendingToolApproval.tool}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onApproveTool?.(false, false)}
                      className="gizmo-btn rounded-lg border px-3 py-1 text-[11.5px]"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-elevated)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      Deny
                    </button>
                    <button
                      type="button"
                      onClick={() => onApproveTool?.(true, false)}
                      className="gizmo-btn rounded-lg accent-bg px-3 py-1 text-[11.5px] font-semibold hover:brightness-110"
                    >
                      Approve &amp; Run
                    </button>
                    {!isMediaTool(pendingToolApproval.tool) && <button
                      type="button"
                      onClick={() => onApproveTool?.(true, true)}
                      className="gizmo-btn rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-[11.5px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                      title="Approve and switch to Full Auto so Gizmo can run commands without pausing"
                    >
                      Always Allow
                    </button>}
                  </div>
                </div>
                <pre
                  className="max-h-36 overflow-auto rounded-lg p-2 font-mono text-[11px] text-amber-200/90 whitespace-pre-wrap break-all"
                  style={{ backgroundColor: "var(--code-bg)" }}
                >
                  {JSON.stringify(pendingToolApproval.params || {}, null, 2)}
                </pre>
              </div>
            )}
            {streamingText && (
              <div
                className="gizmo-prose"
                dangerouslySetInnerHTML={{
                  __html: marked.parse(sanitizeAssistantMarkdown(streamingText)),
                }}
              />
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
