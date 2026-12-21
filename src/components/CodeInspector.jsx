import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  Folder,
  FileCode,
  GitBranch,
  Terminal,
  ArrowsClockwise,
  Play,
  FolderOpen,
  ListChecks,
  CheckCircle,
  Circle,
  CircleNotch,
  FloppyDisk,
  ArrowCounterClockwise,
  PencilSimple,
  Plus,
} from "@phosphor-icons/react";

function ColorDiff({ diffText }) {
  if (!diffText) {
    return <div className="text-[12px] text-zinc-500">No uncommitted changes.</div>;
  }
  return (
    <pre className="max-h-[420px] overflow-auto rounded-lg border border-white/[0.07] bg-black/50 p-2.5 font-mono text-[10.5px] leading-relaxed">
      {diffText.split(/\r?\n/).map((line, i) => {
        let cls = "text-zinc-400";
        if (line.startsWith("+") && !line.startsWith("+++")) cls = "text-emerald-300 bg-emerald-500/10";
        else if (line.startsWith("-") && !line.startsWith("---")) cls = "text-rose-300 bg-rose-500/10";
        else if (line.startsWith("@@")) cls = "text-cyan-300";
        return (
          <div key={i} className={`px-1 ${cls}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export default function CodeInspector({
  workspacePath,
  onPickWorkspace,
  goalPlan,
  onUpdateGoalPlan,
  recentEdits,
}) {
  const [tab, setTab] = useState("goals"); // goals | files | git | terminal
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
    refreshWorkspace();
  }, [workspacePath, recentEdits?.length]);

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
    const current = goalPlan || { title: "Coding Goal", steps: [] };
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

  const steps = goalPlan?.steps || [];
  const doneCount = steps.filter((s) => s.status === "done").length;
  const pct = steps.length ? Math.round((doneCount / steps.length) * 100) : 0;

  return (
    <aside className="flex w-[364px] shrink-0 flex-col border-l border-white/[0.07] bg-[#0b0c0f]">
      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-2.5 py-2">
        <div className="flex items-center gap-0.5">
          {[
            { id: "goals", label: "Goals", icon: ListChecks },
            { id: "files", label: "Files", icon: Folder },
            { id: "git", label: "Diff", icon: GitBranch },
            { id: "terminal", label: "Shell", icon: Terminal },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition ${
                  active
                    ? "bg-white/[0.09] text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.03]"
                }`}
              >
                <Icon size={13} className={active ? "accent-text" : ""} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={refreshWorkspace}
          className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition"
          title="Refresh workspace"
        >
          <ArrowsClockwise size={13} />
        </button>
      </div>

      {/* GOALS TAB (Antigravity / Codex Goal & Plan Tracker) */}
      {tab === "goals" && (
        <div className="flex flex-1 flex-col overflow-hidden p-3.5 gap-3">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12.5px] font-semibold text-zinc-100 truncate">
                {goalPlan?.title || "Active Coding Goal"}
              </span>
              <span className="font-mono text-[11px] accent-text">{pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
              <motion.div
                animate={{ width: `${pct}%` }}
                transition={{ type: "spring", stiffness: 260, damping: 28 }}
                className="h-full accent-bg rounded-full"
              />
            </div>
            <p className="mt-2 text-[11px] text-zinc-500">
              Use <code className="font-mono">/goal</code> or <code className="font-mono">/plan</code> in chat — Gizmo updates this checklist live as it edits and tests.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5">
            {steps.length === 0 ? (
              <div className="py-6 text-center text-[12px] text-zinc-600">
                No goal steps yet. Add a step below or ask Gizmo to plan a feature.
              </div>
            ) : (
              steps.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => cycleStep(s.id)}
                  className="flex w-full items-start gap-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-left text-[12px] hover:bg-white/[0.05] transition"
                >
                  {s.status === "done" ? (
                    <CheckCircle size={15} weight="fill" className="text-emerald-400 shrink-0 mt-0.5" />
                  ) : s.status === "in_progress" ? (
                    <CircleNotch size={15} className="animate-spin accent-text shrink-0 mt-0.5" />
                  ) : (
                    <Circle size={15} className="text-zinc-600 shrink-0 mt-0.5" />
                  )}
                  <span
                    className={
                      s.status === "done" ? "line-through text-zinc-500" : "text-zinc-200"
                    }
                  >
                    {s.text}
                  </span>
                </button>
              ))
            )}
          </div>

          {recentEdits?.length > 0 && (
            <div className="border-t border-white/[0.06] pt-2.5 space-y-1">
              <div className="text-[10px] font-mono uppercase text-zinc-500">
                Recent AI File Edits
              </div>
              {recentEdits.slice(0, 4).map((ed, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-2 rounded-md bg-white/[0.02] px-2 py-1 font-mono text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setTab("files");
                      openFile(ed.path);
                    }}
                    className="truncate text-zinc-300 hover:text-white"
                  >
                    {ed.path}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRevertFile(ed.path)}
                    className="flex items-center gap-1 text-[10.5px] text-amber-300 hover:text-amber-200 shrink-0"
                    title="Revert this file to before Gizmo's edit"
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
              className="flex-1 rounded-lg border border-white/[0.08] bg-black/40 px-2.5 py-1.5 text-[12px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newStepText.trim()}
              className="rounded-lg border border-white/[0.1] bg-white/[0.06] px-2.5 py-1.5 text-zinc-200 hover:bg-white/[0.1] disabled:opacity-40"
            >
              <Plus size={13} />
            </button>
          </form>
        </div>
      )}

      {/* FILES TAB (with inline Editor) */}
      {tab === "files" && (
        !workspacePath ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <FolderOpen size={26} className="text-zinc-600 mb-2" />
            <div className="text-[12.5px] text-zinc-400">Open a folder to browse &amp; edit files.</div>
            <button
              type="button"
              onClick={onPickWorkspace}
              className="mt-3 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 text-[12px] text-zinc-200 hover:bg-white/[0.09]"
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
                  style={{ paddingLeft: `${8 + entry.depth * 12}px` }}
                  className={`flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left transition ${
                    selectedFile === entry.path
                      ? "bg-white/[0.09] text-zinc-100"
                      : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                  }`}
                >
                  {entry.type === "dir" ? (
                    <Folder size={13} className="shrink-0 text-zinc-500" />
                  ) : (
                    <FileCode size={13} className="shrink-0 accent-text" />
                  )}
                  <span className="truncate">{entry.name}</span>
                </button>
              ))}
            </div>

            {selectedFile && (
              <div className="h-[52%] border-t border-white/[0.08] flex flex-col bg-[#08090c]">
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/[0.06] font-mono text-[11px] text-zinc-400">
                  <span className="truncate">{selectedFile}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {saveNote && <span className="text-emerald-400">{saveNote}</span>}
                    {editingFile ? (
                      <button
                        type="button"
                        onClick={handleSaveFile}
                        className="flex items-center gap-1 rounded accent-bg px-2 py-0.5 text-[10.5px] font-semibold text-zinc-950"
                      >
                        <FloppyDisk size={11} />
                        Save
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingFile(true)}
                        className="flex items-center gap-1 rounded border border-white/[0.1] px-2 py-0.5 text-[10.5px] text-zinc-300 hover:bg-white/[0.07]"
                      >
                        <PencilSimple size={11} />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedFile(null)}
                      className="text-zinc-500 hover:text-zinc-200"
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
                    className="flex-1 w-full resize-none bg-[#07080b] p-3 font-mono text-[11px] leading-relaxed text-zinc-200 focus:outline-none"
                  />
                ) : (
                  <pre className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {fileContent}
                  </pre>
                )}
              </div>
            )}
          </div>
        )
      )}

      {/* GIT DIFF TAB */}
      {tab === "git" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {!git?.isRepo ? (
            <div className="text-[12px] text-zinc-500">
              {workspacePath ? "Not a Git repository." : "Open a Git repository first."}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-[12px]">
                <span className="flex items-center gap-2 font-mono text-zinc-200">
                  <GitBranch size={14} className="accent-text" />
                  {git.branch}
                </span>
                <span className="font-mono text-[11px] text-zinc-400">
                  {git.changedCount} changed
                </span>
              </div>
              <div className="space-y-1 font-mono text-[11px]">
                {(git.files || []).map((f, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 rounded px-2 py-1 bg-white/[0.02] text-zinc-300"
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

      {/* TERMINAL TAB */}
      {tab === "terminal" && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 font-mono text-[11px]">
            {termLogs.length === 0 ? (
              <div className="text-zinc-600">
                Run tests, git commands, or build scripts in this workspace.
              </div>
            ) : (
              termLogs.map((l, i) => (
                <div key={i} className="rounded-lg border border-white/[0.06] bg-black/40 p-2.5">
                  <div className="flex items-center justify-between text-zinc-200 mb-1">
                    <span className="truncate">$ {l.cmd}</span>
                    <span className={l.ok ? "text-emerald-400" : "text-rose-400"}>
                      exit {l.exitCode}
                    </span>
                  </div>
                  {l.stdout && (
                    <pre className="whitespace-pre-wrap break-all text-zinc-400 max-h-40 overflow-y-auto">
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
            className="flex items-center gap-2 border-t border-white/[0.07] p-2.5 bg-[#090a0d]"
          >
            <input
              type="text"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              placeholder="Run shell command..."
              className="flex-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 focus:border-white/[0.2] focus:outline-none"
            />
            <button
              type="submit"
              disabled={runningCmd || !cmd.trim()}
              className="rounded-md accent-bg p-1.5 text-zinc-950 disabled:opacity-40"
              title="Run"
            >
              <Play size={13} weight="fill" />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
