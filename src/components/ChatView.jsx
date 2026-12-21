import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { marked } from "marked";
import {
  TerminalWindow,
  CheckCircle,
  WarningCircle,
  CircleNotch,
  CaretRight,
  Code,
  Briefcase,
  FolderOpen,
  Copy,
  Check,
} from "@phosphor-icons/react";

marked.setOptions({ breaks: true, gfm: true });

function ToolCallCard({ call }) {
  const [open, setOpen] = useState(false);
  const statusIcon =
    call.status === "running" ? (
      <CircleNotch size={14} className="animate-spin accent-text" />
    ) : call.status === "error" ? (
      <WarningCircle size={14} className="text-rose-400" />
    ) : (
      <CheckCircle size={14} className="text-emerald-400" />
    );

  const summaryArg =
    call.params?.path ||
    call.params?.command ||
    call.params?.query ||
    call.params?.url ||
    call.params?.dir ||
    "";

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e1014]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] hover:bg-white/[0.03] transition"
      >
        <CaretRight
          size={12}
          className={`text-zinc-500 transition-transform ${open ? "rotate-90" : ""}`}
        />
        {statusIcon}
        <TerminalWindow size={14} className="text-zinc-400" />
        <span className="font-mono font-medium text-zinc-200">{call.tool}</span>
        {summaryArg && (
          <span className="truncate font-mono text-[11px] text-zinc-500">
            {String(summaryArg).slice(0, 72)}
          </span>
        )}
      </button>
      {open && (
        <div className="border-t border-white/[0.06] bg-black/40 p-3 font-mono text-[11.5px] space-y-2 overflow-x-auto">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
              Arguments
            </div>
            <pre className="text-zinc-300 whitespace-pre-wrap break-all">
              {JSON.stringify(call.params || {}, null, 2)}
            </pre>
          </div>
          {call.result && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                {call.result?.result?.diff ? "Unified Diff" : "Output"}
              </div>
              {call.result?.result?.diff ? (
                <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap break-all">
                  {String(call.result.result.diff)
                    .split(/\r?\n/)
                    .map((line, i) => (
                      <div
                        key={i}
                        className={
                          line.startsWith("+") && !line.startsWith("+++")
                            ? "text-emerald-300 bg-emerald-500/10 px-1"
                            : line.startsWith("-") && !line.startsWith("---")
                              ? "text-rose-300 bg-rose-500/10 px-1"
                              : "text-zinc-400 px-1"
                        }
                      >
                        {line || " "}
                      </div>
                    ))}
                </pre>
              ) : (
                <pre className="max-h-56 overflow-y-auto text-zinc-400 whitespace-pre-wrap break-all">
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
      className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition"
    >
      {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
      <span>{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

export default function ChatView({
  mode,
  messages,
  streamingText,
  streamingTools,
  pendingToolApproval,
  onApproveTool,
  busy,
  workspacePath,
  onPickWorkspace,
  onQuickPrompt,
}) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText, streamingTools]);

  const starterPrompts =
    mode === "code"
      ? [
          "Inspect this repository's architecture and summarize the entry points",
          "Check git status and review my uncommitted changes for bugs",
          "Run the test suite and diagnose any failing checks",
          "Find performance bottlenecks and propose a minimal refactor",
        ]
      : [
          "Research and compare the top open-source local vision models for Linux",
          "Draft a structured project roadmap with milestones and risks",
          "Summarize my notes into a crisp executive brief with action items",
          "Help me study and quiz me on key concepts step by step",
        ];

  if (!messages.length && !busy) {
    const ModeIcon = mode === "code" ? Code : Briefcase;
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
          className="w-full max-w-2xl"
        >
          <div className="mb-6 flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <ModeIcon size={22} weight="duotone" className="accent-text" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                {mode === "code" ? "Code Studio" : "Work Studio"}
              </h1>
              <p className="mt-1 text-[13.5px] leading-relaxed text-zinc-400">
                {mode === "code"
                  ? "Direct local file access, git diffs, terminal execution, and custom engineering skills — powered by your Gizmo server or local models."
                  : "Focused writing, multi-source research, study coaching, and full Gizmo web tools in a distraction-free desktop workspace."}
              </p>
            </div>
          </div>

          {mode === "code" && !workspacePath && (
            <button
              type="button"
              onClick={onPickWorkspace}
              className="mb-5 flex w-full items-center justify-between rounded-xl border border-dashed border-white/[0.16] bg-white/[0.02] px-4 py-3 text-left transition hover:border-emerald-500/40 hover:bg-white/[0.04]"
            >
              <div className="flex items-center gap-3">
                <FolderOpen size={18} className="accent-text" />
                <div>
                  <div className="text-[13px] font-medium text-zinc-200">
                    Open a repository or folder
                  </div>
                  <div className="text-[11.5px] text-zinc-500">
                    Unlock file explorer, live git diffs, and shell tools in Code Mode
                  </div>
                </div>
              </div>
              <span className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-[11.5px] text-zinc-300">
                Browse
              </span>
            </button>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {starterPrompts.map((p, idx) => (
              <motion.button
                key={idx}
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.05 * idx, duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
                onClick={() => onQuickPrompt(p)}
                className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 text-left text-[12.5px] leading-snug text-zinc-300 transition hover:border-white/[0.16] hover:bg-white/[0.05] hover:text-white active:scale-[0.985]"
              >
                {p}
              </motion.button>
            ))}
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-5 py-6">
      <div className="mx-auto max-w-4xl space-y-6">
        {messages.map((msg, i) => (
          <motion.div
            key={msg.id || i}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className={msg.role === "user" ? "flex justify-end" : ""}
          >
            {msg.role === "user" ? (
              <div className="max-w-[80%] rounded-2xl border border-white/[0.09] bg-[#171920] px-4 py-2.5 text-[14px] leading-relaxed text-zinc-100 whitespace-pre-wrap">
                {msg.content}
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-500">
                    <span className="h-1.5 w-1.5 rounded-full accent-bg" />
                    <span>Gizmo</span>
                    {msg.model && <span>· {msg.model}</span>}
                    {msg.effort && <span>· {msg.effort}</span>}
                  </div>
                  <CopyButton text={msg.content} />
                </div>

                {Array.isArray(msg.toolCalls) &&
                  msg.toolCalls.map((call) => <ToolCallCard key={call.id} call={call} />)}

                {msg.error ? (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-[13px] text-rose-200">
                    {msg.error}
                  </div>
                ) : (
                  <div
                    className="gizmo-prose text-zinc-200"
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
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
              <CircleNotch size={13} className="animate-spin accent-text" />
              <span>Working...</span>
            </div>
            {(streamingTools || []).map((call) => (
              <ToolCallCard key={call.id} call={call} />
            ))}
            {pendingToolApproval && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold text-amber-200">
                    Codex Approval · {pendingToolApproval.tool}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onApproveTool?.(false)}
                      className="rounded-lg border border-white/[0.14] bg-black/40 px-3 py-1 text-[11.5px] text-zinc-200 hover:bg-white/[0.08]"
                    >
                      Deny
                    </button>
                    <button
                      type="button"
                      onClick={() => onApproveTool?.(true)}
                      className="rounded-lg accent-bg px-3 py-1 text-[11.5px] font-semibold text-zinc-950 hover:brightness-110"
                    >
                      Approve &amp; Run
                    </button>
                  </div>
                </div>
                <pre className="max-h-36 overflow-auto rounded-lg bg-black/40 p-2 font-mono text-[11px] text-amber-100/90 whitespace-pre-wrap break-all">
                  {JSON.stringify(pendingToolApproval.params || {}, null, 2)}
                </pre>
              </div>
            )}
            {streamingText && (
              <div
                className="gizmo-prose text-zinc-200"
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
