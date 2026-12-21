import React, { useState } from "react";
import { marked } from "marked";
import {
  NotePencil,
  Sparkle,
  Copy,
  Check,
  DownloadSimple,
  FileText,
} from "@phosphor-icons/react";

export default function WorkInspector({ messages, skills, artifacts, onOpenSkills }) {
  const [tab, setTab] = useState("artifacts"); // artifacts | notes
  const [selectedArtifactId, setSelectedArtifactId] = useState(null);
  const [notes, setNotes] = useState("");
  const [copied, setCopied] = useState(false);

  const list = artifacts || [];
  const selectedArtifact =
    list.find((a) => a.id === selectedArtifactId) || list[0] || null;

  const latestAssistant = [...(messages || [])]
    .reverse()
    .find((m) => m.role === "assistant" && m.content);

  const activeSkills = (skills || []).filter((s) => s.enabled);

  const copyActive = () => {
    const text = selectedArtifact?.content || notes.trim() || latestAssistant?.content || "";
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const exportMarkdown = () => {
    const content = selectedArtifact?.content || notes.trim() || latestAssistant?.content || "";
    if (!content) return;
    const slug = (selectedArtifact?.title || "gizmo-work-draft")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <aside className="flex w-[364px] shrink-0 flex-col border-l border-white/[0.07] bg-[#0b0c0f]">
      {/* Header Tabs */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab("artifacts")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
              tab === "artifacts"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <FileText size={13} className={tab === "artifacts" ? "accent-text" : ""} />
            <span>Artifacts ({list.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("notes")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
              tab === "notes"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <NotePencil size={13} className={tab === "notes" ? "accent-text" : ""} />
            <span>Scratchpad</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyActive}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            title="Copy content"
          >
            {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
          </button>
          <button
            type="button"
            onClick={exportMarkdown}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            title="Download Markdown"
          >
            <DownloadSimple size={13} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 flex flex-col p-3.5 gap-3 overflow-hidden">
        {tab === "artifacts" ? (
          list.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center px-4">
              <FileText size={26} className="text-zinc-600 mb-2" />
              <div className="text-[12.5px] font-medium text-zinc-300">Work Artifacts</div>
              <p className="mt-1 text-[11.5px] text-zinc-500 max-w-[26ch] leading-relaxed">
                Reports, briefs, study guides, and diagrams created by Gizmo appear here for instant review &amp; export.
              </p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col overflow-hidden gap-2.5">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {list.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => setSelectedArtifactId(art.id)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      selectedArtifact?.id === art.id
                        ? "accent-soft"
                        : "border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {art.title}
                  </button>
                ))}
              </div>
              {selectedArtifact && (
                <div className="flex-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#090a0d] p-3.5">
                  {selectedArtifact.kind === "code" || selectedArtifact.kind === "mermaid" ? (
                    <pre className="font-mono text-[11.5px] text-zinc-300 whitespace-pre-wrap">
                      {selectedArtifact.content}
                    </pre>
                  ) : (
                    <div
                      className="gizmo-prose text-zinc-200 text-[12.5px]"
                      dangerouslySetInnerHTML={{
                        __html: marked.parse(selectedArtifact.content || ""),
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          )
        ) : (
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Jot down outlines, pasted quotes, or edit your deliverable here..."
            className="flex-1 w-full resize-none rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 text-[12.5px] leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-white/[0.18] focus:outline-none"
          />
        )}

        {/* Active Skills summary */}
        <div className="border-t border-white/[0.06] pt-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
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
            <div className="text-[11.5px] text-zinc-600">No skills enabled.</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {activeSkills.slice(0, 6).map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 text-[11px] text-zinc-300"
                >
                  <Sparkle size={11} className="accent-text shrink-0" />
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
