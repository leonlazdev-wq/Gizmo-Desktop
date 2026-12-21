import React, { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Sparkle,
  Plus,
  Trash,
  FloppyDisk,
  MagnifyingGlass,
  PencilSimple,
  ArrowLeft,
  Code,
  Briefcase,
  Stack,
  Eye,
} from "@phosphor-icons/react";

const CATEGORY_FILTERS = [
  { id: "all", label: "All" },
  { id: "engineering", label: "Engineering" },
  { id: "design", label: "Design" },
  { id: "research", label: "Research" },
  { id: "automation", label: "Automation" },
  { id: "workflow", label: "Workflow" },
  { id: "custom", label: "Custom" },
];

const MODE_OPTIONS = [
  { id: "both", label: "Both" },
  { id: "code", label: "Code" },
  { id: "work", label: "Work" },
];

const EMPTY_FORM = {
  name: "",
  slug: "",
  category: "custom",
  mode: "both",
  description: "",
  triggers: "",
  instructions: "",
  enabled: true,
};

function isSkillBuiltin(skill) {
  return Boolean(skill?.builtIn ?? skill?.builtin);
}

function getSkillCategory(skill) {
  const raw = String(skill?.category || "").trim().toLowerCase();
  if (!raw) return isSkillBuiltin(skill) ? "workflow" : "custom";
  if (raw === "work") return "research";
  return raw;
}

function formatCategoryLabel(cat) {
  if (!cat) return "Workflow";
  return cat.charAt(0).toUpperCase() + cat.slice(1);
}

function getSkillMode(skill) {
  const m = String(skill?.mode || "both").trim().toLowerCase();
  if (m === "code" || m === "work" || m === "both") return m;
  return "both";
}

function getSkillInstructions(skill) {
  return String(skill?.instructions ?? skill?.prompt ?? "").trim();
}

