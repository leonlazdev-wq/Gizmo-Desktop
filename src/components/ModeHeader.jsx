import React from "react";
import { motion } from "framer-motion";
import {
  Code,
  Briefcase,
  Globe,
  Crosshair,
  SquaresFour,
  FolderOpen,
  GitBranch,
  SidebarSimple,
  CheckCircle,
  CircleNotch,
  ShieldCheck,
  UserCircle,
  SignIn,
  Command,
} from "@phosphor-icons/react";

const MODE_META = {
  code: { label: "Code", icon: Code },
  work: { label: "Work", icon: Briefcase },
  agent: { label: "Agent", icon: Globe },
  skydive: { label: "Skydive", icon: Crosshair },
  hub: { label: "Gizmo Hub", icon: SquaresFour },
};

export default function ModeHeader({
  mode,
  workspacePath,
  gitInfo,
  onPickWorkspace,
  inspectorOpen,
  onToggleInspector,
  onOpenPalette,
  onOpenLogin,
  authState,
  goalPlan,
  reducedMotion,
}) {
  const activeMeta = MODE_META[mode] || MODE_META.code;
  const ActiveIcon = activeMeta.icon;
  const showInspectorToggle = mode === "code" || mode === "work";
  const doneSteps = (goalPlan?.steps || []).filter((s) => s.status === "done").length;
  const totalSteps = (goalPlan?.steps || []).length;

  const repoName = workspacePath
    ? workspacePath.split(/[\\/]/).filter(Boolean).pop()
    : "";

  const isSignedIn = Boolean(authState?.authenticated);
  const username = authState?.username || "";
  const isAdmin = String(authState?.role || "").toLowerCase() === "admin";

  return (
    <header className="gizmo-header relative flex h-12 shrink-0 items-center justify-between border-b px-4 select-none">
      {/* Left: Active Mode Title + Code-Mode Repo Selector Pill */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <ActiveIcon size={16} weight="duotone" className="accent-text shrink-0" />
          <span
            className="text-[13.5px] font-semibold tracking-tight"
            style={{ color: "var(--text-main)" }}
          >
            {activeMeta.label}
          </span>
        </div>

        {mode === "code" && (
          <>
            <span
              className="h-4 w-px shrink-0"
              style={{ backgroundColor: "var(--border-subtle)" }}
            />
            <button
              type="button"
              onClick={onPickWorkspace}
              title={workspacePath || "Select a local project or git repository"}
              className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] max-w-[280px] min-w-0"
              style={{
                borderColor: workspacePath
                  ? "var(--border-subtle)"
                  : "var(--accent-border)",
                backgroundColor: workspacePath
                  ? "var(--surface-subtle)"
                  : "var(--accent-soft)",
                color: workspacePath ? "var(--text-secondary)" : "var(--accent-hover)",
              }}
            >
              <FolderOpen size={13} weight="duotone" className="accent-text shrink-0" />
              <span className="truncate font-medium">
                {repoName || "Open repository"}
              </span>
              {gitInfo?.isRepo && (
                <span
                  className="hidden md:inline-flex items-center gap-1 border-l pl-1.5 font-mono text-[10.5px] shrink-0"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-muted)",
                  }}
                >
                  <GitBranch size={11} />
                  <span className="max-w-[90px] truncate">{gitInfo.branch}</span>
                  {gitInfo.changedCount > 0 && (
                    <span className="accent-text font-semibold">
                      +{gitInfo.changedCount}
                    </span>
                  )}
                </span>
              )}
            </button>
          </>
        )}
      </div>

      {/* Right: Goal Pill + Account Pill + Ctrl+K + Studio Toggle */}
      <div className="flex items-center gap-2 shrink-0">
        {totalSteps > 0 && (
          <motion.button
            type="button"
            onClick={() => {
              if (!inspectorOpen) onToggleInspector?.();
            }}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="gizmo-btn hidden md:flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-mono text-emerald-400"
            title="View active goal checklist"
          >
            {doneSteps === totalSteps ? (
              <CheckCircle size={13} weight="fill" />
            ) : (
              <CircleNotch size={13} className="animate-spin" />
            )}
            <span className="max-w-[140px] truncate">{goalPlan.title}</span>
            <span className="opacity-75">
              {doneSteps}/{totalSteps}
            </span>
          </motion.button>
        )}

        {/* Account / Login Pill */}
        <button
          type="button"
          onClick={onOpenLogin}
          title={
            isSignedIn
              ? `Signed in as ${username} (${isAdmin ? "Admin" : "User"})`
              : "Sign in to unlock Gizmo models"
          }
          className={`gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium ${
            isSignedIn ? "" : "accent-soft"
          }`}
          style={
            isSignedIn
              ? {
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-subtle)",
                  color: "var(--text-secondary)",
                }
              : undefined
          }
        >
          {isSignedIn ? (
            <>
              {isAdmin ? (
                <ShieldCheck size={13} weight="fill" className="accent-text shrink-0" />
              ) : (
                <UserCircle size={13} weight="duotone" className="accent-text shrink-0" />
              )}
              <span className="max-w-[100px] truncate">{username || "Account"}</span>
              <span
                className="font-mono text-[10px]"
                style={{ color: isAdmin ? "var(--accent-hover)" : "var(--text-muted)" }}
              >
                · {isAdmin ? "Admin" : "User"}
              </span>
            </>
          ) : (
            <>
              <SignIn size={13} weight="bold" />
              <span>Sign In</span>
            </>
          )}
        </button>

        {/* Command Palette Trigger */}
        <button
          type="button"
          onClick={onOpenPalette}
          title="Command Palette (Ctrl+K)"
          className="gizmo-btn hidden sm:flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-mono"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
            color: "var(--text-muted)",
          }}
        >
          <Command size={12} />
          <span>Ctrl+K</span>
        </button>

        {/* Studio Inspector Toggle (Code & Work modes only) */}
        {showInspectorToggle && (
          <button
            type="button"
            onClick={onToggleInspector}
            title={inspectorOpen ? "Close Studio inspector" : "Open Studio inspector"}
            className={`gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium ${
              inspectorOpen ? "accent-soft" : ""
            }`}
            style={
              inspectorOpen
                ? undefined
                : {
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-subtle)",
                    color: "var(--text-muted)",
                  }
            }
          >
            <SidebarSimple size={14} weight={inspectorOpen ? "duotone" : "regular"} />
            <span className="hidden sm:inline">Studio</span>
          </button>
        )}
      </div>
    </header>
  );
}
