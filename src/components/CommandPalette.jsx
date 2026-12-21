import React, { useState, useEffect, useRef } from "react";
import {
  MagnifyingGlass,
  Code,
  Briefcase,
  Globe,
  Crosshair,
  SquaresFour,
  FolderOpen,
  Sparkle,
  GearSix,
  Plus,
  Microphone,
  Lightning,
  Keyboard,
} from "@phosphor-icons/react";

export default function CommandPalette({ open, onClose, actions }) {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef(null);

  const items = [
    { id: "mode-code", label: "Switch to Code Mode", hint: "Ctrl+1", icon: Code, run: () => actions.switchMode("code") },
    { id: "mode-work", label: "Switch to Work Mode", hint: "Ctrl+2", icon: Briefcase, run: () => actions.switchMode("work") },
    { id: "mode-agent", label: "Switch to Agent Mode", hint: "Ctrl+3", icon: Globe, run: () => actions.switchMode("agent") },
    { id: "mode-skydive", label: 'Switch to Skydive ("Hey Gizmo")', hint: "Ctrl+4", icon: Crosshair, run: () => actions.switchMode("skydive") },
    { id: "mode-hub", label: "Switch to Gizmo Hub (Full Web App & Tools)", hint: "Ctrl+5", icon: SquaresFour, run: () => actions.switchMode("hub") },
    { id: "open-repo", label: "Open Project Folder / Git Repo", hint: "Code", icon: FolderOpen, run: () => actions.pickWorkspace() },
    { id: "new-thread", label: "New Conversation Thread", hint: "Ctrl+N", icon: Plus, run: () => actions.newSession() },
    { id: "wake-voice", label: 'Toggle "Hey Gizmo" Voice Listening', hint: "Ctrl+Shift+G", icon: Microphone, run: () => actions.toggleWake() },
    { id: "open-skills", label: "Open Skills Studio & Create Custom Skill", hint: "Skills", icon: Sparkle, run: () => actions.openSkills() },
    { id: "open-settings", label: "Open Settings", hint: "Ctrl+,", icon: GearSix, run: () => actions.openSettings() },
    { id: "speed-fast", label: "Set Agent Typing Speed: Fast (Instant)", hint: "Agent", icon: Lightning, run: () => actions.setSpeed("fast") },
    { id: "speed-human", label: "Set Agent Typing Speed: Human (Paced)", hint: "Agent", icon: Keyboard, run: () => actions.setSpeed("human") },
    { id: "effort-low", label: "Set Effort Level: Low", hint: "Effort", icon: Lightning, run: () => actions.setEffort("low") },
    { id: "effort-med", label: "Set Effort Level: Medium", hint: "Effort", icon: Lightning, run: () => actions.setEffort("medium") },
    { id: "effort-high", label: "Set Effort Level: High", hint: "Effort", icon: Lightning, run: () => actions.setEffort("high") },
    { id: "effort-max", label: "Set Effort Level: Max", hint: "Effort", icon: Lightning, run: () => actions.setEffort("max") },
  ];

  const filtered = query.trim()
    ? items.filter(
        (it) =>
          it.label.toLowerCase().includes(query.trim().toLowerCase()) ||
          it.hint.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : items;

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  if (!open) return null;

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && filtered[selectedIdx]) {
      e.preventDefault();
      filtered[selectedIdx].run();
      onClose();
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[14vh] px-4"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/[0.12] bg-[#12141a] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-4 py-3">
          <MagnifyingGlass size={16} className="text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Jump to mode, workspace, effort, skills, or Hey Gizmo..."
            className="flex-1 bg-transparent text-[13.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="rounded border border-white/[0.1] bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[12.5px] text-zinc-500">
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[12.5px] ${
                    active ? "bg-white/[0.09] text-zinc-50" : "text-zinc-300"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={15} className={active ? "accent-text" : "text-zinc-400"} />
                    <span>{item.label}</span>
                  </span>
                  <span className="font-mono text-[10.5px] text-zinc-500">{item.hint}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
