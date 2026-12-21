import React, { useState, useEffect } from "react";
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
  ShieldCheck,
  UserCircle,
  MoonStars,
  Sun,
  Desktop,
  Code,
} from "@phosphor-icons/react";

const TABS = [
  { id: "keys", label: "API Keys & Models", icon: Key },
  { id: "local", label: "Local Models", icon: Cpu },
  { id: "connections", label: "Gizmo Server", icon: PlugsConnected },
  { id: "code", label: "Code Mode", icon: Code },
  { id: "skydive", label: "Skydive & Voice", icon: Crosshair },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
];

const THEMES = [
  {
    id: "gizmo",
    label: "Gizmo Slate",
    desc: "Signature cool dark slate",
    bg: "#0d0f12",
    surface: "#181c23",
    icon: Desktop,
  },
  {
    id: "obsidian",
    label: "Obsidian",
    desc: "Deep neutral charcoal",
    bg: "#09090b",
    surface: "#17191f",
    icon: MoonStars,
  },
  {
    id: "light",
    label: "Daylight Light",
    desc: "Crisp bright workspace",
    bg: "#f6f8fb",
    surface: "#ffffff",
    icon: Sun,
  },
];

const ACCENTS = [
  { id: "cyan", label: "Gizmo Cyan", swatch: "#06b6d4" },
  { id: "emerald", label: "Emerald", swatch: "#10b981" },
  { id: "amber", label: "Amber", swatch: "#f59e0b" },
  { id: "rose", label: "Rose", swatch: "#f43f5e" },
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
    appearance: {
      theme: "gizmo",
      accent: "cyan",
      motion: "full",
      ...(settings.appearance || {}),
    },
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
  const [newKeys, setNewKeys] = useState({});
  const [clearedKeys, setClearedKeys] = useState({});
  const [modelInputs, setModelInputs] = useState({});
  const [syncMsg, setSyncMsg] = useState("");
  const [loginUser, setLoginUser] = useState(settings.gizmoUsername || "");
  const [loginPass, setLoginPass] = useState("");
  const [loginMsg, setLoginMsg] = useState("");
  const [saving, setSaving] = useState(false);

  // Live preview theme & accent while editing, restoring saved values if cancelled
  useEffect(() => {
    const previewTheme = draft.appearance?.theme || "gizmo";
    const previewAccent = draft.appearance?.accent || "cyan";
    document.documentElement.setAttribute("data-theme", previewTheme);
    document.documentElement.setAttribute("data-accent", previewAccent);
  }, [draft.appearance?.theme, draft.appearance?.accent]);

  useEffect(() => {
    return () => {
      document.documentElement.setAttribute(
        "data-theme",
        settings?.appearance?.theme || "gizmo",
      );
      document.documentElement.setAttribute(
        "data-accent",
        settings?.appearance?.accent || "cyan",
      );
    };
  }, [settings?.appearance?.theme, settings?.appearance?.accent]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
    const budget = Number(payload.code?.contextBudgetChars);
    payload.code = {
      ...payload.code,
      contextBudgetChars: Number.isFinite(budget) && budget > 0
        ? Math.min(240000, Math.max(24000, Math.floor(budget))) : 72000,
    };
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
      setDraft((d) => ({
        ...d,
        gizmoUsername: res?.username || loginUser,
        gizmoRole: res?.role || d.gizmoRole || "user",
      }));
      setLoginMsg(
        `Signed in as ${res?.username || loginUser} (${res?.role || "user"})`,
      );
    } catch (err) {
      setLoginMsg(err.message || "Sign-in failed");
    }
  };

  const secrets = settings.secrets || {};
  const activeRole = String(draft.gizmoRole || settings.gizmoRole || "").toLowerCase();
  const isAdmin = activeRole === "admin";

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
        className="gizmo-popover flex h-[84vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <h2
              className="text-[14.5px] font-semibold tracking-tight"
              style={{ color: "var(--text-main)" }}
            >
              Settings
            </h2>
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
              <LockKey size={11} weight="fill" />
              Encrypted Vault
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="gizmo-btn rounded-lg p-1.5"
            style={{ color: "var(--text-muted)" }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Tab Rail */}
          <nav
            className="w-52 shrink-0 border-r p-2.5 space-y-1"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--bg-secondary)",
            }}
          >
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className="gizmo-btn flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] font-medium"
                  style={{
                    backgroundColor: active ? "var(--surface-active)" : "transparent",
                    color: active ? "var(--text-main)" : "var(--text-muted)",
                  }}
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
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-subtle)",
                  }}
                >
                  <div>
                    <div
                      className="text-[13px] font-semibold"
                      style={{ color: "var(--text-main)" }}
                    >
                      Encrypted API Keys &amp; Explicit Model IDs
                    </div>
                    <p
                      className="text-[11.5px] mt-0.5"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Keys are encrypted locally (OS Keyring / AES-256-GCM). NVIDIA NIM Free Tier comes pre-loaded.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSyncToWeb}
                    className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-medium"
                    style={{
                      borderColor: "var(--border-strong)",
                      backgroundColor: "var(--surface-subtle)",
                      color: "var(--text-main)",
                    }}
                  >
                    <CloudArrowUp size={14} className="accent-text" />
                    Sync to Gizmo Web
                  </button>
                </div>
                {syncMsg && (
                  <div className="text-[11.5px] font-mono text-emerald-400">{syncMsg}</div>
                )}

                {API_PROVIDERS.map((prov) => {
                  const sec = secrets[prov.secretKey] || {};
                  const isConnected = sec.configured && !clearedKeys[prov.secretKey];
                  const savedIds = draft.providerModels?.[prov.id] || [];
                  return (
                    <div
                      key={prov.id}
                      className="rounded-xl border p-4 space-y-3"
                      style={{
                        borderColor: "var(--border-subtle)",
                        backgroundColor: "var(--bg-secondary)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className="text-[13px] font-semibold"
                              style={{ color: "var(--text-main)" }}
                            >
                              {prov.label}
                            </span>
                            {prov.hasBuiltInCatalog && (
                              <span className="rounded accent-soft border px-1.5 py-0.5 font-mono text-[9.5px]">
                                Built-in Free Catalog
                              </span>
                            )}
                          </div>
                          <p
                            className="text-[11.5px] mt-0.5"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {prov.hint}
                          </p>
                        </div>
                        {isConnected ? (
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10.5px] text-emerald-400">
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
                          <span
                            className="font-mono text-[10.5px]"
                            style={{ color: "var(--text-faint)" }}
                          >
                            Not connected
                          </span>
                        )}
                      </div>

                      {prov.needsUrl && (
                        <input
                          type="text"
                          value={draft.customOpenAiUrl || ""}
                          onChange={(e) => updateField("customOpenAiUrl", e.target.value)}
                          placeholder="Base URL (e.g. https://api.groq.com/openai)"
                          className="gizmo-input w-full rounded-lg px-3 py-1.5 font-mono text-[12px]"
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
                        className="gizmo-input w-full rounded-lg px-3 py-1.5 font-mono text-[12px]"
                      />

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
                            className="gizmo-input flex-1 rounded-lg px-2.5 py-1.5 font-mono text-[11.5px]"
                          />
                          <button
                            type="button"
                            onClick={() => addModelId(prov.id)}
                            className="gizmo-btn flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px]"
                            style={{
                              borderColor: "var(--border-subtle)",
                              backgroundColor: "var(--surface-subtle)",
                              color: "var(--text-secondary)",
                            }}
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
                                className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                                style={{
                                  borderColor: "var(--border-subtle)",
                                  backgroundColor: "var(--surface-subtle)",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                {mid}
                                <button
                                  type="button"
                                  onClick={() => removeModelId(prov.id, mid)}
                                  className="hover:text-rose-400"
                                  style={{ color: "var(--text-faint)" }}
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
                <div
                  className="text-[11px] font-mono uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Local Inference Servers (Offline Capable)
                </div>
                {[
                  { key: "ollamaUrl", label: "Ollama URL", status: modelStatus?.ollama },
                  { key: "llamaServerUrl", label: "llama.cpp Server URL", status: modelStatus?.llama },
                  { key: "lmStudioUrl", label: "LM Studio URL", status: modelStatus?.lmstudio },
                ].map((item) => (
                  <div key={item.key}>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        className="text-[12.5px]"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {item.label}
                      </label>
                      <span
                        className={`font-mono text-[10.5px] ${
                          item.status?.online ? "text-emerald-400" : "text-slate-500"
                        }`}
                      >
                        {item.status?.online ? `Online (${item.status.detail})` : "Not detected"}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={draft[item.key] || ""}
                      onChange={(e) => updateField(item.key, e.target.value)}
                      className="gizmo-input w-full rounded-lg px-3 py-2 font-mono text-[12px]"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* GIZMO SERVER */}
            {tab === "connections" && (
              <div className="space-y-5">
                <div>
                  <label
                    className="block text-[11px] font-mono uppercase tracking-wider mb-1.5"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Gizmo Server URL
                  </label>
                  <input
                    type="text"
                    value={draft.gizmoServerUrl || ""}
                    onChange={(e) => updateField("gizmoServerUrl", e.target.value)}
                    placeholder="http://127.0.0.1:7861 or https://gizmo-ai.com"
                    className="gizmo-input w-full rounded-lg px-3 py-2 font-mono text-[12.5px]"
                  />
                </div>

                <div
                  className="rounded-xl border p-4 space-y-3"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-[13px] font-semibold"
                        style={{ color: "var(--text-main)" }}
                      >
                        Gizmo Account
                      </span>
                      {secrets.gizmoToken?.configured && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                            isAdmin
                              ? "accent-soft"
                              : "border-slate-500/30 bg-slate-500/10 text-slate-400"
                          }`}
                        >
                          {isAdmin ? <ShieldCheck size={11} weight="fill" /> : <UserCircle size={11} />}
                          {isAdmin ? "Admin" : "User"}
                        </span>
                      )}
                    </div>
                    {secrets.gizmoToken?.configured && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onLogoutGizmo();
                          setDraft((d) => ({ ...d, gizmoUsername: "", gizmoRole: "" }));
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
                      className="gizmo-input rounded-lg px-3 py-2 text-[12.5px]"
                    />
                    <input
                      type="password"
                      value={loginPass}
                      onChange={(e) => setLoginPass(e.target.value)}
                      placeholder="Password"
                      className="gizmo-input rounded-lg px-3 py-2 text-[12.5px]"
                    />
                    <div className="sm:col-span-2 flex items-center justify-between gap-2">
                      <span
                        className="text-[11.5px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {loginMsg}
                      </span>
                      <button
                        type="submit"
                        className="gizmo-btn flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-[12px] font-medium"
                        style={{
                          borderColor: "var(--border-strong)",
                          backgroundColor: "var(--surface-active)",
                          color: "var(--text-main)",
                        }}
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
                    <label
                      className="block text-[11px] font-mono uppercase mb-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Wake Phrase
                    </label>
                    <input
                      type="text"
                      value={draft.skydive?.wakeWord || "hey gizmo"}
                      onChange={(e) => updateNested("skydive", "wakeWord", e.target.value)}
                      className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[11px] font-mono uppercase mb-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Global Activation Hotkey
                    </label>
                    <input
                      type="text"
                      value={draft.skydive?.hotkey || "CommandOrControl+Shift+G"}
                      onChange={(e) => updateNested("skydive", "hotkey", e.target.value)}
                      className="gizmo-input w-full rounded-lg px-3 py-2 font-mono text-[12px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      className="block text-[11px] font-mono uppercase mb-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Action Approval Safety Policy
                    </label>
                    <select
                      value={draft.skydive?.approvalPolicy || "destructive"}
                      onChange={(e) => updateNested("skydive", "approvalPolicy", e.target.value)}
                      className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]"
                    >
                      <option value="destructive">Ask on destructive / send / buy / submit</option>
                      <option value="every_click">Ask before every action</option>
                      <option value="auto">Auto-execute all actions</option>
                    </select>
                  </div>
                  <div>
                    <label
                      className="block text-[11px] font-mono uppercase mb-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Skydive Typing Speed
                    </label>
                    <select
                      value={draft.skydive?.typingSpeed || "fast"}
                      onChange={(e) => updateNested("skydive", "typingSpeed", e.target.value)}
                      className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]"
                    >
                      <option value="fast">Fast (Instant lines, no pauses)</option>
                      <option value="human">Human (Natural speed &amp; pauses)</option>
                    </select>
                  </div>
                </div>

                <label
                  className="flex items-center justify-between rounded-xl border px-4 py-3 cursor-pointer"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-subtle)",
                  }}
                >
                  <div>
                    <div
                      className="text-[13px] font-medium"
                      style={{ color: "var(--text-main)" }}
                    >
                      Auto-Minimize Gizmo While Acting
                    </div>
                    <div
                      className="text-[11.5px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Steps out of the way so Skydive sees and controls the browser or app behind Gizmo.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.skydive?.autoMinimize !== false}
                    onChange={(e) => updateNested("skydive", "autoMinimize", e.target.checked)}
                    className="h-4 w-4 accent-cyan-500"
                  />
                </label>

                <label
                  className="flex items-center justify-between rounded-xl border px-4 py-3 cursor-pointer"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-subtle)",
                  }}
                >
                  <div>
                    <div
                      className="text-[13px] font-medium"
                      style={{ color: "var(--text-main)" }}
                    >
                      Show On-Screen Pointer &amp; Annotations Overlay
                    </div>
                    <div
                      className="text-[11.5px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Projects Gizmo&apos;s gliding pointer, click ripples, and live captions over your desktop.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.skydive?.showOverlay !== false}
                    onChange={(e) => updateNested("skydive", "showOverlay", e.target.checked)}
                    className="h-4 w-4 accent-cyan-500"
                  />
                </label>
              </div>
            )}

            {/* APPEARANCE (Theme + Accent + Motion + Approval) */}
            {tab === "appearance" && (
              <div className="space-y-6">
                {/* Theme Selector */}
                <div>
                  <label
                    className="block text-[11px] font-mono uppercase tracking-wider mb-2"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Theme
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {THEMES.map((t) => {
                      const Icon = t.icon;
                      const active = (draft.appearance?.theme || "gizmo") === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => updateNested("appearance", "theme", t.id)}
                          className={`gizmo-btn flex flex-col items-start gap-2 rounded-xl border p-3 text-left ${
                            active ? "accent-soft" : ""
                          }`}
                          style={
                            active
                              ? undefined
                              : {
                                  borderColor: "var(--border-subtle)",
                                  backgroundColor: "var(--surface-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          <div className="flex w-full items-center justify-between">
                            <span className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                              <Icon size={14} weight={active ? "duotone" : "regular"} />
                              {t.label}
                            </span>
                            <span
                              className="flex h-4 w-7 overflow-hidden rounded border border-white/15"
                              style={{ backgroundColor: t.bg }}
                            >
                              <span
                                className="h-full w-1/2"
                                style={{ backgroundColor: t.surface }}
                              />
                            </span>
                          </div>
                          <span
                            className="text-[11px]"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {t.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Accent Selector */}
                <div>
                  <label
                    className="block text-[11px] font-mono uppercase tracking-wider mb-2"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Accent Color
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {ACCENTS.map((a) => {
                      const active = (draft.appearance?.accent || "cyan") === a.id;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => updateNested("appearance", "accent", a.id)}
                          className={`gizmo-btn flex items-center gap-2 rounded-xl border p-2.5 text-[12.5px] font-medium ${
                            active ? "accent-soft" : ""
                          }`}
                          style={
                            active
                              ? undefined
                              : {
                                  borderColor: "var(--border-subtle)",
                                  backgroundColor: "var(--surface-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full"
                            style={{ backgroundColor: a.swatch }}
                          />
                          <span className="truncate">{a.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Motion */}
                <div>
                  <label
                    className="block text-[11px] font-mono uppercase tracking-wider mb-2"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Mode Switch &amp; UI Animations
                  </label>
                  <select
                    value={draft.appearance?.motion || "full"}
                    onChange={(e) => updateNested("appearance", "motion", e.target.value)}
                    className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]"
                  >
                    <option value="full">Full Spring Animations (Recommended)</option>
                    <option value="reduced">Reduced Motion (Instant transitions)</option>
                  </select>
                </div>

              </div>
            )}

            {tab === "code" && (
              <div className="space-y-5">
                {/* Code Approval Mode */}
                <div>
                  <label
                    className="block text-[11px] font-mono uppercase tracking-wider mb-2"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Code Approval Mode
                  </label>
                  <select
                    value={draft.code?.approvalMode || "auto_edit"}
                    onChange={(e) => updateNested("code", "approvalMode", e.target.value)}
                    className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]"
                  >
                    <option value="suggest">Suggest (Ask before file edits &amp; shell commands)</option>
                    <option value="auto_edit">Auto Edit (Edit files automatically, ask before shell)</option>
                    <option value="full_auto">Full Auto (Edit files &amp; run commands autonomously)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="context-budget" className="block text-[11px] font-mono uppercase tracking-wider mb-2"
                    style={{ color: "var(--text-muted)" }}>
                    Conversation budget in characters
                  </label>
                  <input id="context-budget" type="number" min="24000" max="240000" step="1000"
                    value={draft.code?.contextBudgetChars ?? 72000}
                    onChange={(e) => updateNested("code", "contextBudgetChars", e.target.value)}
                    className="gizmo-input w-full rounded-lg px-3 py-2 text-[12.5px]" />
                  <p className="mt-2 text-[12px]" style={{ color: "var(--text-muted)" }}>
                    Lower this for smaller model contexts. The current task and system instructions are always retained.
                  </p>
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
                    className="flex items-center justify-between rounded-lg border px-3.5 py-2.5"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--surface-subtle)",
                    }}
                  >
                    <span style={{ color: "var(--text-secondary)" }}>{desc}</span>
                    <kbd
                      className="rounded border px-2 py-0.5 font-mono text-[11px]"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-input)",
                        color: "var(--text-main)",
                      }}
                    >
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-secondary)",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="gizmo-btn rounded-lg border px-3.5 py-1.5 text-[12px]"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="gizmo-btn flex items-center gap-1.5 rounded-lg accent-bg px-4 py-1.5 text-[12.5px] font-semibold hover:brightness-110 disabled:opacity-50"
          >
            <FloppyDisk size={14} weight="bold" />
            {saving ? "Encrypting & Saving..." : "Save Settings"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
