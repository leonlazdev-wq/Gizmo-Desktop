import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  X,
  PlugsConnected,
  Cpu,
  Crosshair,
  Palette,
  Keyboard,
  FloppyDisk,
  SignIn,
  SignOut,
} from "@phosphor-icons/react";

const TABS = [
  { id: "connections", label: "Gizmo Server", icon: PlugsConnected },
  { id: "local", label: "Local & Cloud APIs", icon: Cpu },
  { id: "skydive", label: "Skydive & Voice", icon: Crosshair },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
];

export default function SettingsModal({
  settings,
  modelStatus,
  onSave,
  onLoginGizmo,
  onLogoutGizmo,
  onRefreshModels,
  onClose,
}) {
  const [tab, setTab] = useState("connections");
  const [draft, setDraft] = useState(structuredClone(settings));
  const [loginUser, setLoginUser] = useState(settings.gizmoUsername || "");
  const [loginPass, setLoginPass] = useState("");
  const [loginMsg, setLoginMsg] = useState("");
  const [saving, setSaving] = useState(false);

  const updateField = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const updateNested = (section, key, value) =>
    setDraft((d) => ({ ...d, [section]: { ...(d[section] || {}), [key]: value } }));

  const handleSave = async () => {
    setSaving(true);
    await onSave(draft);
    await onRefreshModels?.();
    setSaving(false);
    onClose();
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setLoginMsg("Signing in...");
    try {
      const res = await onLoginGizmo(draft.gizmoServerUrl, loginUser, loginPass);
      setLoginPass("");
      setDraft((d) => ({
        ...d,
        gizmoUsername: res.username,
        gizmoToken: res.token,
      }));
      setLoginMsg(`Signed in as ${res.username}`);
    } catch (err) {
      setLoginMsg(err.message || "Sign-in failed");
    }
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
          <h2 className="text-[14.5px] font-semibold text-zinc-100">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.07] hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Tab Rail */}
          <nav className="w-52 shrink-0 border-r border-white/[0.07] bg-[#0c0d11] p-2.5 space-y-1">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] font-medium transition ${
                    active
                      ? "bg-white/[0.08] text-zinc-100"
                      : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                  }`}
                >
                  <Icon size={15} className={active ? "accent-text" : ""} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Form Area */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {tab === "connections" && (
              <div className="space-y-5">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1.5">
                    Gizmo Server URL
                  </label>
                  <input
                    type="text"
                    value={draft.gizmoServerUrl || ""}
                    onChange={(e) => updateField("gizmoServerUrl", e.target.value)}
                    placeholder="http://127.0.0.1:7861 or https://gizmo-ai.com"
                    className="w-full rounded-lg border border-white/[0.1] bg-black/40 px-3 py-2 font-mono text-[12.5px] text-zinc-100 focus:border-white/[0.25] focus:outline-none"
                  />
                  <p className="mt-1.5 text-[11.5px] text-zinc-500">
                    Connect to your home Gizmo server (localhost, Tailscale Serve, or gizmo-ai.com) for home GPU models, cloud providers, skills, and Agent Mode.
                  </p>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-semibold text-zinc-100">
                      Gizmo Account
                    </div>
                    {draft.gizmoToken && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onLogoutGizmo();
                          setDraft((d) => ({ ...d, gizmoToken: "", gizmoUsername: "" }));
                          setLoginMsg("Signed out.");
                        }}
                        className="flex items-center gap-1 text-[11.5px] text-rose-400 hover:text-rose-300"
                      >
                        <SignOut size={13} />
                        Sign out ({draft.gizmoUsername})
                      </button>
                    )}
                  </div>

                  <form onSubmit={handleSignIn} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={loginUser}
                      onChange={(e) => setLoginUser(e.target.value)}
                      placeholder="Username"
                      className="rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 text-[12.5px] text-zinc-100 focus:outline-none"
                    />
                    <input
                      type="password"
                      value={loginPass}
                      onChange={(e) => setLoginPass(e.target.value)}
                      placeholder="Password"
                      className="rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 text-[12.5px] text-zinc-100 focus:outline-none"
                    />
                    <div className="sm:col-span-2 flex items-center justify-between">
                      <span className="text-[11.5px] text-zinc-400">{loginMsg}</span>
                      <button
                        type="submit"
                        className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.06] px-3.5 py-1.5 text-[12px] font-medium text-zinc-100 hover:bg-white/[0.1]"
                      >
                        <SignIn size={13} />
                        Sign In to Gizmo
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {tab === "local" && (
              <div className="space-y-5">
                <div className="space-y-3">
                  <div className="text-[12px] font-mono uppercase text-zinc-400">
                    Local Inference Servers (Offline Capable)
                  </div>
                  {[
                    { key: "ollamaUrl", label: "Ollama URL", status: modelStatus?.ollama },
                    { key: "llamaServerUrl", label: "llama.cpp Server URL", status: modelStatus?.llama },
                    { key: "lmStudioUrl", label: "LM Studio URL", status: modelStatus?.lmstudio },
                  ].map((item) => (
                    <div key={item.key}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[12px] text-zinc-300">{item.label}</label>
                        <span
                          className={`font-mono text-[10.5px] ${
                            item.status?.online ? "text-emerald-400" : "text-zinc-500"
                          }`}
                        >
                          {item.status?.online ? `Online (${item.status.detail})` : "Not detected"}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={draft[item.key] || ""}
                        onChange={(e) => updateField(item.key, e.target.value)}
                        className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 font-mono text-[12px] text-zinc-100 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>

                <div className="border-t border-white/[0.07] pt-4 space-y-3">
                  <div className="text-[12px] font-mono uppercase text-zinc-400">
                    Optional Direct Cloud API Keys (Stored locally mode 0600)
                  </div>
                  {[
                    { key: "openaiApiKey", label: "OpenAI API Key" },
                    { key: "anthropicApiKey", label: "Anthropic API Key" },
                    { key: "geminiApiKey", label: "Google Gemini API Key" },
                    { key: "openrouterApiKey", label: "OpenRouter API Key" },
                  ].map((item) => (
                    <div key={item.key}>
                      <label className="block text-[12px] text-zinc-400 mb-1">{item.label}</label>
                      <input
                        type="password"
                        value={draft[item.key] || ""}
                        onChange={(e) => updateField(item.key, e.target.value)}
                        placeholder="sk-..."
                        className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 font-mono text-[12px] text-zinc-100 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "skydive" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                      Wake Phrase
                    </label>
                    <input
                      type="text"
                      value={draft.skydive?.wakeWord || "hey gizmo"}
                      onChange={(e) => updateNested("skydive", "wakeWord", e.target.value)}
                      className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 text-[12.5px] text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                      Global Activation Hotkey
                    </label>
                    <input
                      type="text"
                      value={draft.skydive?.hotkey || "CommandOrControl+Shift+G"}
                      onChange={(e) => updateNested("skydive", "hotkey", e.target.value)}
                      className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 font-mono text-[12px] text-zinc-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                    Action Approval Safety Policy
                  </label>
                  <select
                    value={draft.skydive?.approvalPolicy || "destructive"}
                    onChange={(e) => updateNested("skydive", "approvalPolicy", e.target.value)}
                    className="w-full rounded-lg border border-white/[0.09] bg-black/60 px-3 py-2 text-[12.5px] text-zinc-100"
                  >
                    <option value="destructive">Ask before destructive / send / buy / submit actions (Recommended)</option>
                    <option value="every_click">Ask approval before every click and keystroke</option>
                    <option value="auto">Auto-execute all actions (Expert)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                    Skydive Vision Model Override (Optional)
                  </label>
                  <input
                    type="text"
                    value={draft.skydive?.visionModel || ""}
                    onChange={(e) => updateNested("skydive", "visionModel", e.target.value)}
                    placeholder="Leave blank to use active composer model"
                    className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-2 font-mono text-[12px] text-zinc-100"
                  />
                </div>

                <label className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 cursor-pointer">
                  <div>
                    <div className="text-[13px] font-medium text-zinc-200">
                      Show On-Screen Pointer &amp; Annotations Overlay
                    </div>
                    <div className="text-[11.5px] text-zinc-500">
                      Projects Gizmo&apos;s gliding pointer, click ripples, and live captions over your desktop.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.skydive?.showOverlay !== false}
                    onChange={(e) => updateNested("skydive", "showOverlay", e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
              </div>
            )}

            {tab === "appearance" && (
              <div className="space-y-5">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-2">
                    Accent Color
                  </label>
                  <div className="grid grid-cols-4 gap-2.5">
                    {[
                      { id: "emerald", label: "Emerald", swatch: "#10b981" },
                      { id: "cyan", label: "Cyan", swatch: "#06b6d4" },
                      { id: "amber", label: "Amber", swatch: "#f59e0b" },
                      { id: "rose", label: "Rose", swatch: "#f43f5e" },
                    ].map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => updateNested("appearance", "accent", a.id)}
                        className={`flex items-center gap-2 rounded-xl border p-2.5 text-[12.5px] transition ${
                          draft.appearance?.accent === a.id
                            ? "border-white/30 bg-white/[0.08] text-white"
                            : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05]"
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full"
                          style={{ backgroundColor: a.swatch }}
                        />
                        <span>{a.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-2">
                    Mode Switch &amp; UI Animations
                  </label>
                  <select
                    value={draft.appearance?.motion || "full"}
                    onChange={(e) => updateNested("appearance", "motion", e.target.value)}
                    className="w-full rounded-lg border border-white/[0.09] bg-black/60 px-3 py-2 text-[12.5px] text-zinc-100"
                  >
                    <option value="full">Full Spring Animations (Recommended)</option>
                    <option value="reduced">Reduced Motion (Instant transitions)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-2">
                    Default Agent Typing Speed
                  </label>
                  <select
                    value={draft.agent?.speedMode || "fast"}
                    onChange={(e) => updateNested("agent", "speedMode", e.target.value)}
                    className="w-full rounded-lg border border-white/[0.09] bg-black/60 px-3 py-2 text-[12.5px] text-zinc-100"
                  >
                    <option value="fast">Fast Mode (Instant typing, no pauses)</option>
                    <option value="human">Human Mode (45–65 WPM with natural pauses)</option>
                  </select>
                </div>
              </div>
            )}

            {tab === "shortcuts" && (
              <div className="space-y-2 text-[12.5px]">
                {[
                  ["Ctrl + Shift + G", 'Wake "Hey Gizmo" Skydive from any app'],
                  ["Ctrl + N", "Start a new conversation thread"],
                  ["Ctrl + ,", "Open Settings"],
                  ["Ctrl + 1 / 2 / 3 / 4", "Switch between Code / Work / Agent / Skydive modes"],
                  ["Enter", "Send prompt (Shift+Enter for new line)"],
                  ["Escape", "Emergency Stop active Skydive desktop control"],
                ].map(([keys, desc]) => (
                  <div
                    key={keys}
                    className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5"
                  >
                    <span className="text-zinc-300">{desc}</span>
                    <kbd className="rounded border border-white/[0.12] bg-black/50 px-2 py-0.5 font-mono text-[11px] text-zinc-200">
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-white/[0.07] px-5 py-3 bg-[#0c0d11]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/[0.1] px-3.5 py-1.5 text-[12px] text-zinc-300 hover:bg-white/[0.06]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 rounded-lg accent-bg px-4 py-1.5 text-[12.5px] font-semibold text-zinc-950 hover:brightness-110"
          >
            <FloppyDisk size={14} weight="bold" />
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
