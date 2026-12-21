import React, { useState, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  MagnifyingGlass,
  Code,
  Briefcase,
  Globe,
  Crosshair,
  Target,
  SquaresFour,
  FolderOpen,
  Sparkle,
  GearSix,
  Plus,
  Microphone,
  Lightning,
  Keyboard,
  SignIn,
  UserCircle,
  Paperclip,
  Monitor,
} from "@phosphor-icons/react";

export default function CommandPalette({
  open,
  onClose,
  actions = {},
  state = {},
  reducedMotion = false,
}) {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const isSignedIn = Boolean(state?.authenticated);
  const skydiveOn = Boolean(state?.skydiveEnabled);
  const goalOn = Boolean(state?.goalModeEnabled);
  const browserOn = Boolean(state?.browserAgentEnabled);
  const activeMode = state?.mode || "";

  const items = useMemo(
    () => [
      {
        id: "mode-code",
        label: "Switch to Code Mode",
        group: "Modes",
        hint: activeMode === "code" ? "Active" : "Ctrl+1",
        icon: Code,
        run: () => actions.switchMode?.("code"),
      },
      {
        id: "mode-work",
        label: "Switch to Work Mode",
        group: "Modes",
        hint: activeMode === "work" ? "Active" : "Ctrl+2",
        icon: Briefcase,
        run: () => actions.switchMode?.("work"),
      },
      {
        id: "toggle-skydive",
        label: "Toggle Skydive",
        group: "Capabilities",
        hint: skydiveOn ? "On" : "Off",
        icon: Crosshair,
        run: () => actions.toggleSkydive?.(),
      },
      {
        id: "toggle-goal",
        label: "Toggle Goal Mode",
        group: "Capabilities",
        hint: goalOn ? "On" : "/goal",
        icon: Target,
        run: () => actions.toggleGoalMode?.(),
      },
      {
        id: "toggle-browser",
        label: "Toggle Agent Browser",
        group: "Capabilities",
        hint: browserOn ? "On" : "Auto",
        icon: Globe,
        run: () => actions.toggleBrowserAgent?.(),
      },
      {
        id: "wake-voice",
        label: 'Toggle "Hey Gizmo" Voice Listening',
        group: "Capabilities",
        hint: "Ctrl+Shift+G",
        icon: Microphone,
        run: () => actions.toggleWake?.(),
      },
      {
        id: "open-skills",
        label: "Open Skills",
        group: "Workspace",
        hint: state?.activeSkillsCount > 0 ? `${state.activeSkillsCount} active` : "Drawer",
        icon: Sparkle,
        run: () => actions.openSkills?.(),
      },
      {
        id: "new-thread",
        label: "New Conversation Thread",
        group: "Workspace",
        hint: "Ctrl+N",
        icon: Plus,
        run: () => actions.newSession?.(),
      },
      {
        id: "open-repo",
        label: "Open Project Folder / Git Repo",
        group: "Workspace",
        hint: "Code",
        icon: FolderOpen,
        run: () => actions.pickWorkspace?.(),
      },
      ...(actions.attachFiles
        ? [
            {
              id: "attach-files",
              label: "Attach Files to Message",
              group: "Workspace",
              hint: "Context",
              icon: Paperclip,
              run: () => actions.attachFiles?.(),
            },
          ]
        : []),
      ...(actions.captureScreen
        ? [
            {
              id: "capture-screen",
              label: "Capture Screen Context",
              group: "Workspace",
              hint: "Screenshot",
              icon: Monitor,
              run: () => actions.captureScreen?.(),
            },
          ]
        : []),
      {
        id: "open-hub",
        label: "Open Gizmo Hub",
        group: "Navigation",
        hint: "Web & Memory",
        icon: SquaresFour,
        run: () =>
          actions.openHub ? actions.openHub() : actions.switchMode?.("hub"),
      },
      {
        id: "open-login",
        label: isSignedIn ? "Account & Sign Out" : "Sign In / Account",
        group: "Navigation",
        hint: isSignedIn ? state?.username || "Signed in" : "Gizmo",
        icon: isSignedIn ? UserCircle : SignIn,
        run: () => actions.openLogin?.(),
      },
      {
        id: "open-settings",
        label: "Settings",
        group: "Navigation",
        hint: "Ctrl+,",
        icon: GearSix,
        run: () => actions.openSettings?.(),
      },
      {
        id: "effort-low",
        label: "Set Effort Level: Low",
        group: "Effort",
        hint: "Effort",
        icon: Lightning,
        run: () => actions.setEffort?.("low"),
      },
      {
        id: "effort-med",
        label: "Set Effort Level: Medium",
        group: "Effort",
        hint: "Effort",
        icon: Lightning,
        run: () => actions.setEffort?.("medium"),
      },
      {
        id: "effort-high",
        label: "Set Effort Level: High",
        group: "Effort",
        hint: "Effort",
        icon: Lightning,
        run: () => actions.setEffort?.("high"),
      },
      {
        id: "effort-max",
        label: "Set Effort Level: Max",
        group: "Effort",
        hint: "Effort",
        icon: Lightning,
        run: () => actions.setEffort?.("max"),
      },
      {
        id: "speed-fast",
        label: "Set Agent Typing Speed: Fast (Instant)",
        group: "Agent",
        hint: "Speed",
        icon: Lightning,
        run: () => actions.setSpeed?.("fast"),
      },
      {
        id: "speed-human",
        label: "Set Agent Typing Speed: Human (Paced)",
        group: "Agent",
        hint: "Speed",
        icon: Keyboard,
        run: () => actions.setSpeed?.("human"),
      },
    ],
    [actions, activeMode, browserOn, goalOn, isSignedIn, skydiveOn, state?.activeSkillsCount, state?.username],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.hint.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-cmd-idx="${selectedIdx}"]`);
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [selectedIdx, open]);

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose?.();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && filtered[selectedIdx]) {
      e.preventDefault();
      filtered[selectedIdx].run();
      onClose?.();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-[2px] pt-[14vh] px-4"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
            className="gizmo-popover w-full max-w-xl overflow-hidden rounded-2xl"
          >
            <div
              className="flex items-center gap-2.5 border-b px-4 py-3"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <MagnifyingGlass
                size={16}
                style={{ color: "var(--text-muted)" }}
                className="shrink-0"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedIdx(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Jump to Code/Work, Skydive, Goal Mode, Skills, Account..."
                className="flex-1 bg-transparent text-[13.5px] focus:outline-none"
                style={{ color: "var(--text-main)" }}
              />
              <kbd
                className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-input)",
                  color: "var(--text-muted)",
                }}
              >
                ESC
              </kbd>
            </div>

            <div ref={listRef} className="max-h-80 overflow-y-auto p-1.5">
              {filtered.length === 0 ? (
                <div
                  className="py-8 text-center text-[12.5px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  No matching commands.
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === selectedIdx;
                  const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
                  const showGroup = !query.trim() && item.group !== prevGroup;
                  return (
                    <React.Fragment key={item.id}>
                      {showGroup && (
                        <div
                          className="px-3 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider"
                          style={{ color: "var(--text-faint)" }}
                        >
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        data-cmd-idx={idx}
                        onMouseEnter={() => setSelectedIdx(idx)}
                        onClick={() => {
                          item.run();
                          onClose?.();
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors"
                        style={{
                          backgroundColor: active
                            ? "var(--surface-active)"
                            : "transparent",
                          color: active
                            ? "var(--text-main)"
                            : "var(--text-secondary)",
                        }}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            size={15}
                            className={`shrink-0 ${active ? "accent-text" : ""}`}
                            style={
                              active ? undefined : { color: "var(--text-muted)" }
                            }
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span
                          className={`ml-3 shrink-0 font-mono text-[10.5px] ${
                            item.hint === "On" || item.hint === "Active"
                              ? "accent-text font-semibold"
                              : ""
                          }`}
                          style={
                            item.hint === "On" || item.hint === "Active"
                              ? undefined
                              : { color: "var(--text-faint)" }
                          }
                        >
                          {item.hint}
                        </span>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
