import React, { useState, useEffect } from "react";
import {
  Folder,
  FileCode,
  GitBranch,
  Terminal,
  ArrowsClockwise,
  Play,
  FolderOpen,
} from "@phosphor-icons/react";

export default function CodeInspector({ workspacePath, onPickWorkspace }) {
  const [tab, setTab] = useState("files"); // files | git | terminal
  const [entries, setEntries] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileContent, setFileContent] = useState("");
  const [git, setGit] = useState(null);
  const [diffText, setDiffText] = useState("");
  const [cmd, setCmd] = useState("");
  const [termLogs, setTermLogs] = useState([]);
  const [runningCmd, setRunningCmd] = useState(false);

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
  }, [workspacePath]);

  const openFile = async (relPath) => {
    setSelectedFile(relPath);
    const res = await window.gizmo.readWorkspaceFile(workspacePath, relPath);
    if (res?.ok) setFileContent(res.content || "");
    else setFileContent(`// Could not read file: ${res?.error || "Unknown error"}`);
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

  if (!workspacePath) {
    return (
      <aside className="hidden xl:flex w-[340px] shrink-0 flex-col items-center justify-center border-l border-white/[0.07] bg-[#0b0c0f] p-6 text-center">
        <FolderOpen size={28} className="text-zinc-600 mb-3" />
        <div className="text-[13px] font-medium text-zinc-300">No Workspace Open</div>
        <p className="mt-1 text-[12px] text-zinc-500 max-w-[24ch]">
          Open a project folder to browse files, inspect git diffs, and run commands.
        </p>
        <button
          type="button"
          onClick={onPickWorkspace}
          className="mt-4 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-1.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.08] transition"
        >
          Open Folder
        </button>
      </aside>
    );
  }

  return (
    <aside className="hidden xl:flex w-[356px] shrink-0 flex-col border-l border-white/[0.07] bg-[#0b0c0f]">
      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2">
        <div className="flex items-center gap-1">
          {[
            { id: "files", label: "Files", icon: Folder },
            { id: "git", label: "Git", icon: GitBranch },
            { id: "terminal", label: "Terminal", icon: Terminal },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                  active
                    ? "bg-white/[0.09] text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.03]"
                }`}
              >
                <Icon size={13} />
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

      {/* Body */}
      {tab === "files" && (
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
            <div className="h-[44%] border-t border-white/[0.07] flex flex-col bg-[#08090c]">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/[0.06] font-mono text-[11px] text-zinc-400">
                <span className="truncate">{selectedFile}</span>
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  className="text-zinc-500 hover:text-zinc-200"
                >
                  Close
                </button>
              </div>
              <pre className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                {fileContent}
              </pre>
            </div>
          )}
        </div>
      )}

      {tab === "git" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {!git?.isRepo ? (
            <div className="text-[12px] text-zinc-500">Not a Git repository.</div>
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
              <div className="space-y-1 font-mono text-[11.5px]">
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
              {diffText && (
                <div>
                  <div className="mb-1 text-[10.5px] font-mono uppercase text-zinc-500">
                    Working Diff
                  </div>
                  <pre className="max-h-72 overflow-auto rounded-lg border border-white/[0.07] bg-black/40 p-2.5 font-mono text-[10.5px] leading-relaxed text-zinc-300">
                    {diffText}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      )}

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
