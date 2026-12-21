import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Code,
  Briefcase,
  CaretDown,
  Check,
  Globe,
  Crosshair,
  FolderOpen,
  GitBranch,
  SidebarSimple,
  CheckCircle,
  CircleNotch,
  ShieldCheck,
  UserCircle,
  SignIn,
  Command,
  SquaresFour,
} from "@phosphor-icons/react";

const PRIMARY_MODES = [
  {
    id: "code",
    label: "Code",
    title: "Code Mode",
    desc: "Repo, diffs, shell & engineering",
    shortcut: "Ctrl+1",
    icon: Code,
  },
  {
    id: "work",
    label: "Work",
    title: "Work Mode",
    desc: "Research, docs & artifacts",
    shortcut: "Ctrl+2",
    icon: Briefcase,
  },
];

export default function ModeHeader({
  mode,
  onModeChange,
  workspacePath,
  gitInfo,
  onPickWorkspace,
  inspectorOpen,
  onToggleInspector,
  onOpenInspectorTab,
  onOpenPalette,
  onOpenLogin,
  authState,
  goalPlan,
  browserState,
  skydiveState,
  reducedMotion,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const onOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const isHub = mode === "hub";
  const activePrimary =
    PRIMARY_MODES.find((m) => m.id === mode) || PRIMARY_MODES[0];
  const ActiveIcon = isHub ? SquaresFour : activePrimary.icon;
  const activeLabel = isHub ? "Hub" : activePrimary.label;

  const showInspectorToggle = mode === "code" || mode === "work";
  const doneSteps = (goalPlan?.steps || []).filter((s) => s.status === "done").length;
  const totalSteps = (goalPlan?.steps || []).length;

  const repoName = workspacePath
    ? workspacePath.split(/[\\/]/).filter(Boolean).pop()
    : "";

  const isSignedIn = Boolean(authState?.authenticated);
  const username = authState?.username || "";
  const isAdmin = String(authState?.role || "").toLowerCase() === "admin";

  const browserLive =
    browserState?.status === "running" || browserState?.active;
  const skydiveLive = Boolean(
    skydiveState?.running || skydiveState?.pendingApproval,
  );

  return (
    <header className="gizmo-header relative z-30 flex h-12 shrink-0 items-center justify-between border-b px-4 select-none">
      {/* Left: Single Unified Code / Work Dropdown Switcher + Code Repo Pill */}
      <div className="flex items-center gap-3 min-w-0">
        <div ref={dropdownRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            title="Switch between Code and Work mode"
            className="gizmo-btn flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold tracking-tight"
            style={{
              borderColor: menuOpen ? "var(--accent-border)" : "var(--border-subtle)",
              backgroundColor: menuOpen ? "var(--accent-soft)" : "var(--surface-subtle)",
              color: "var(--text-main)",
              boxShadow: "var(--inner-highlight)",
            }}
          >
            <ActiveIcon size={15} weight="duotone" className="accent-text shrink-0" />
            <span>{activeLabel}</span>
            <CaretDown
              size={12}
              weight="bold"
              className={`transition-transform duration-150 ${menuOpen ? "rotate-180" : ""}`}
              style={{ color: "var(--text-muted)" }}
            />
          </button>

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                role="listbox"
                aria-label="Select workspace mode"
                initial={
                  reducedMotion
                    ? false
                    : { opacity: 0, scale: 0.95, y: -4 }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.96, y: -4 }
                }
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 460, damping: 32 }
                }
                className="gizmo-popover absolute left-0 top-full mt-2 w-[264px] origin-top-left rounded-xl p-1.5 z-50"
              >
                <div
                  className="px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  Workspace Mode
                </div>
                {PRIMARY_MODES.map((item) => {
                  const Icon = item.icon;
                  const selected = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        setMenuOpen(false);
                        onModeChange?.(item.id);
                      }}
                      className="gizmo-btn flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left"
                      style={{
                        backgroundColor: selected
                          ? "var(--accent-soft)"
                          : "transparent",
                        borderColor: selected
                          ? "var(--accent-border)"
                          : "transparent",
                      }}
                    >
                      <div
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                        style={{
                          backgroundColor: selected
                            ? "var(--bg-primary)"
                            : "var(--surface-subtle)",
                          borderColor: selected
                            ? "var(--accent-border)"
                            : "var(--border-subtle)",
                        }}
                      >
                        <Icon
                          size={15}
                          weight={selected ? "duotone" : "regular"}
                          className={selected ? "accent-text" : ""}
                          style={selected ? undefined : { color: "var(--text-secondary)" }}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-[12.5px] font-semibold"
                            style={{ color: "var(--text-main)" }}
                          >
                            {item.title}
                          </span>
                          {selected ? (
                            <Check size={13} weight="bold" className="accent-text shrink-0" />
                          ) : (
                            <span
                              className="font-mono text-[10px]"
                              style={{ color: "var(--text-faint)" }}
                            >
                              {item.shortcut}
                            </span>
                          )}
                        </div>
                        <p
                          className="mt-0.5 text-[11px] leading-snug"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {item.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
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
              className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] max-w-[260px] min-w-0"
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
                  <span className="max-w-[88px] truncate">{gitInfo.branch}</span>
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

      {/* Right: Live Agent Browser / Skydive / Goal Pills + Account + Ctrl+K + Studio */}
      <div className="flex items-center gap-2 shrink-0">
        {browserLive && (
          <motion.button
            type="button"
            onClick={() => onOpenInspectorTab?.("browser")}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-mono accent-soft"
            title="Open live Agent Browser inspector"
          >
            {browserState?.status === "running" ? (
              <CircleNotch size={12} className="animate-spin shrink-0" />
            ) : (
              <Globe size={12} weight="duotone" className="shrink-0" />
            )}
            <span className="hidden sm:inline">Browser</span>
            <span className="h-1.5 w-1.5 rounded-full accent-bg animate-pulse" />
          </motion.button>
        )}

        {skydiveLive && (
          <motion.button
            type="button"
            onClick={() => onOpenInspectorTab?.("skydive")}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="gizmo-btn flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono text-amber-300"
            title="Open live Skydive desktop inspector"
          >
            <Crosshair size={12} weight="duotone" className="shrink-0" />
            <span className="hidden sm:inline">
              {skydiveState?.pendingApproval ? "Approve" : "Skydive"}
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
          </motion.button>
        )}

        {totalSteps > 0 && (
          <motion.button
            type="button"
            onClick={() => onOpenInspectorTab?.("goals")}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="gizmo-btn hidden lg:flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-mono text-emerald-400"
            title="View active goal checklist"
          >
            {doneSteps === totalSteps ? (
              <CheckCircle size={13} weight="fill" />
            ) : (
              <CircleNotch size={13} className="animate-spin" />
            )}
            <span className="max-w-[120px] truncate">{goalPlan.title}</span>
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
              <span className="max-w-[96px] truncate">{username || "Account"}</span>
              <span
                className="font-mono text-[10px]"
                style={{ color: isAdmin ? "var(--accent-hover)" : "var(--text-muted)" }}
              >
                {isAdmin ? "Admin" : "User"}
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
