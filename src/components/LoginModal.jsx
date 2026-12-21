import React, { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import {
  X,
  SignIn,
  SignOut,
  ShieldCheck,
  UserCircle,
  LockKey,
  Eye,
  EyeSlash,
  CheckCircle,
  WarningCircle,
  CircleNotch,
  ArrowsClockwise,
  Globe,
  Cpu,
  Key,
} from "@phosphor-icons/react";

export default function LoginModal({
  settings,
  authState,
  onLogin,
  onLogout,
  onRefreshAuth,
  onClose,
}) {
  const isSignedIn = Boolean(
    authState?.authenticated ?? settings?.secrets?.gizmoToken?.configured,
  );
  const currentUsername = authState?.username || settings?.gizmoUsername || "";
  const currentRole = String(authState?.role || settings?.gizmoRole || "").toLowerCase();
  const isAdmin = currentRole === "admin";
  const serverOnline = authState?.serverOnline;

  const [serverUrl, setServerUrl] = useState(
    settings?.gizmoServerUrl || "http://127.0.0.1:7861",
  );
  const [username, setUsername] = useState(currentUsername || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const userInputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!isSignedIn) {
      setTimeout(() => userInputRef.current?.focus(), 40);
    }
  }, [isSignedIn]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    const cleanUrl = serverUrl.trim();
    const cleanUser = username.trim();
    if (!cleanUrl) {
      setError("Enter your Gizmo Server URL.");
      return;
    }
    if (!cleanUser || !password) {
      setError("Enter both username and password.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await onLogin(cleanUrl, cleanUser, password);
      setPassword("");
      const roleLabel =
        String(res?.role || "").toLowerCase() === "admin" ? "Admin" : "User";
      setNotice(`Signed in as ${res?.username || cleanUser} (${roleLabel}).`);
    } catch (err) {
      setError(err?.message || "Sign-in failed. Check server URL and credentials.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      await onLogout();
      setNotice("Signed out. Gizmo Server models are now locked.");
    } catch (err) {
      setError(err?.message || "Failed to sign out.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySession = async () => {
    if (!onRefreshAuth) return;
    setError("");
    setNotice("");
    setChecking(true);
    try {
      const res = await onRefreshAuth();
      if (res?.authenticated) {
        setNotice(`Session verified (${res.username} · ${res.role || "user"}).`);
      } else {
        setError(
          res?.serverOnline === false
            ? "Gizmo Server is currently unreachable."
            : "Session expired. Sign in again.",
        );
      }
    } catch (err) {
      setError(err?.message || "Could not verify session.");
    } finally {
      setChecking(false);
    }
  };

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
        exit={{ opacity: 0, scale: 0.96, y: 4 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
        className="gizmo-popover w-full max-w-md overflow-hidden rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: "var(--bg-primary)",
                borderColor: "var(--accent-border)",
              }}
            >
              <svg viewBox="0 0 32 32" className="h-4 w-4">
                <path d="M7 25L16 6L25 25L16 20.5Z" fill="var(--accent)" />
                <circle cx="16" cy="16.2" r="2.2" fill="var(--bg-primary)" />
              </svg>
            </div>
            <div>
              <h2
                className="text-[14px] font-semibold tracking-tight"
                style={{ color: "var(--text-main)" }}
              >
                {isSignedIn ? "Gizmo Account" : "Sign in to Gizmo"}
              </h2>
              <p className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                {isSignedIn
                  ? "Role-based model access & encrypted token"
                  : "Unlock your Gizmo Server & account models"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="gizmo-btn rounded-lg p-1.5"
            style={{ color: "var(--text-muted)" }}
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {isSignedIn ? (
            <>
              {/* Active Account Card */}
              <div
                className="rounded-xl border p-4 space-y-3"
                style={{
                  backgroundColor: "var(--surface-subtle)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border font-semibold text-[14px]"
                      style={{
                        backgroundColor: "var(--accent-soft)",
                        borderColor: "var(--accent-border)",
                        color: "var(--accent-hover)",
                      }}
                    >
                      {(currentUsername || "G").slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="truncate text-[14px] font-semibold"
                          style={{ color: "var(--text-main)" }}
                        >
                          {currentUsername || "Signed In"}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${
                            isAdmin
                              ? "accent-soft"
                              : "border-slate-500/30 bg-slate-500/10 text-slate-300"
                          }`}
                        >
                          {isAdmin ? (
                            <ShieldCheck size={11} weight="fill" />
                          ) : (
                            <UserCircle size={11} weight="duotone" />
                          )}
                          {isAdmin ? "Admin" : "User"}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 flex items-center gap-1.5 truncate font-mono text-[11px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <Globe size={11} className="shrink-0" />
                        <span className="truncate">
                          {settings?.gizmoServerUrl || "http://127.0.0.1:7861"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                      serverOnline === false
                        ? "bg-amber-500/15 text-amber-300"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {serverOnline === false ? "Offline" : "Connected"}
                  </span>
                </div>

                {/* Role Capabilities */}
                <div
                  className="border-t pt-3 space-y-1.5 text-[12px]"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div
                    className="font-mono text-[10px] uppercase tracking-wider"
                    style={{ color: "var(--text-faint)" }}
                  >
                    Unlocked Model Access
                  </div>
                  {isAdmin ? (
                    <ul className="space-y-1.5" style={{ color: "var(--text-secondary)" }}>
                      <li className="flex items-center gap-2">
                        <Cpu size={13} className="accent-text shrink-0" />
                        <span>Home PC Models (Qwen GGUF &amp; Muse Spark)</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Key size={13} className="accent-text shrink-0" />
                        <span>NVIDIA NIM Free Tier + Account Cloud &amp; Local Runtimes</span>
                      </li>
                    </ul>
                  ) : (
                    <ul className="space-y-1.5" style={{ color: "var(--text-secondary)" }}>
                      <li className="flex items-center gap-2">
                        <Key size={13} className="accent-text shrink-0" />
                        <span>NVIDIA NIM Free Tier &amp; your own connected API keys</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Cpu size={13} className="accent-text shrink-0" />
                        <span>Local models running on your PC (Ollama / llama.cpp / LM Studio)</span>
                      </li>
                    </ul>
                  )}
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
                  <WarningCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {notice && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-300">
                  <CheckCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleVerifySession}
                  disabled={checking || submitting}
                  className="gizmo-btn flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-medium"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <ArrowsClockwise
                    size={13}
                    className={checking ? "animate-spin" : ""}
                  />
                  <span>Verify Session</span>
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={submitting}
                  className="gizmo-btn flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-[12px] font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  <SignOut size={14} />
                  <span>{submitting ? "Signing out..." : "Sign Out"}</span>
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  className="block text-[11px] font-mono uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Gizmo Server URL
                </label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="http://127.0.0.1:7861 or https://gizmo-ai.com"
                  className="gizmo-input w-full rounded-xl px-3 py-2 font-mono text-[12.5px]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  className="block text-[11px] font-mono uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Username
                </label>
                <input
                  ref={userInputRef}
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your Gizmo username"
                  autoComplete="username"
                  className="gizmo-input w-full rounded-xl px-3 py-2 text-[13px]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  className="block text-[11px] font-mono uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    autoComplete="current-password"
                    className="gizmo-input w-full rounded-xl px-3 py-2 pr-9 text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1"
                    style={{ color: "var(--text-muted)" }}
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeSlash size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div
                className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[11.5px] leading-relaxed"
                style={{
                  backgroundColor: "var(--surface-subtle)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <LockKey size={14} weight="duotone" className="accent-text shrink-0 mt-0.5" />
                <span>
                  Token is encrypted in your OS keyring. <strong>Admin</strong> unlocks Home PC
                  Qwen &amp; Muse models; <strong>User</strong> unlocks NVIDIA NIM Free Tier &amp;
                  account API keys.
                </span>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
                  <WarningCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {notice && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-300">
                  <CheckCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="gizmo-btn rounded-xl border px-3.5 py-2 text-[12.5px]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="gizmo-btn flex items-center gap-1.5 rounded-xl accent-bg px-4 py-2 text-[12.5px] font-semibold hover:brightness-110 disabled:opacity-50"
                >
                  {submitting ? (
                    <CircleNotch size={14} className="animate-spin" />
                  ) : (
                    <SignIn size={14} weight="bold" />
                  )}
                  <span>{submitting ? "Signing in..." : "Sign In"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </motion.div>
    </div>
  );
}
