import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { marked } from "marked";
import {
  Folder,
  FileCode,
  GitBranch,
  Terminal,
  ArrowsClockwise,
  Play,
  Stop,
  FolderOpen,
  ListChecks,
  CheckCircle,
  WarningCircle,
  Circle,
  CircleNotch,
  FloppyDisk,
  ArrowCounterClockwise,
  PencilSimple,
  Plus,
  FileText,
  NotePencil,
  Sparkle,
  Copy,
  Check,
  DownloadSimple,
  Globe,
  Crosshair,
  Microphone,
  Camera,
  X,
  ArrowSquareOut,
} from "@phosphor-icons/react";

function ColorDiff({ diffText }) {
  if (!diffText) {
    return (
      <div className="text-[12px]" style={{ color: "var(--text-faint)" }}>
        No uncommitted changes.
      </div>
    );
  }
  return (
    <pre
      className="max-h-[420px] overflow-auto rounded-lg border p-2.5 font-mono text-[10.5px] leading-relaxed"
      style={{
        borderColor: "var(--border-subtle)",
        backgroundColor: "var(--code-bg)",
      }}
    >
      {diffText.split(/\r?\n/).map((line, i) => {
        let cls = "text-slate-400";
        if (line.startsWith("+") && !line.startsWith("+++")) {
          cls = "text-emerald-300 bg-emerald-500/10";
        } else if (line.startsWith("-") && !line.startsWith("---")) {
          cls = "text-rose-300 bg-rose-500/10";
        } else if (line.startsWith("@@")) {
          cls = "text-cyan-300";
        }
        return (
          <div key={i} className={`px-1 ${cls}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export default function StudioInspector({
  mode,
  activeTab,
  onTabChange,
  onClose,
  workspacePath,
  onPickWorkspace,
  goalPlan,
  onUpdateGoalPlan,
  recentEdits,
  messages,
  skills,
  artifacts,
  onOpenSkills,
  browserState,
  skydiveState,
  wakeListening,
  onToggleWake,
  onStartSkydive,
  onStopSkydive,
  onApproveSkydive,
  onOpenExternal,
}) {
  const showSkydiveTab = Boolean(
    skydiveState?.active ||
      skydiveState?.running ||
      skydiveState?.pendingApproval ||
      skydiveState?.latestScreenshot ||
      (skydiveState?.events || []).length > 0 ||
      activeTab === "skydive",
  );

  const tabs =
    mode === "code"
      ? [
          { id: "goals", label: "Goals", icon: ListChecks },
          { id: "files", label: "Files", icon: Folder },
          { id: "git", label: "Diff", icon: GitBranch },
          { id: "terminal", label: "Shell", icon: Terminal },
          {
            id: "browser",
            label: "Browser",
            icon: Globe,
            live: browserState?.status === "running",
          },
          ...(showSkydiveTab
            ? [
                {
                  id: "skydive",
                  label: "Skydive",
                  icon: Crosshair,
                  live: Boolean(skydiveState?.running),
                },
              ]
            : []),
        ]
      : [
          { id: "artifacts", label: "Artifacts", icon: FileText },
          { id: "notes", label: "Notes", icon: NotePencil },
          {
            id: "browser",
            label: "Browser",
            icon: Globe,
            live: browserState?.status === "running",
          },
          ...(showSkydiveTab
            ? [
                {
                  id: "skydive",
                  label: "Skydive",
                  icon: Crosshair,
                  live: Boolean(skydiveState?.running),
                },
              ]
            : []),
        ];

  const validTab = tabs.some((t) => t.id === activeTab) ? activeTab : tabs[0].id;

  // Code workspace state
  const [entries, setEntries] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileContent, setFileContent] = useState("");
  const [editingFile, setEditingFile] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  const [git, setGit] = useState(null);
  const [diffText, setDiffText] = useState("");
  const [cmd, setCmd] = useState("");
  const [termLogs, setTermLogs] = useState([]);
  const [runningCmd, setRunningCmd] = useState(false);
  const [newStepText, setNewStepText] = useState("");

  // Work state
  const [selectedArtifactId, setSelectedArtifactId] = useState(null);
  const [notes, setNotes] = useState("");
  const [copied, setCopied] = useState(false);

  // Skydive quick command
  const [skydiveGoal, setSkydiveGoal] = useState("");
  const [capturing, setCapturing] = useState(false);
  const [manualShot, setManualShot] = useState("");

  const refreshWorkspace = async () => {
    if (!workspacePath || !window.gizmo) return;
    const [filesRes, gitRes] = await Promise.all([
      window.gizmo.listWorkspaceFiles(workspacePath, "."),
      window.gizmo.getGitInfo(workspacePath),
    ]);
    if (filesRes?.ok) setEntries(filesRes.entries || []);
    if (gitRes) setGit(gitRes);
    if (gitRes?.isRepo) {
      const d = await window.gizmo.getGitDiff(workspacePath, "");
      if (d?.ok) setDiffText(d.diff || "");
    }
  };

  useEffect(() => {
    if (mode === "code") {
      refreshWorkspace();
    }
  }, [mode, workspacePath, recentEdits?.length]);

  const openFile = async (relPath) => {
    setSelectedFile(relPath);
    setEditingFile(false);
    setSaveNote("");
    const res = await window.gizmo.readWorkspaceFile(workspacePath, relPath);
    if (res?.ok) setFileContent(res.content || "");
    else setFileContent(`// Could not read file: ${res?.error || "Unknown error"}`);
  };

  const handleSaveFile = async () => {
    if (!selectedFile || !workspacePath) return;
    const res = await window.gizmo.writeWorkspaceFile(workspacePath, selectedFile, fileContent);
    if (res?.ok) {
      setSaveNote("Saved");
      setEditingFile(false);
      refreshWorkspace();
      setTimeout(() => setSaveNote(""), 1800);
    } else {
      setSaveNote(res?.error || "Save failed");
    }
  };

  const handleRevertFile = async (relPath) => {
    if (!workspacePath || !relPath) return;
    const res = await window.gizmo.revertWorkspaceFile(workspacePath, relPath);
    if (res?.ok) {
      if (selectedFile === relPath) openFile(relPath);
      refreshWorkspace();
    } else setSaveNote(res?.error || "Revert failed");
  };

  const runShell = async (e) => {
    e.preventDefault();
    if (!cmd.trim() || !workspacePath || runningCmd) return;
    const toRun = cmd.trim();
    setCmd("");
    setRunningCmd(true);
    const res = await window.gizmo.runCommand(workspacePath, toRun);
    setTermLogs((prev) => [
      ...prev.slice(-14),
      { cmd: toRun, ok: res.ok, stdout: res.stdout, stderr: res.stderr, exitCode: res.exitCode },
    ]);
    setRunningCmd(false);
    refreshWorkspace();
  };

  const addGoalStep = (e) => {
    e.preventDefault();
    if (!newStepText.trim()) return;
    const current = goalPlan || { title: "Active Goal", steps: [] };
    onUpdateGoalPlan?.({
      ...current,
      steps: [
        ...(current.steps || []),
        { id: `u-${Date.now()}`, text: newStepText.trim(), status: "pending" },
      ],
    });
    setNewStepText("");
  };

  const cycleStep = (stepId) => {
    if (!goalPlan) return;
    const order = { pending: "in_progress", in_progress: "done", done: "pending" };
    onUpdateGoalPlan?.({
      ...goalPlan,
      steps: (goalPlan.steps || []).map((s) =>
        s.id === stepId ? { ...s, status: order[s.status] || "done" } : s,
      ),
    });
  };

  const artifactList = artifacts || [];
  const selectedArtifact =
    artifactList.find((a) => a.id === selectedArtifactId) || artifactList[0] || null;
  const latestAssistant = [...(messages || [])]
    .reverse()
    .find((m) => m.role === "assistant" && m.content);
  const activeSkills = (skills || []).filter((s) => s.enabled);

  const copyActiveWork = () => {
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

  const handleCaptureScreen = async () => {
    if (!window.gizmo || capturing) return;
    setCapturing(true);
    try {
      const fn =
        typeof window.gizmo.captureScreenContext === "function"
          ? window.gizmo.captureScreenContext
          : window.gizmo.skydiveScreenshot;
      const res = await fn?.();
      const shotUrl = res?.attachment?.dataUrl || res?.dataUrl;
      if (res?.ok && shotUrl) setManualShot(shotUrl);
    } finally {
      setCapturing(false);
    }
  };

  const steps = goalPlan?.steps || [];
  const doneCount = steps.filter((s) => s.status === "done").length;
  const pct = steps.length ? Math.round((doneCount / steps.length) * 100) : 0;

  const browserErrors = browserState?.consoleErrors || [];
  const browserEvents = browserState?.events || [];
  const skydiveShot = skydiveState?.latestScreenshot || manualShot;

  return (
    <aside
      className="gizmo-surface flex w-[380px] shrink-0 flex-col border-l"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      {/* Inspector Tab Bar */}
      <div
        className="flex items-center justify-between gap-1 border-b px-2 py-2"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex flex-1 min-w-0 items-center gap-0.5 overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = validTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange?.(t.id)}
                className="gizmo-btn relative flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: active ? "var(--surface-active)" : "transparent",
                  color: active ? "var(--text-main)" : "var(--text-muted)",
                }}
              >
                <Icon
                  size={12}
                  weight={active ? "duotone" : "regular"}
                  className={active ? "accent-text" : ""}
                />
                <span>{t.label}</span>
                {t.live && (
                  <span className="h-1.5 w-1.5 rounded-full accent-bg animate-pulse" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {mode === "code" && ["files", "git", "goals"].includes(validTab) && (
            <button
              type="button"
              onClick={refreshWorkspace}
              className="gizmo-btn rounded p-1"
              style={{ color: "var(--text-muted)" }}
              title="Refresh workspace"
            >
              <ArrowsClockwise size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="gizmo-btn rounded p-1"
            style={{ color: "var(--text-muted)" }}
            title="Close Studio inspector"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* GOALS TAB */}
      {validTab === "goals" && (
        <div className="flex flex-1 flex-col overflow-hidden p-3.5 gap-3">
          <div
            className="rounded-xl border p-3"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--surface-subtle)",
            }}
          >
            <div className="flex items-center justify-between mb-1.5">
              <span
                className="text-[12.5px] font-semibold truncate"
                style={{ color: "var(--text-main)" }}
              >
                {goalPlan?.title || "Active Coding Goal"}
              </span>
              <span className="font-mono text-[11px] accent-text">{pct}%</span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--surface-hover)" }}
            >
              <motion.div
                animate={{ width: `${pct}%` }}
                transition={{ type: "spring", stiffness: 260, damping: 28 }}
                className="h-full accent-bg rounded-full"
              />
            </div>
            <p className="mt-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
              Toggle Goal Mode from <code className="font-mono">+</code> or type{" "}
              <code className="font-mono">/goal</code> for live step tracking.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5">
            {steps.length === 0 ? (
              <div
                className="py-6 text-center text-[12px]"
                style={{ color: "var(--text-faint)" }}
              >
                No goal steps yet. Add a step below or ask Gizmo to plan a task.
              </div>
            ) : (
              steps.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => cycleStep(s.id)}
                  className="gizmo-row-hover flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left text-[12px]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-subtle)",
                  }}
                >
                  {s.status === "done" ? (
                    <CheckCircle size={15} weight="fill" className="text-emerald-400 shrink-0 mt-0.5" />
                  ) : s.status === "in_progress" ? (
                    <CircleNotch size={15} className="animate-spin accent-text shrink-0 mt-0.5" />
                  ) : (
                    <Circle size={15} className="shrink-0 mt-0.5" style={{ color: "var(--text-faint)" }} />
                  )}
                  <span
                    className={s.status === "done" ? "line-through" : ""}
                    style={{
                      color: s.status === "done" ? "var(--text-faint)" : "var(--text-secondary)",
                    }}
                  >
                    {s.text}
                  </span>
                </button>
              ))
            )}
          </div>

          {recentEdits?.length > 0 && (
            <div
              className="border-t pt-2.5 space-y-1"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div
                className="text-[10px] font-mono uppercase tracking-wider"
                style={{ color: "var(--text-faint)" }}
              >
                Recent AI File Edits
              </div>
              {recentEdits.slice(0, 4).map((ed, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1 font-mono text-[11px]"
                  style={{ backgroundColor: "var(--surface-subtle)" }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onTabChange?.("files");
                      openFile(ed.path);
                    }}
                    className="truncate hover:underline"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {ed.path}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRevertFile(ed.path)}
                    className="flex items-center gap-1 text-[10.5px] text-amber-400 hover:text-amber-300 shrink-0"
                    title="Revert this file"
                  >
                    <ArrowCounterClockwise size={11} />
                    Revert
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={addGoalStep} className="flex gap-1.5 pt-1">
            <input
              type="text"
              value={newStepText}
              onChange={(e) => setNewStepText(e.target.value)}
              placeholder="Add goal step..."
              className="gizmo-input flex-1 rounded-lg px-2.5 py-1.5 text-[12px]"
            />
            <button
              type="submit"
              disabled={!newStepText.trim()}
              className="gizmo-btn rounded-lg border px-2.5 py-1.5 disabled:opacity-40"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
                color: "var(--text-main)",
              }}
            >
              <Plus size={13} />
            </button>
          </form>
        </div>
      )}

      {/* FILES TAB */}
      {validTab === "files" && (
        !workspacePath ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <FolderOpen size={26} style={{ color: "var(--text-faint)" }} className="mb-2" />
            <div className="text-[12.5px]" style={{ color: "var(--text-muted)" }}>
              Open a folder to browse &amp; edit files.
            </div>
            <button
              type="button"
              onClick={onPickWorkspace}
              className="gizmo-btn mt-3 rounded-lg border px-3 py-1.5 text-[12px]"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
                color: "var(--text-main)",
              }}
            >
              Open Folder
            </button>
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5 font-mono text-[11.5px]">
              {entries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => entry.type === "file" && openFile(entry.path)}
                  style={{
                    paddingLeft: `${8 + entry.depth * 12}px`,
                    backgroundColor:
                      selectedFile === entry.path ? "var(--surface-active)" : "transparent",
                    color:
                      selectedFile === entry.path
                        ? "var(--text-main)"
                        : "var(--text-muted)",
                  }}
                  className="gizmo-row-hover flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left"
                >
                  {entry.type === "dir" ? (
                    <Folder size={13} className="shrink-0 opacity-70" />
                  ) : (
                    <FileCode size={13} className="shrink-0 accent-text" />
                  )}
                  <span className="truncate">{entry.name}</span>
                </button>
              ))}
            </div>

            {selectedFile && (
              <div
                className="h-[52%] border-t flex flex-col"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--code-bg)",
                }}
              >
                <div
                  className="flex items-center justify-between gap-2 px-3 py-1.5 border-b font-mono text-[11px] text-slate-400"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <span className="truncate">{selectedFile}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {saveNote && <span className="text-emerald-400">{saveNote}</span>}
                    {editingFile ? (
                      <button
                        type="button"
                        onClick={handleSaveFile}
                        className="gizmo-btn flex items-center gap-1 rounded accent-bg px-2 py-0.5 text-[10.5px] font-semibold"
                      >
                        <FloppyDisk size={11} />
                        Save
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingFile(true)}
                        className="gizmo-btn flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[10.5px] text-slate-300 hover:bg-white/10"
                      >
                        <PencilSimple size={11} />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedFile(null)}
                      className="text-slate-500 hover:text-slate-200"
                    >
                      Close
                    </button>
                  </div>
                </div>
                {editingFile ? (
                  <textarea
                    value={fileContent}
                    onChange={(e) => setFileContent(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                        e.preventDefault();
                        handleSaveFile();
                      }
                    }}
                    className="flex-1 w-full resize-none bg-transparent p-3 font-mono text-[11px] leading-relaxed text-slate-200 focus:outline-none"
                  />
                ) : (
                  <pre className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                    {fileContent}
                  </pre>
                )}
              </div>
            )}
          </div>
        )
      )}

      {/* GIT DIFF TAB */}
      {validTab === "git" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {!git?.isRepo ? (
            <div className="text-[12px]" style={{ color: "var(--text-muted)" }}>
              {workspacePath ? "Not a Git repository." : "Open a Git repository first."}
            </div>
          ) : (
            <>
              <div
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-[12px]"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-subtle)",
                }}
              >
                <span
                  className="flex items-center gap-2 font-mono"
                  style={{ color: "var(--text-main)" }}
                >
                  <GitBranch size={14} className="accent-text" />
                  {git.branch}
                </span>
                <span className="font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {git.changedCount} changed
                </span>
              </div>
              <div className="space-y-1 font-mono text-[11px]">
                {(git.files || []).map((f, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 rounded px-2 py-1"
                    style={{
                      backgroundColor: "var(--surface-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <span className="w-5 text-center text-[10.5px] font-semibold accent-text">
                      {f.status || "M"}
                    </span>
                    <span className="truncate">{f.path}</span>
                  </div>
                ))}
              </div>
              <ColorDiff diffText={diffText} />
            </>
          )}
        </div>
      )}

      {/* SHELL TAB */}
      {validTab === "terminal" && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 font-mono text-[11px]">
            {termLogs.length === 0 ? (
              <div style={{ color: "var(--text-faint)" }}>
                Run tests, git commands, or build scripts in this workspace.
              </div>
            ) : (
              termLogs.map((l, i) => (
                <div
                  key={i}
                  className="rounded-lg border p-2.5"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--code-bg)",
                  }}
                >
                  <div className="flex items-center justify-between text-slate-200 mb-1">
                    <span className="truncate">$ {l.cmd}</span>
                    <span className={l.ok ? "text-emerald-400" : "text-rose-400"}>
                      exit {l.exitCode}
                    </span>
                  </div>
                  {l.stdout && (
                    <pre className="whitespace-pre-wrap break-all text-slate-400 max-h-40 overflow-y-auto">
                      {l.stdout}
                    </pre>
                  )}
                  {l.stderr && (
                    <pre className="whitespace-pre-wrap break-all text-rose-300/80 max-h-28 overflow-y-auto mt-1">
                      {l.stderr}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>
          <form
            onSubmit={runShell}
            className="flex items-center gap-2 border-t p-2.5"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <input
              type="text"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              placeholder="Run shell command..."
              className="gizmo-input flex-1 rounded-md px-2.5 py-1.5 font-mono text-[11.5px]"
            />
            <button
              type="submit"
              disabled={runningCmd || !cmd.trim()}
              className="gizmo-btn rounded-md accent-bg p-1.5 disabled:opacity-40"
              title="Run"
            >
              <Play size={13} weight="fill" />
            </button>
          </form>
        </div>
      )}

      {/* ARTIFACTS TAB (Work Mode) */}
      {validTab === "artifacts" && (
        <div className="flex-1 flex flex-col p-3.5 gap-3 overflow-hidden">
          <div className="flex items-center justify-between">
            <span
              className="font-mono text-[10px] uppercase tracking-wider"
              style={{ color: "var(--text-faint)" }}
            >
              Work Artifacts ({artifactList.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={copyActiveWork}
                className="gizmo-btn rounded-md p-1.5"
                style={{ color: "var(--text-muted)" }}
                title="Copy content"
              >
                {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              </button>
              <button
                type="button"
                onClick={exportMarkdown}
                className="gizmo-btn rounded-md p-1.5"
                style={{ color: "var(--text-muted)" }}
                title="Download Markdown"
              >
                <DownloadSimple size={13} />
              </button>
            </div>
          </div>

          {artifactList.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center px-4">
              <FileText size={26} style={{ color: "var(--text-faint)" }} className="mb-2" />
              <div className="text-[12.5px] font-medium" style={{ color: "var(--text-secondary)" }}>
                Work Artifacts
              </div>
              <p
                className="mt-1 text-[11.5px] max-w-[26ch] leading-relaxed"
                style={{ color: "var(--text-muted)" }}
              >
                Reports, briefs, study guides, and research outputs appear here for review &amp; export.
              </p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col overflow-hidden gap-2.5">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {artifactList.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => setSelectedArtifactId(art.id)}
                    className={`gizmo-btn shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                      selectedArtifact?.id === art.id ? "accent-soft" : ""
                    }`}
                    style={
                      selectedArtifact?.id === art.id
                        ? undefined
                        : {
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--surface-subtle)",
                            color: "var(--text-muted)",
                          }
                    }
                  >
                    {art.title}
                  </button>
                ))}
              </div>
              {selectedArtifact && (
                <div
                  className="flex-1 overflow-y-auto rounded-xl border p-3.5"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-primary)",
                  }}
                >
                  {selectedArtifact.kind === "code" || selectedArtifact.kind === "mermaid" ? (
                    <pre
                      className="font-mono text-[11.5px] whitespace-pre-wrap"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {selectedArtifact.content}
                    </pre>
                  ) : (
                    <div
                      className="gizmo-prose text-[12.5px]"
                      dangerouslySetInnerHTML={{
                        __html: marked.parse(selectedArtifact.content || ""),
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          <div
            className="border-t pt-2.5"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center justify-between mb-1.5">
              <span
                className="text-[10px] font-mono uppercase tracking-wider"
                style={{ color: "var(--text-faint)" }}
              >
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
              <div className="text-[11.5px]" style={{ color: "var(--text-faint)" }}>
                No skills enabled.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {activeSkills.slice(0, 6).map((s) => (
                  <span
                    key={s.id}
                    className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--surface-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Sparkle size={11} className="accent-text shrink-0" />
                    {s.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* NOTES / SCRATCHPAD TAB (Work Mode) */}
      {validTab === "notes" && (
        <div className="flex-1 flex flex-col p-3.5 gap-2.5 overflow-hidden">
          <div className="flex items-center justify-between">
            <span
              className="font-mono text-[10px] uppercase tracking-wider"
              style={{ color: "var(--text-faint)" }}
            >
              Scratchpad
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={copyActiveWork}
                className="gizmo-btn rounded-md p-1.5"
                style={{ color: "var(--text-muted)" }}
                title="Copy notes"
              >
                {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              </button>
              <button
                type="button"
                onClick={exportMarkdown}
                className="gizmo-btn rounded-md p-1.5"
                style={{ color: "var(--text-muted)" }}
                title="Download Markdown"
              >
                <DownloadSimple size={13} />
              </button>
            </div>
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Jot down outlines, pasted quotes, or edit your deliverable here..."
            className="gizmo-input flex-1 w-full resize-none rounded-xl p-3 text-[12.5px] leading-relaxed"
          />
        </div>
      )}

      {/* LIVE AGENT BROWSER TAB (Auto-opens on browser_activated / browser_update) */}
      {validTab === "browser" && (
        <div className="flex flex-1 flex-col overflow-hidden p-3.5 gap-3">
          {/* Status Header */}
          <div
            className="rounded-xl border p-3 space-y-2"
            style={{
              borderColor:
                browserState?.status === "running"
                  ? "var(--accent-border)"
                  : "var(--border-subtle)",
              backgroundColor: "var(--surface-subtle)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {browserState?.status === "running" ? (
                  <CircleNotch size={14} className="animate-spin accent-text shrink-0" />
                ) : browserState?.status === "error" ? (
                  <WarningCircle size={14} className="text-rose-400 shrink-0" />
                ) : browserState?.status === "done" || browserState?.status === "completed" ? (
                  <CheckCircle size={14} className="text-emerald-400 shrink-0" />
                ) : (
                  <Globe size={14} className="accent-text shrink-0" />
                )}
                <span
                  className="text-[12.5px] font-semibold truncate"
                  style={{ color: "var(--text-main)" }}
                >
                  {browserState?.title || "Agent Browser"}
                </span>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                  browserState?.status === "running"
                    ? "accent-soft"
                    : browserState?.status === "error"
                      ? "bg-rose-500/15 text-rose-300"
                      : browserState?.status === "done" || browserState?.status === "completed"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-slate-500/15 text-slate-400"
                }`}
              >
                {browserState?.status || "idle"}
              </span>
            </div>

            {browserState?.url && (
              <div
                className="flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[10.5px]"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-input)",
                  color: "var(--text-secondary)",
                }}
              >
                <span className="truncate flex-1">{browserState.url}</span>
                {onOpenExternal && /^https?:\/\//i.test(browserState.url) && (
                  <button
                    type="button"
                    onClick={() => onOpenExternal(browserState.url)}
                    className="shrink-0 hover:opacity-100 opacity-70"
                    title="Open URL in default browser"
                  >
                    <ArrowSquareOut size={12} />
                  </button>
                )}
              </div>
            )}

            {browserState?.task && (
              <p
                className="text-[11.5px] leading-snug"
                style={{ color: "var(--text-muted)" }}
              >
                {browserState.task}
              </p>
            )}
          </div>

          {/* Screenshot Preview */}
          <div
            className="overflow-hidden rounded-xl border flex items-center justify-center min-h-[160px]"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--code-bg)",
            }}
          >
            {browserState?.screenshot ? (
              <img
                src={browserState.screenshot}
                alt="Live Agent Browser snapshot"
                className="w-full max-h-[220px] object-contain"
              />
            ) : (
              <div className="p-5 text-center space-y-1.5">
                <Globe size={24} className="mx-auto opacity-40" style={{ color: "var(--text-muted)" }} />
                <div className="text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
                  Auto-activates during web tasks
                </div>
                <p className="text-[11px] max-w-[26ch] mx-auto" style={{ color: "var(--text-faint)" }}>
                  When Gizmo tests a web app or performs live research, screenshots, URLs, and console output stream here.
                </p>
              </div>
            )}
          </div>

          {/* Summary */}
          {browserState?.summary && (
            <div
              className="rounded-xl border p-2.5 text-[11.5px] leading-relaxed"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              {browserState.summary}
            </div>
          )}

          {/* Console Errors */}
          {browserErrors.length > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-rose-300">
                Console Errors ({browserErrors.length})
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1 font-mono text-[10.5px] text-rose-200/90">
                {browserErrors.map((err, i) => (
                  <div key={i} className="break-all">
                    {typeof err === "string" ? err : JSON.stringify(err)}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Step Log */}
          <div className="flex-1 flex flex-col min-h-0">
            <div
              className="mb-1.5 font-mono text-[10px] uppercase tracking-wider"
              style={{ color: "var(--text-faint)" }}
            >
              Activity Log ({browserEvents.length})
            </div>
            <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
              {browserEvents.length === 0 ? (
                <div className="text-[11.5px]" style={{ color: "var(--text-faint)" }}>
                  No browser activity yet in this session.
                </div>
              ) : (
                browserEvents.map((ev, i) => (
                  <div
                    key={i}
                    className="rounded-lg border px-2.5 py-1.5 text-[11px]"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--surface-subtle)",
                    }}
                  >
                    <div
                      className="font-medium truncate"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {ev.label}
                    </div>
                    {ev.detail && (
                      <div
                        className="font-mono text-[10px] truncate mt-0.5"
                        style={{ color: "var(--text-faint)" }}
                      >
                        {ev.detail}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIVE SKYDIVE TAB */}
      {validTab === "skydive" && (
        <div className="flex flex-1 flex-col overflow-hidden p-3.5 gap-3">
          <div
            className="rounded-xl border p-3 space-y-2"
            style={{
              borderColor: skydiveState?.running
                ? "rgba(245, 158, 11, 0.4)"
                : "var(--border-subtle)",
              backgroundColor: "var(--surface-subtle)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crosshair size={14} weight="duotone" className="text-amber-400 shrink-0" />
                <span
                  className="text-[12.5px] font-semibold"
                  style={{ color: "var(--text-main)" }}
                >
                  Skydive Desktop
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleWake}
                  className={`gizmo-btn rounded-md p-1 border ${
                    wakeListening
                      ? "accent-soft"
                      : ""
                  }`}
                  style={
                    wakeListening
                      ? undefined
                      : {
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-muted)",
                        }
                  }
                  title="Toggle Hey Gizmo voice wake"
                >
                  <Microphone size={12} weight={wakeListening ? "fill" : "regular"} />
                </button>
                <button
                  type="button"
                  onClick={handleCaptureScreen}
                  disabled={capturing}
                  className="gizmo-btn rounded-md p-1 border disabled:opacity-40"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-muted)",
                  }}
                  title="Capture screen preview"
                >
                  <Camera size={12} />
                </button>
                {skydiveState?.running && (
                  <button
                    type="button"
                    onClick={onStopSkydive}
                    className="gizmo-btn flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-mono text-rose-300"
                  >
                    <Stop size={10} weight="fill" />
                    Stop
                  </button>
                )}
              </div>
            </div>
            <div className="font-mono text-[10.5px]" style={{ color: "var(--text-muted)" }}>
              {skydiveState?.phase || (skydiveState?.running ? "Running..." : "Standby")}
            </div>
          </div>

          {skydiveState?.pendingApproval && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
              <div className="font-mono text-[11px] font-semibold text-amber-300">
                Action Approval Required
              </div>
              <div className="text-[11.5px] text-amber-100/90">
                {skydiveState.pendingApproval.caption ||
                  skydiveState.pendingApproval.action ||
                  "Confirm next desktop action"}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onApproveSkydive?.(false)}
                  className="gizmo-btn rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-200"
                >
                  Deny
                </button>
                <button
                  type="button"
                  onClick={() => onApproveSkydive?.(true)}
                  className="gizmo-btn rounded-lg accent-bg px-2.5 py-1 text-[11px] font-semibold"
                >
                  Approve
                </button>
              </div>
            </div>
          )}

          <div
            className="overflow-hidden rounded-xl border flex items-center justify-center min-h-[150px]"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--code-bg)",
            }}
          >
            {skydiveShot ? (
              <img
                src={skydiveShot}
                alt="Latest Skydive screen capture"
                className="w-full max-h-[200px] object-contain"
              />
            ) : (
              <div className="p-4 text-center text-[11.5px]" style={{ color: "var(--text-faint)" }}>
                No desktop screenshot yet.
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!skydiveGoal.trim()) return;
              onStartSkydive?.(skydiveGoal.trim());
              setSkydiveGoal("");
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={skydiveGoal}
              onChange={(e) => setSkydiveGoal(e.target.value)}
              placeholder="Run desktop task..."
              className="gizmo-input flex-1 rounded-lg px-2.5 py-1.5 text-[11.5px]"
            />
            <button
              type="submit"
              disabled={!skydiveGoal.trim() || skydiveState?.running}
              className="gizmo-btn rounded-lg accent-bg px-2.5 py-1.5 disabled:opacity-40"
              title="Run Skydive task"
            >
              <Play size={12} weight="fill" />
            </button>
          </form>

          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {(skydiveState?.events || []).map((ev, i) => (
              <div
                key={i}
                className="rounded-lg border px-2.5 py-1.5 text-[11px]"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-subtle)",
                }}
              >
                <div
                  className="font-medium truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {ev.label}
                </div>
                {ev.detail && (
                  <div
                    className="font-mono text-[10px] truncate mt-0.5"
                    style={{ color: "var(--text-faint)" }}
                  >
                    {ev.detail}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
