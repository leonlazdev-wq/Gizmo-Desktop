import React, { useState } from "react";
import { NotePencil, Sparkle, Copy, Check, DownloadSimple } from "@phosphor-icons/react";

export default function WorkInspector({ messages, skills, onOpenSkills }) {
  const [notes, setNotes] = useState("");
  const [copied, setCopied] = useState(false);

  const latestAssistant = [...(messages || [])]
    .reverse()
    .find((m) => m.role === "assistant" && m.content);

  const activeSkills = (skills || []).filter((s) => s.enabled);

  const copyLatest = () => {
    if (!latestAssistant?.content) return;
    navigator.clipboard.writeText(latestAssistant.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const exportMarkdown = () => {
    const content = notes.trim() || latestAssistant?.content || "";
    if (!content) return;
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gizmo-work-draft.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <aside className="hidden xl:flex w-[340px] shrink-0 flex-col border-l border-white/[0.07] bg-[#0b0c0f]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
        <div className="flex items-center gap-2 text-[12px] font-medium text-zinc-200">
          <NotePencil size={15} className="accent-text" />
          <span>Work Canvas</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyLatest}
            disabled={!latestAssistant}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-35"
            title="Copy latest draft"
          >
            {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
          </button>
          <button
            type="button"
            onClick={exportMarkdown}
            disabled={!notes.trim() && !latestAssistant}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-35"
            title="Export Markdown"
          >
            <DownloadSimple size={13} />
          </button>
        </div>
      </div>

      {/* Scratchpad */}
      <div className="flex-1 flex flex-col p-3.5 gap-3 overflow-y-auto">
        <div className="flex-1 flex flex-col">
          <label className="mb-1.5 text-[10.5px] font-mono uppercase tracking-wider text-zinc-500">
            Scratchpad & Brief
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Jot down outlines, pasted quotes, or edit your deliverable here..."
            className="flex-1 min-h-[200px] w-full resize-none rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 text-[12.5px] leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-white/[0.18] focus:outline-none"
          />
        </div>

        {/* Active Skills summary */}
        <div className="border-t border-white/[0.06] pt-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-500">
              Active Skills ({activeSkills.length})
            </span>
            <button
              type="button"
              onClick={onOpenSkills}
              className="text-[11px] accent-text hover:underline"
            >
              Manage
            </button>
          </div>
          {activeSkills.length === 0 ? (
            <div className="text-[12px] text-zinc-600">No skills enabled.</div>
          ) : (
            <div className="space-y-1.5">
              {activeSkills.slice(0, 6).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-[12px] text-zinc-300"
                >
                  <Sparkle size={12} className="accent-text shrink-0" />
                  <span className="truncate">{s.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
