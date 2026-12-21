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
  Image,
} from "@phosphor-icons/react";
import GizmoLogo from "./GizmoLogo";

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

function ToolCallCard({ call, onRevertFile, onOpenInspectorTab }) {
  const [open, setOpen] = useState(Boolean(call.result?.result?.diff));
  const browserCall = isBrowserTool(call.tool);
  const skydiveCall = isSkydiveTool(call.tool);

  const statusIcon =
    call.status === "running" ? (
      <CircleNotch size={14} className="animate-spin accent-text shrink-0" />
    ) : call.status === "error" ? (
      <WarningCircle size={14} className="text-rose-400 shrink-0" />
    ) : (
      <CheckCircle size={14} className="text-emerald-400 shrink-0" />
    );

  const ToolIcon = browserCall
    ? Globe
    : skydiveCall
      ? Crosshair
      : TerminalWindow;

  const summaryArg =
    call.params?.path ||
    call.params?.url ||
    call.params?.query_or_url ||
    call.params?.command ||
    call.params?.task ||
    call.params?.query ||
    call.params?.title ||
    call.params?.dir ||
    "";

  const stats = diffStats(call.result?.result?.diff);

  return (
    <div
      className="my-2 overflow-hidden rounded-xl border"
      style={{
        borderColor: browserCall
          ? "var(--accent-border)"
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
            className={`shrink-0 ${browserCall ? "accent-text" : ""}`}
            style={browserCall ? undefined : { color: "var(--text-muted)" }}
          />
          <span
            className="font-mono font-medium shrink-0"
            style={{ color: "var(--text-main)" }}
          >
            {call.tool}
          </span>
          {summaryArg && (
            <span
              className="truncate font-mono text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              {String(summaryArg).slice(0, 72)}
            </span>
          )}
        </button>

        {stats && (
          <span className="flex items-center gap-1.5 font-mono text-[10.5px] shrink-0">
            <span className="text-emerald-400">+{stats.add}</span>
            <span className="text-rose-400">-{stats.del}</span>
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

        {call.result?.result?.canRevert && call.params?.path && onRevertFile && (
          <button
            type="button"
            onClick={() => onRevertFile(call.params.path)}
            className="gizmo-btn flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-mono text-amber-400 hover:bg-amber-500/20 shrink-0"
            title="Revert this edit"
          >
            <ArrowCounterClockwise size={11} />
            Revert
          </button>
        )}
      </div>

      {open && (
        <div
          className="border-t p-3 font-mono text-[11.5px] space-y-2 overflow-x-auto"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--code-bg)",
          }}
        >
          {!call.result?.result?.diff && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                Arguments
              </div>
              <pre className="text-slate-300 whitespace-pre-wrap break-all">
                {JSON.stringify(call.params || {}, null, 2)}
              </pre>
            </div>
          )}
          {call.result && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                {call.result?.result?.diff ? "File Diff" : "Output"}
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
                <pre className="max-h-56 overflow-y-auto text-slate-400 whitespace-pre-wrap break-all">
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

export default function ChatView({
  mode,
  messages,
  streamingText,
  streamingTools,
  pendingToolApproval,
  onApproveTool,
  onRevertFile,
  onOpenInspectorTab,
  busy,
  onQuickPrompt,
  reducedMotion,
}) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText, streamingTools]);

  const starters = mode === "code" ? CODE_STARTERS : WORK_STARTERS;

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
        {messages.map((msg, i) => (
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
                        {msg.provider}:{msg.model || "auto"}
                      </span>
                    )}
                    {msg.effort && <span>{msg.effort}</span>}
                  </div>
                  <CopyButton text={msg.content} />
                </div>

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
                      __html: marked.parse(String(msg.content || "")),
                    }}
                  />
                )}
              </div>
            )}
          </motion.div>
        ))}

        {busy && (
          <div className="space-y-2.5">
            <div
              className="flex items-center gap-2.5 text-[11.5px] font-mono"
              style={{ color: "var(--text-muted)" }}
            >
              <CircleNotch size={14} className="animate-spin accent-text" />
              <span>Gizmo is working...</span>
            </div>
            <div className="gizmo-shimmer-bar w-44" />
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
                      onClick={() => onApproveTool?.(false)}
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
                      onClick={() => onApproveTool?.(true)}
                      className="gizmo-btn rounded-lg accent-bg px-3 py-1 text-[11.5px] font-semibold hover:brightness-110"
                    >
                      Approve &amp; Run
                    </button>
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
                dangerouslySetInnerHTML={{ __html: marked.parse(streamingText) }}
              />
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
