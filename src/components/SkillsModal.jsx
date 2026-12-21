import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  X,
  Sparkle,
  Plus,
  Trash,
  FloppyDisk,
  MagnifyingGlass,
} from "@phosphor-icons/react";

const EMPTY_FORM = {
  name: "",
  slug: "",
  category: "Custom",
  description: "",
  triggers: "",
  instructions: "",
  enabled: true,
};

export default function SkillsModal({ skills, onClose, onToggle, onSave, onDelete }) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null); // null | form object
  const [saving, setSaving] = useState(false);

  const filtered = (skills || []).filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.description || "").toLowerCase().includes(q) ||
      (s.category || "").toLowerCase().includes(q)
    );
  });

  const startNew = () => {
    setEditing({ ...EMPTY_FORM });
  };

  const startEdit = (skill) => {
    setEditing({
      name: skill.name,
      slug: skill.slug,
      category: skill.category || "Custom",
      description: skill.description || "",
      triggers: Array.isArray(skill.triggers) ? skill.triggers.join(", ") : "",
      instructions: skill.instructions || "",
      enabled: skill.enabled !== false,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!editing?.name?.trim()) return;
    setSaving(true);
    await onSave(editing);
    setSaving(false);
    setEditing(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
        className="flex h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#111318] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Sparkle size={18} weight="duotone" className="accent-text" />
            <div>
              <h2 className="text-[14.5px] font-semibold text-zinc-100">
                Skills Studio &amp; Custom Skills
              </h2>
              <p className="text-[11.5px] text-zinc-500">
                Toggle built-in skills or author your own reusable SKILL.md modules locally.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={startNew}
              className="flex items-center gap-1.5 rounded-lg accent-bg px-3 py-1.5 text-[12px] font-semibold text-zinc-950 hover:brightness-110 active:scale-[0.98]"
            >
              <Plus size={14} weight="bold" />
              New Custom Skill
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.07] hover:text-white"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left: Skills List */}
          <div className="flex w-full md:w-[54%] flex-col border-r border-white/[0.07]">
            <div className="p-3 border-b border-white/[0.06]">
              <div className="relative">
                <MagnifyingGlass
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter skills..."
                  className="w-full rounded-lg border border-white/[0.08] bg-black/30 pl-8 pr-3 py-1.5 text-[12.5px] text-zinc-200 placeholder:text-zinc-500 focus:border-white/[0.2] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {filtered.map((skill) => (
                <div
                  key={skill.id}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 transition hover:border-white/[0.14]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-zinc-100 truncate">
                          {skill.name}
                        </span>
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {skill.category}
                        </span>
                        {!skill.builtin && (
                          <span className="rounded accent-soft border px-1.5 py-0.5 font-mono text-[9.5px]">
                            Custom
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[12px] text-zinc-400 leading-relaxed">
                        {skill.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggle(skill.id, !skill.enabled)}
                      className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition ${
                        skill.enabled ? "accent-bg" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`block h-4 w-4 rounded-full bg-zinc-950 transition-transform ${
                          skill.enabled ? "translate-x-4" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {!skill.builtin && (
                    <div className="mt-2.5 flex items-center gap-2 border-t border-white/[0.05] pt-2">
                      <button
                        type="button"
                        onClick={() => startEdit(skill)}
                        className="text-[11px] text-zinc-400 hover:text-zinc-100"
                      >
                        Edit skill
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(skill.slug)}
                        className="ml-auto flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
                      >
                        <Trash size={12} />
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Right: Create / Edit Custom Skill Editor */}
          <div className="hidden md:flex flex-1 flex-col bg-[#0c0e12] p-5 overflow-y-auto">
            {editing ? (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="text-[13px] font-semibold text-zinc-100">
                  {editing.slug ? `Edit "${editing.name}"` : "Create Custom Skill"}
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                    Skill Name
                  </label>
                  <input
                    required
                    type="text"
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="e.g. Rust Systems Reviewer"
                    className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 text-[13px] text-zinc-100 focus:border-white/[0.22] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                      Category
                    </label>
                    <input
                      type="text"
                      value={editing.category}
                      onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                      placeholder="Engineering / Work / Custom"
                      className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 text-[12.5px] text-zinc-100 focus:border-white/[0.22] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                      Triggers (comma separated)
                    </label>
                    <input
                      type="text"
                      value={editing.triggers}
                      onChange={(e) => setEditing({ ...editing, triggers: e.target.value })}
                      placeholder="rust, cargo, unsafe"
                      className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 text-[12.5px] text-zinc-100 focus:border-white/[0.22] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                    Short Description
                  </label>
                  <input
                    type="text"
                    value={editing.description}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    placeholder="What this skill specializes in..."
                    className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 text-[12.5px] text-zinc-100 focus:border-white/[0.22] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                    Instructions (SKILL.md body)
                  </label>
                  <textarea
                    required
                    rows={8}
                    value={editing.instructions}
                    onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
                    placeholder="Write step-by-step instructions, checklists, or constraints Gizmo should follow when this skill is enabled..."
                    className="w-full resize-none rounded-lg border border-white/[0.09] bg-black/40 p-3 font-mono text-[12px] leading-relaxed text-zinc-200 focus:border-white/[0.22] focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-[12px] text-zinc-300 hover:bg-white/[0.06]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex items-center gap-1.5 rounded-lg accent-bg px-3.5 py-1.5 text-[12px] font-semibold text-zinc-950 hover:brightness-110"
                  >
                    <FloppyDisk size={14} weight="bold" />
                    {saving ? "Saving..." : "Save Skill"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center text-center px-4">
                <Sparkle size={28} weight="duotone" className="text-zinc-600 mb-3" />
                <div className="text-[13.5px] font-medium text-zinc-200">
                  Build Custom Skills
                </div>
                <p className="mt-1.5 text-[12px] text-zinc-500 max-w-[30ch] leading-relaxed">
                  Custom skills are saved as portable <code className="font-mono">SKILL.md</code> files in{" "}
                  <code className="font-mono">~/.gizmo-desktop/skills/</code> and injected whenever enabled.
                </p>
                <button
                  type="button"
                  onClick={startNew}
                  className="mt-4 flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-[12px] text-zinc-200 hover:bg-white/[0.08]"
                >
                  <Plus size={14} />
                  Create Your First Custom Skill
                </button>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