export default function SkillsDrawer({
  open = true,
  skills = [],
  onClose,
  onToggle,
  onSave,
  onDelete,
  reducedMotion = false,
}) {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [editing, setEditing] = useState(null); // null | form object
  const [inspecting, setInspecting] = useState(null); // null | skill object
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (editing) setEditing(null);
        else if (inspecting) setInspecting(null);
        else onClose?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, editing, inspecting, onClose]);

  const safeSkills = Array.isArray(skills) ? skills : [];
  const activeCount = safeSkills.filter((s) => s.enabled).length;
  const activeInspected = inspecting
    ? safeSkills.find((s) => s.id === inspecting.id) || inspecting
    : null;

  const categoryCounts = useMemo(() => {
    const counts = { all: safeSkills.length, custom: 0 };
    for (const s of safeSkills) {
      const cat = getSkillCategory(s);
      counts[cat] = (counts[cat] || 0) + 1;
      if (!isSkillBuiltin(s) && cat !== "custom") {
        counts.custom += 1;
      }
    }
    return counts;
  }, [safeSkills]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeSkills.filter((s) => {
      const cat = getSkillCategory(s);
      const builtin = isSkillBuiltin(s);
      if (activeCategory === "custom") {
        if (builtin && cat !== "custom") return false;
      } else if (activeCategory !== "all") {
        if (cat !== activeCategory) return false;
      }
      if (!q) return true;
      const triggersText = Array.isArray(s.triggers)
        ? s.triggers.join(" ").toLowerCase()
        : String(s.triggers || "").toLowerCase();
      return (
        String(s.name || "").toLowerCase().includes(q) ||
        String(s.description || "").toLowerCase().includes(q) ||
        cat.includes(q) ||
        getSkillMode(s).includes(q) ||
        triggersText.includes(q)
      );
    });
  }, [safeSkills, search, activeCategory]);

  const startNew = () => {
    setInspecting(null);
    setEditing({ ...EMPTY_FORM });
  };

  const startEdit = (skill) => {
    setInspecting(null);
    setEditing({
      name: skill.name || "",
      slug: skill.slug || "",
      category: getSkillCategory(skill),
      mode: getSkillMode(skill),
      description: skill.description || "",
      triggers: Array.isArray(skill.triggers)
        ? skill.triggers.join(", ")
        : String(skill.triggers || ""),
      instructions: getSkillInstructions(skill),
      enabled: skill.enabled !== false,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!editing?.name?.trim()) return;
    setSaving(true);
    try {
      await onSave?.({
        ...editing,
        category: editing.category || "custom",
        mode: editing.mode || "both",
        prompt: editing.instructions,
      });
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
        >
          <motion.aside
            role="dialog"
            aria-label="Skills Drawer"
            initial={reducedMotion ? false : { x: "100%" }}
            animate={{ x: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { x: "100%" }}
            transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            className="flex h-full w-full max-w-[470px] flex-col border-l shadow-2xl"
            style={{
              backgroundColor: "var(--bg-secondary)",
              borderColor: "var(--border-strong)",
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between border-b px-4 py-3 shrink-0"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {(editing || inspecting) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(null);
                      setInspecting(null);
                    }}
                    className="gizmo-btn rounded-lg p-1"
                    style={{ color: "var(--text-muted)" }}
                    title="Back to skills list"
                  >
                    <ArrowLeft size={15} />
                  </button>
                )}
                <Sparkle size={18} weight="duotone" className="accent-text shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2
                      className="text-[14px] font-semibold truncate"
                      style={{ color: "var(--text-main)" }}
                    >
                      {editing
                        ? editing.slug
                          ? "Edit Custom Skill"
                          : "New Custom Skill"
                        : inspecting
                          ? inspecting.name
                          : "Skills Library"}
                    </h2>
                    {!editing && !inspecting && (
                      <span className="inline-flex items-center rounded-md border accent-soft px-1.5 py-0.5 font-mono text-[10px] shrink-0">
                        {activeCount}/{safeSkills.length} active
                      </span>
                    )}
                  </div>
                  <p
                    className="text-[11px] truncate"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {editing
                      ? "Saved locally as a portable SKILL.md module."
                      : inspecting
                        ? `${formatCategoryLabel(getSkillCategory(inspecting))} skill instructions`
                        : "Toggle built-in workflows or create custom skills."}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!editing && !inspecting && (
                  <button
                    type="button"
                    onClick={startNew}
                    className="gizmo-btn flex items-center gap-1 rounded-lg accent-bg px-2.5 py-1.5 text-[11.5px] font-semibold hover:brightness-110"
                  >
                    <Plus size={13} weight="bold" />
                    <span>New</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close skills drawer"
                  className="gizmo-btn rounded-lg p-1.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Body */}
            {editing ? (
              <form
                onSubmit={handleSubmit}
                className="flex-1 overflow-y-auto p-4 space-y-3.5"
              >
                <div>
                  <label
                    className="block text-[10.5px] font-mono uppercase tracking-wider mb-1"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Skill Name
                  </label>
                  <input
                    required
                    type="text"
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="e.g. Rust Systems Reviewer"
                    className="gizmo-input w-full rounded-lg px-3 py-2 text-[13px]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      className="block text-[10.5px] font-mono uppercase tracking-wider mb-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Category
                    </label>
                    <select
                      value={editing.category}
                      onChange={(e) =>
                        setEditing({ ...editing, category: e.target.value })
                      }
                      className="gizmo-input w-full rounded-lg px-2.5 py-2 text-[12.5px]"
                    >
                      <option value="engineering">Engineering</option>
                      <option value="design">Design</option>
                      <option value="research">Research</option>
                      <option value="automation">Automation</option>
                      <option value="workflow">Workflow</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-[10.5px] font-mono uppercase tracking-wider mb-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Mode
                    </label>
                    <div
                      className="grid grid-cols-3 rounded-lg border p-0.5"
                      style={{
                        borderColor: "var(--border-subtle)",
                        backgroundColor: "var(--bg-input)",
                      }}
                    >
                      {MODE_OPTIONS.map((opt) => {
                        const active = editing.mode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setEditing({ ...editing, mode: opt.id })}
                            className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                              active ? "accent-soft border" : ""
                            }`}
                            style={
                              active ? undefined : { color: "var(--text-muted)" }
                            }
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    className="block text-[10.5px] font-mono uppercase tracking-wider mb-1"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Triggers (comma separated)
                  </label>
                  <input
                    type="text"
                    value={editing.triggers}
                    onChange={(e) =>
                      setEditing({ ...editing, triggers: e.target.value })
                    }
                    placeholder="rust, cargo, unsafe"
                    className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]"
                  />
                </div>

                <div>
                  <label
                    className="block text-[10.5px] font-mono uppercase tracking-wider mb-1"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Short Description
                  </label>
                  <input
                    type="text"
                    value={editing.description}
                    onChange={(e) =>
                      setEditing({ ...editing, description: e.target.value })
                    }
                    placeholder="What this skill specializes in..."
                    className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]"
                  />
                </div>

                <div>
                  <label
                    className="block text-[10.5px] font-mono uppercase tracking-wider mb-1"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Instructions (SKILL.md body)
                  </label>
                  <textarea
                    required
                    rows={10}
                    value={editing.instructions}
                    onChange={(e) =>
                      setEditing({ ...editing, instructions: e.target.value })
                    }
                    placeholder="Write step-by-step instructions, checklists, or constraints Gizmo should follow when this skill is enabled..."
                    className="gizmo-input w-full resize-none rounded-lg p-3 font-mono text-[12px] leading-relaxed"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="gizmo-btn rounded-lg border px-3 py-1.5 text-[12px]"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="gizmo-btn flex items-center gap-1.5 rounded-lg accent-bg px-3.5 py-1.5 text-[12px] font-semibold hover:brightness-110 disabled:opacity-50"
                  >
                    <FloppyDisk size={14} weight="bold" />
                    <span>{saving ? "Saving..." : "Save Skill"}</span>
                  </button>
                </div>
              </form>
            ) : activeInspected ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-md border px-2 py-0.5 font-mono text-[10.5px]"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--surface-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {formatCategoryLabel(getSkillCategory(activeInspected))}
                  </span>
                  <ModeBadge mode={getSkillMode(activeInspected)} />
                  {!isSkillBuiltin(activeInspected) && (
                    <span className="rounded-md border accent-soft px-2 py-0.5 font-mono text-[10px]">
                      Custom
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onToggle?.(activeInspected.id, !activeInspected.enabled)
                    }
                    className={`ml-auto gizmo-btn flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                      activeInspected.enabled ? "accent-soft" : ""
                    }`}
                    style={
                      activeInspected.enabled
                        ? undefined
                        : {
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-muted)",
                          }
                    }
                  >
                    {activeInspected.enabled ? "Enabled" : "Disabled"}
                  </button>
                </div>

                {activeInspected.description && (
                  <p
                    className="text-[12.5px] leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {activeInspected.description}
                  </p>
                )}

                {Array.isArray(activeInspected.triggers) &&
                  activeInspected.triggers.length > 0 && (
                    <div>
                      <div
                        className="text-[10px] font-mono uppercase tracking-wider mb-1.5"
                        style={{ color: "var(--text-faint)" }}
                      >
                        Triggers
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {activeInspected.triggers.map((t) => (
                          <span
                            key={t}
                            className="rounded px-1.5 py-0.5 font-mono text-[10.5px]"
                            style={{
                              backgroundColor: "var(--surface-subtle)",
                              color: "var(--text-muted)",
                            }}
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                <div>
                  <div
                    className="text-[10px] font-mono uppercase tracking-wider mb-1.5"
                    style={{ color: "var(--text-faint)" }}
                  >
                    Instructions
                  </div>
                  <pre
                    className="whitespace-pre-wrap rounded-xl border p-3 font-mono text-[11.5px] leading-relaxed"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--bg-input)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {getSkillInstructions(activeInspected) ||
                      "No instructions provided."}
                  </pre>
                </div>

                {!isSkillBuiltin(activeInspected) && (
                  <div
                    className="flex items-center gap-2 border-t pt-3"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <button
                      type="button"
                      onClick={() => startEdit(activeInspected)}
                      className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px]"
                      style={{
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <PencilSimple size={13} />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDelete?.(activeInspected.slug);
                        setInspecting(null);
                      }}
                      className="ml-auto gizmo-btn flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[12px] text-rose-400 hover:bg-rose-500/20"
                    >
                      <Trash size={13} />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Search + Category Pills */}
                <div
                  className="border-b px-4 pt-3 pb-2.5 space-y-2.5 shrink-0"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div className="relative">
                    <MagnifyingGlass
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2"
                      style={{ color: "var(--text-faint)" }}
                    />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search skills, triggers, or modes..."
                      className="gizmo-input w-full rounded-lg pl-8 pr-3 py-1.5 text-[12.5px]"
                    />
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    {CATEGORY_FILTERS.map((cat) => {
                      const active = activeCategory === cat.id;
                      const count = categoryCounts[cat.id] || 0;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setActiveCategory(cat.id)}
                          className={`gizmo-btn flex items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[11px] font-medium shrink-0 ${
                            active ? "accent-soft" : ""
                          }`}
                          style={
                            active
                              ? undefined
                              : {
                                  borderColor: "var(--border-subtle)",
                                  backgroundColor: "var(--surface-subtle)",
                                  color: "var(--text-muted)",
                                }
                          }
                        >
                          <span>{cat.label}</span>
                          <span className="font-mono text-[9.5px] opacity-75">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Skills List */}
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {filtered.length === 0 ? (
                    <div className="py-12 text-center px-4">
                      <Sparkle
                        size={24}
                        weight="duotone"
                        className="mx-auto mb-2 opacity-40"
                        style={{ color: "var(--text-muted)" }}
                      />
                      <div
                        className="text-[12.5px] font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        No skills match this filter
                      </div>
                      <p
                        className="mt-1 text-[11.5px]"
                        style={{ color: "var(--text-faint)" }}
                      >
                        {activeCategory === "custom"
                          ? "Create your first custom SKILL.md module."
                          : "Try another category or clear your search."}
                      </p>
                      {activeCategory === "custom" && (
                        <button
                          type="button"
                          onClick={startNew}
                          className="mt-3 gizmo-btn inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-medium accent-soft"
                        >
                          <Plus size={13} weight="bold" />
                          <span>Create Custom Skill</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    filtered.map((skill) => {
                      const builtin = isSkillBuiltin(skill);
                      const cat = getSkillCategory(skill);
                      const skillMode = getSkillMode(skill);
                      return (
                        <div
                          key={skill.id}
                          className="rounded-xl border p-3 transition-colors"
                          style={{
                            borderColor: skill.enabled
                              ? "var(--accent-border)"
                              : "var(--border-subtle)",
                            backgroundColor: skill.enabled
                              ? "var(--surface-hover)"
                              : "var(--surface-subtle)",
                          }}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className="text-[12.5px] font-semibold truncate"
                                  style={{ color: "var(--text-main)" }}
                                >
                                  {skill.name}
                                </span>
                                <span
                                  className="rounded px-1.5 py-0.5 font-mono text-[9.5px]"
                                  style={{
                                    backgroundColor: "var(--surface-active)",
                                    color: "var(--text-muted)",
                                  }}
                                >
                                  {formatCategoryLabel(cat)}
                                </span>
                                <ModeBadge mode={skillMode} />
                                {!builtin && (
                                  <span className="rounded accent-soft border px-1.5 py-0.5 font-mono text-[9.5px]">
                                    Custom
                                  </span>
                                )}
                              </div>
                              {skill.description && (
                                <p
                                  className="mt-1 text-[11.5px] leading-relaxed"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {skill.description}
                                </p>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => onToggle?.(skill.id, !skill.enabled)}
                              aria-label={`${skill.enabled ? "Disable" : "Enable"} ${skill.name}`}
                              aria-pressed={Boolean(skill.enabled)}
                              className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ${
                                skill.enabled ? "accent-bg" : ""
                              }`}
                              style={
                                skill.enabled
                                  ? undefined
                                  : { backgroundColor: "var(--surface-active)" }
                              }
                            >
                              <span
                                className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                                  skill.enabled ? "translate-x-4" : "translate-x-0"
                                }`}
                              />
                            </button>
                          </div>

                          <div
                            className="mt-2 flex items-center gap-3 border-t pt-1.5"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            <button
                              type="button"
                              onClick={() => setInspecting(skill)}
                              className="flex items-center gap-1 text-[11px] hover:underline"
                              style={{ color: "var(--text-muted)" }}
                            >
                              <Eye size={12} />
                              <span>Instructions</span>
                            </button>

                            {!builtin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEdit(skill)}
                                  className="flex items-center gap-1 text-[11px] hover:underline"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  <PencilSimple size={12} />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDelete?.(skill.slug)}
                                  className="ml-auto flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
                                >
                                  <Trash size={12} />
                                  <span>Delete</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Drawer Footer */}
                <div
                  className="flex items-center justify-between border-t px-4 py-2.5 text-[11px] shrink-0"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-faint)",
                  }}
                >
                  <span>Enabled skills are matched to each request. Gizmo can also read a skill on demand.</span>
                  <span className="font-mono">{activeCount} on</span>
                </div>
              </>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ModeBadge({ mode }) {
  if (mode === "code") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-sky-400">
        <Code size={10} />
        Code
      </span>
    );
  }
  if (mode === "work") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-400">
        <Briefcase size={10} />
        Work
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-mono text-[9.5px]"
      style={{
        borderColor: "var(--border-subtle)",
        color: "var(--text-faint)",
      }}
    >
      <Stack size={10} />
      Both
    </span>
  );
}
