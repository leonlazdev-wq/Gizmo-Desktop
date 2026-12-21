import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  X,
  PlugsConnected,
  Cpu,
  Key,
  Crosshair,
  Palette,
  Keyboard,
  FloppyDisk,
  SignIn,
  SignOut,
  LockKey,
  Plus,
  Trash,
  CloudArrowUp,
} from "@phosphor-icons/react";

const TABS = [
  { id: "keys", label: "API Keys & Models", icon: Key },
  { id: "local", label: "Local Models", icon: Cpu },
  { id: "connections", label: "Gizmo Server", icon: PlugsConnected },
  { id: "skydive", label: "Skydive & Voice", icon: Crosshair },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
];

const API_PROVIDERS = [
  {
    id: "nvidia",
    secretKey: "nvidiaApiKey",
    label: "NVIDIA NIM (Free Tier)",
    placeholder: "nvapi-...",
    modelPlaceholder: "Optional extra NIM model ID...",
    hasBuiltInCatalog: true,
    hint: "Includes NVIDIA NIM Free Tier curated models (Llama 3.3, Nemotron Ultra, Qwen Coder, DeepSeek R1, Llama 3.2 90B Vision) automatically.",
  },
  {
    id: "openai",
    secretKey: "openaiApiKey",
    label: "OpenAI",
    placeholder: "sk-...",
    modelPlaceholder: "Enter exact Model ID (e.g. gpt-5.4, gpt-4.1, o4-mini)",
    hasBuiltInCatalog: false,
    hint: "Encrypted at rest. Add the exact OpenAI Model ID(s) you want to use below.",
  },
  {
    id: "anthropic",
    secretKey: "anthropicApiKey",
    label: "Anthropic Claude",
    placeholder: "sk-ant-...",
    modelPlaceholder: "Enter exact Model ID (e.g. claude-sonnet-4-20250514)",
    hasBuiltInCatalog: false,
    hint: "Encrypted at rest. Add the exact Anthropic Model ID(s) you want to use below.",
  },
  {
    id: "gemini",
    secretKey: "geminiApiKey",
    label: "Google Gemini",
    placeholder: "AIza...",
    modelPlaceholder: "Enter exact Model ID (e.g. gemini-2.5-pro, gemini-2.5-flash)",
    hasBuiltInCatalog: false,
    hint: "Encrypted at rest. Add the exact Gemini Model ID(s) you want to use below.",
  },
  {
    id: "openrouter",
    secretKey: "openrouterApiKey",
    label: "OpenRouter",
    placeholder: "sk-or-...",
    modelPlaceholder: "Enter exact Model ID (e.g. anthropic/claude-sonnet-4)",
    hasBuiltInCatalog: false,
    hint: "Encrypted at rest. Add the exact OpenRouter Model ID(s) you want to use below.",
  },
  {
    id: "custom",
    secretKey: "customOpenAiKey",
    label: "Custom OpenAI-Compatible Endpoint",
    placeholder: "Optional API key...",
    modelPlaceholder: "Enter exact Model ID served by this endpoint",
    hasBuiltInCatalog: false,
    needsUrl: true,
    hint: "Any OpenAI-compatible server (vLLM, Together, Groq, DeepSeek, etc.).",
  },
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
  const [tab, setTab] = useState("keys");
  const [draft, setDraft] = useState(() => ({
    ...structuredClone(settings),
    providerModels: {
      nvidia: [],
      openai: [],
      anthropic: [],
      gemini: [],
      openrouter: [],
      custom: [],
      ...(settings.providerModels || {}),
    },
  }));
  // Separate ephemeral input state for new API keys (never pre-populated with plaintext)
  const [newKeys, setNewKeys] = useState({});
  const [clearedKeys, setClearedKeys] = useState({});
  const [modelInputs, setModelInputs] = useState({});
  const [syncMsg, setSyncMsg] = useState("");
  const [loginUser, setLoginUser] = useState(settings.gizmoUsername || "");
  const [loginPass, setLoginPass] = useState("");
  const [loginMsg, setLoginMsg] = useState("");
  const [saving, setSaving] = useState(false);

  const updateField = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const updateNested = (section, key, value) =>
    setDraft((d) => ({ ...d, [section]: { ...(d[section] || {}), [key]: value } }));

  const addModelId = (providerId) => {
    const raw = String(modelInputs[providerId] || "").trim();
    if (!raw) return;
    setDraft((d) => {
      const existing = d.providerModels?.[providerId] || [];
      if (existing.includes(raw)) return d;
      return {
        ...d,
        providerModels: {
          ...(d.providerModels || {}),
          [providerId]: [...existing, raw],
        },
      };
    });
    setModelInputs((m) => ({ ...m, [providerId]: "" }));
  };

  const removeModelId = (providerId, modelId) => {
    setDraft((d) => ({
      ...d,
      providerModels: {
        ...(d.providerModels || {}),
        [providerId]: (d.providerModels?.[providerId] || []).filter((id) => id !== modelId),
      },
    }));
  };

  const buildSavePayload = () => {
    const payload = { ...draft };
    delete payload.secrets;
    for (const [k, val] of Object.entries(newKeys)) {
      if (String(val || "").trim()) payload[k] = String(val).trim();
    }
    for (const [k, isCleared] of Object.entries(clearedKeys)) {
      if (isCleared && !newKeys[k]) payload[k] = "__CLEAR__";
    }
    return payload;
  };

  const handleSave = async () => {
    setSaving(true);
    await onSave(buildSavePayload());
    await onRefreshModels?.();
    setSaving(false);
    onClose();
  };

  const handleSyncToWeb = async () => {
    setSyncMsg("Encrypting & syncing to Gizmo Web...");
    try {
      await onSave(buildSavePayload());
      const res = await window.gizmo?.syncKeysToGizmoWeb();
      setSyncMsg(
        res?.ok
          ? `Synced ${res.syncedProviders?.length || 0} encrypted key(s) & custom Model IDs to Gizmo Web.`
          : "Sync complete.",
      );
    } catch (err) {
      setSyncMsg(err.message || "Sync failed");
    }
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setLoginMsg("Signing in...");
    try {
      const res = await onLoginGizmo(draft.gizmoServerUrl, loginUser, loginPass);
      setLoginPass("");
      setDraft((d) => ({ ...d, gizmoUsername: res.username }));
      setLoginMsg(`Signed in as ${res.username} (token encrypted)`);
    } catch (err) {
      setLoginMsg(err.message || "Sign-in failed");
    }
  };

  const secrets = settings.secrets || {};

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
        className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#111318] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[14.5px] font-semibold text-zinc-100">Settings</h2>
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              <LockKey size={11} weight="fill" />
              Encrypted Key Vault
            </span>
          </div>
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

          {/* Right Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {/* API KEYS & EXPLICIT MODEL IDs */}
            {tab === "keys" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
                  <div>
                    <div className="text-[13px] font-semibold text-zinc-100">
                      Encrypted API Keys &amp; Explicit Model IDs
                    </div>
                    <p className="text-[11.5px] text-zinc-400 mt-0.5">
                      Keys are encrypted locally (OS Keyring / AES-256-GCM). Enter the exact Model ID(s) for each provider — NVIDIA NIM Free Tier comes pre-loaded.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSyncToWeb}
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.1]"
                  >
                    <CloudArrowUp size={14} className="accent-text" />
                    Sync to Gizmo Web
                  </button>
                </div>
                {syncMsg && (
                  <div className="text-[11.5px] font-mono text-emerald-300">{syncMsg}</div>
                )}

                {API_PROVIDERS.map((prov) => {
                  const sec = secrets[prov.secretKey] || {};
                  const isConnected = sec.configured && !clearedKeys[prov.secretKey];
                  const savedIds = draft.providerModels?.[prov.id] || [];
                  return (
                    <div
                      key={prov.id}
                      className="rounded-xl border border-white/[0.08] bg-[#0d0f14] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-semibold text-zinc-100">
                              {prov.label}
                            </span>
                            {prov.hasBuiltInCatalog && (
                              <span className="rounded accent-soft border px-1.5 py-0.5 font-mono text-[9.5px]">
                                Built-in Free Catalog
                              </span>
                            )}
                          </div>
                          <p className="text-[11.5px] text-zinc-500 mt-0.5">{prov.hint}</p>
                        </div>
                        {isConnected ? (
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10.5px] text-emerald-300">
                              {sec.masked} ({sec.backend})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setClearedKeys((c) => ({ ...c, [prov.secretKey]: true }));
                                setNewKeys((k) => ({ ...k, [prov.secretKey]: "" }));
                              }}
                              className="text-[11px] text-rose-400 hover:text-rose-300"
                            >
                              Disconnect
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono text-[10.5px] text-zinc-600">Not connected</span>
                        )}
                      </div>

                      {prov.needsUrl && (
                        <input
                          type="text"
                          value={draft.customOpenAiUrl || ""}
                          onChange={(e) => updateField("customOpenAiUrl", e.target.value)}
                          placeholder="Base URL (e.g. https://api.groq.com/openai)"
                          className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-1.5 font-mono text-[12px] text-zinc-100 focus:outline-none"
                        />
                      )}

                      <input
                        type="password"
                        value={newKeys[prov.secretKey] || ""}
                        onChange={(e) => {
                          setNewKeys((k) => ({ ...k, [prov.secretKey]: e.target.value }));
                          setClearedKeys((c) => ({ ...c, [prov.secretKey]: false }));
                        }}
                        placeholder={
                          isConnected
                            ? "Paste a new key to replace existing encrypted key..."
                            : prov.placeholder
                        }
                        className="w-full rounded-lg border border-white/[0.09] bg-black/40 px-3 py-1.5 font-mono text-[12px] text-zinc-100 placeholder:text-zinc-600 focus:border-white/[0.22] focus:outline-none"
                      />

                      {/* Explicit Model IDs */}
                      <div className="space-y-2 pt-1">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={modelInputs[prov.id] || ""}
                            onChange={(e) =>
                              setModelInputs((m) => ({ ...m, [prov.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addModelId(prov.id);
                              }
                            }}
                            placeholder={prov.modelPlaceholder}
                            className="flex-1 rounded-lg border border-white/[0.08] bg-black/30 px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => addModelId(prov.id)}
                            className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1.5 text-[11.5px] text-zinc-200 hover:bg-white/[0.1]"
                          >
                            <Plus size={12} />
                            Add Model ID
                          </button>
                        </div>

                        {savedIds.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {savedIds.map((mid) => (
                              <span
                                key={mid}
                                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-zinc-200"
                              >
                                {mid}
                                <button
                                  type="button"
                                  onClick={() => removeModelId(prov.id, mid)}
                                  className="text-zinc-500 hover:text-rose-400"
                                >
                                  <Trash size={11} />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* LOCAL MODELS */}
            {tab === "local" && (
              <div className="space-y-4">
                <div className="text-[12px] font-mono uppercase text-zinc-400">
                  Local Inference Servers (100% Offline Capable)
                </div>
                {[
                  { key: "ollamaUrl", label: "Ollama URL", status: modelStatus?.ollama },
                  { key: "llamaServerUrl", label: "llama.cpp Server URL", status: modelStatus?.llama },
                  { key: "lmStudioUrl", label: "LM Studio URL", status: modelStatus?.lmstudio },
                ].map((item) => (
                  <div key={item.key}>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[12.5px] text-zinc-300">{item.label}</label>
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
            )}

            {/* GIZMO SERVER */}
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
                    className="w-full rounded-lg border border-white/[0.1] bg-black/40 px-3 py-2 font-mono text-[12.5px] text-zinc-100 focus:outline-none"
                  />
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-semibold text-zinc-100">Gizmo Account</div>
                    {secrets.gizmoToken?.configured && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onLogoutGizmo();
                          setDraft((d) => ({ ...d, gizmoUsername: "" }));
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

            {/* SKYDIVE */}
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                      Action Approval Safety Policy
                    </label>
                    <select
                      value={draft.skydive?.approvalPolicy || "destructive"}
                      onChange={(e) => updateNested("skydive", "approvalPolicy", e.target.value)}
                      className="w-full rounded-lg border border-white/[0.09] bg-black/60 px-3 py-2 text-[12.5px] text-zinc-100"
                    >
                      <option value="destructive">Ask on destructive / send / buy / submit</option>
                      <option value="every_click">Ask before every action</option>
                      <option value="auto">Auto-execute all actions</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                      Skydive Typing Speed
                    </label>
                    <select
                      value={draft.skydive?.typingSpeed || "fast"}
                      onChange={(e) => updateNested("skydive", "typingSpeed", e.target.value)}
                      className="w-full rounded-lg border border-white/[0.09] bg-black/60 px-3 py-2 text-[12.5px] text-zinc-100"
                    >
                      <option value="fast">Fast (Instant lines, no pauses)</option>
                      <option value="human">Human (Natural speed &amp; pauses)</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 cursor-pointer">
                  <div>
                    <div className="text-[13px] font-medium text-zinc-200">
                      Auto-Minimize Gizmo While Acting
                    </div>
                    <div className="text-[11.5px] text-zinc-500">
                      Steps out of the way so Skydive sees and controls the browser or app behind Gizmo.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.skydive?.autoMinimize !== false}
                    onChange={(e) => updateNested("skydive", "autoMinimize", e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>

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

            {/* APPEARANCE */}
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
                        <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: a.swatch }} />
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
                    Codex Code Approval Mode
                  </label>
                  <select
                    value={draft.code?.approvalMode || "auto_edit"}
                    onChange={(e) => updateNested("code", "approvalMode", e.target.value)}
                    className="w-full rounded-lg border border-white/[0.09] bg-black/60 px-3 py-2 text-[12.5px] text-zinc-100"
                  >
                    <option value="suggest">Suggest (Ask before file edits &amp; shell commands)</option>
                    <option value="auto_edit">Auto Edit (Edit files automatically, ask before shell)</option>
                    <option value="full_auto">Full Auto (Edit files &amp; run commands autonomously)</option>
                  </select>
                </div>
              </div>
            )}

            {/* SHORTCUTS */}
            {tab === "shortcuts" && (
              <div className="space-y-2 text-[12.5px]">
                {[
                  ["Ctrl + K", "Open Instant Command Palette"],
                  ["Ctrl + Shift + G", 'Wake "Hey Gizmo" Skydive from any app'],
                  ["Ctrl + 1 / 2 / 3 / 4 / 5", "Switch Code / Work / Agent / Skydive / Gizmo Hub"],
                  ["Ctrl + N", "Start a new conversation thread"],
                  ["Ctrl + ,", "Open Settings"],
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
            {saving ? "Encrypting & Saving..." : "Save Settings"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
