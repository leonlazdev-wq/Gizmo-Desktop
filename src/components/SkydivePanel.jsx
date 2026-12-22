import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Crosshair,
  Microphone,
  Play,
  Stop,
  Camera,
  ShieldCheck,
  Check,
  X,
  Eye,
  CursorClick,
  Compass,
  Flask,
} from "@phosphor-icons/react";

const EXEC_MODES = [
  { id: "act", label: "Act", desc: "Clicks, types & controls apps", icon: CursorClick },
  { id: "guide", label: "Guide", desc: "Points & highlights on screen", icon: Compass },
  { id: "dry_run", label: "Dry Run", desc: "Plans & previews only", icon: Flask },
];

export default function SkydivePanel({
  settings,
  onSaveSettings,
  wakeListening,
  wakeAwake,
  wakeError,
  onOpenHud,
  lastTranscript,
  audioLevel,
  onToggleWake,
  skydiveState,
  onStartSkydive,
  onStopSkydive,
  onApproveAction,
  onToggleReplyWatch,
}) {
  const [goal, setGoal] = useState("");
  const [execMode, setExecMode] = useState(settings?.skydive?.executionMode || "act");
  const [typingSpeed, setTypingSpeed] = useState(settings?.skydive?.typingSpeed || "fast");
  const [caps, setCaps] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState("");
  const [startup, setStartup] = useState(null);
  const [speechInstalled, setSpeechInstalled] = useState(null);
  const localSpeechAvailable = window.gizmo?.platform === "linux";

  const activeRouteLabel = `${settings?.activeProvider || "gizmo"} · ${
    settings?.skydive?.visionModel || settings?.activeModel || "auto"
  }`;

  const QUICK_PRESETS = [
    "Open my browser, go to GitHub, and show my latest repos",
    "Click the open document/editor and write a clear 3-paragraph summary",
    "Point to where the settings button is on my current screen",
  ];

  useEffect(() => {
    window.gizmo?.skydiveCapabilities().then(setCaps).catch(() => {});
  }, []);

  useEffect(() => {
    window.gizmo?.skydiveStartupStatus?.().then(setStartup).catch(() => {});
  }, [settings?.skydive?.hotkey]);

  useEffect(() => {
    window.gizmo?.skydiveVoiceInstalled?.().then((result) => setSpeechInstalled(Boolean(result?.installed))).catch(() => setSpeechInstalled(false));
  }, []);

  useEffect(() => {
    if (skydiveState?.latestScreenshot) {
      setPreviewUrl(skydiveState.latestScreenshot);
    }
  }, [skydiveState?.latestScreenshot]);

  const handleCapture = async () => {
    if (!window.gizmo || capturing) return;
    setCapturing(true);
    setCaptureError("");
    try {
      const res = await window.gizmo.skydiveScreenshot();
      if (res?.ok && res.dataUrl) setPreviewUrl(res.dataUrl);
      else setCaptureError(res?.error || "Screen capture did not return an image.");
    } catch (error) {
      setCaptureError(error?.message || "Could not capture the screen.");
    } finally {
      setCapturing(false);
    }
  };

  const handleSelectMode = (id) => {
    setExecMode(id);
    onSaveSettings?.({ skydive: { executionMode: id } });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!goal.trim()) return;
    onStartSkydive(goal.trim(), execMode, typingSpeed);
  };

  return (
    <div className="flex flex-1 flex-col overflow-y-auto p-6">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        {/* Hero Control Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04]">
              <Crosshair size={22} weight="duotone" className="accent-text" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
                  Gizmo Skydive
                </h1>
                <span className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-mono text-[10.5px] text-zinc-300">
                  Powered by OpenSky Engine
                </span>
              </div>
              <p className="text-[12.5px] text-zinc-400">
                Say <span className="font-mono text-zinc-200">&ldquo;Hey Gizmo&rdquo;</span> or type below — {localSpeechAvailable ? "local Whisper Turbo automatically detects language, including English and Swedish" : "system speech recognition listens"} while Skydive controls your apps.
              </p>
            </div>
          </div>

          {caps && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300">
                Model: <span className="accent-text">{activeRouteLabel}</span>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-1.5 font-mono text-[11px] text-zinc-400">
                {caps.sessionType} ·{" "}
                <span className={caps.driverReady ? "text-emerald-400" : "text-amber-400"}>
                  {caps.driverReady ? "Driver Ready" : "Check Permissions"}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-zinc-200">{localSpeechAvailable ? "On-device multilingual speech" : "System speech recognition"}</div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              {!localSpeechAvailable
                ? "Using the operating system speech service for voice commands."
                : speechInstalled === null
                ? "Checking the local model and Vulkan runtime…"
                : speechInstalled
                  ? "Whisper Large-v3 Turbo Q5 · multilingual auto-detection · local Vulkan GPU"
                  : "Install the local model once to enable multilingual GPU transcription."}
            </div>
            {localSpeechAvailable && speechInstalled === false && (
              <code className="mt-1 block text-[10px] text-cyan-300">bash scripts/install-skydive-speech.sh</code>
            )}
          </div>
          <button
            type="button"
            onClick={() => onToggleReplyWatch?.(!skydiveState?.replyWatchActive)}
            className={`gizmo-btn flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] ${skydiveState?.replyWatchActive ? "border-cyan-400/40 bg-cyan-400/10 text-cyan-200" : "border-white/10 bg-white/[0.035] text-zinc-300"}`}
            title="Watch for newly received messages and suggest three replies"
          >
            <Eye size={13} weight={skydiveState?.replyWatchActive ? "fill" : "regular"} />
            {skydiveState?.replyWatchActive ? "Watching screen" : "Watch for replies"}
          </button>
        </div>
        {skydiveState?.replyWatchMessage && (
          <p role="status" className="-mt-3 text-[11.5px] text-amber-300">{skydiveState.replyWatchMessage}</p>
        )}

        {skydiveState?.replySuggestions?.length > 0 && (
          <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/[0.035] p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-cyan-300">New message on screen</div>
            <p className="mt-1 text-[11px] text-zinc-400">{skydiveState.replyMessage}</p>
            <ol className="mt-2 space-y-1.5">
              {skydiveState.replySuggestions.map((reply, index) => (
                <li key={`${index}-${reply}`} className="flex gap-2 text-[11.5px] text-zinc-200">
                  <span className="shrink-0 font-mono text-cyan-300">{index + 1}.</span>
                  <span>{reply}</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-[10.5px] text-zinc-500">Focus the reply field in the other app, then say “type option two” or “send option two” to Skydive.</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.09] p-3">
          <div className="text-[12px] text-zinc-400">
            {startup?.registered
              ? `Shortcut requested: ${startup.active}`
              : startup?.error || "Open the command bar to type a Skydive task."}
            {startup?.error && startup.active && <div>Previous shortcut still active: {startup.active}</div>}
          </div>
          <button type="button" onClick={onOpenHud}
            className="gizmo-btn accent-soft rounded-lg border px-3 py-1.5 text-[12px]">
            Open command bar
          </button>
        </div>

        {/* Pending Approval Banner */}
        <AnimatePresence>
          {skydiveState?.pendingApproval && (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8 }}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4"
            >
              <div className="flex items-start gap-3">
                <ShieldCheck size={22} weight="duotone" className="text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13.5px] font-semibold text-amber-100">
                    Approval Required Before Executing
                  </div>
                  <div className="text-[12.5px] text-amber-200/80">
                    {skydiveState.pendingApproval.step.action} —{" "}
                    {skydiveState.pendingApproval.step.caption ||
                      skydiveState.pendingApproval.step.text}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onApproveAction(false)}
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.14] bg-black/30 px-3 py-1.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.08]"
                >
                  <X size={14} />
                  Deny
                </button>
                <button
                  type="button"
                  onClick={() => onApproveAction(true)}
                  className="flex items-center gap-1.5 rounded-lg accent-bg px-3.5 py-1.5 text-[12px] font-semibold text-zinc-950 hover:brightness-110"
                >
                  <Check size={14} weight="bold" />
                  Allow Action
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Voice + Command + Mode */}
          <div className="lg:col-span-5 space-y-4">
            {/* Hey Gizmo Voice Card */}
            <div className="rounded-2xl border border-white/[0.09] bg-[#121318] p-5 flex flex-col items-center text-center">
              <button
                type="button"
                onClick={onToggleWake}
                className={`relative flex h-20 w-20 items-center justify-center rounded-full border transition active:scale-95 ${
                  wakeListening
                    ? "accent-soft shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
                    : "border-white/[0.12] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
                }`}
              >
                {wakeListening && (
                  <motion.span
                    animate={{ scale: [1, 1.25 + audioLevel * 0.4, 1], opacity: [0.45, 0.12, 0.45] }}
                    transition={{ repeat: Infinity, duration: 1.6, ease: "easeInOut" }}
                    className="absolute inset-0 rounded-full border-2"
                    style={{ borderColor: "var(--accent)" }}
                  />
                )}
                <Microphone size={28} weight={wakeListening ? "fill" : "duotone"} />
              </button>

              <div className="mt-3.5 text-[14px] font-semibold text-zinc-100">
                {wakeListening
                  ? wakeAwake
                    ? "Awake — Speak your command..."
                    : 'Listening for "Hey Gizmo"...'
                  : 'Click to wake "Hey Gizmo"'}
              </div>
              <p className="mt-1 text-[12px] text-zinc-500">
                Or press{" "}
                <kbd className="rounded border border-white/[0.12] bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10.5px] text-zinc-300">
                  {settings?.skydive?.hotkey || "Ctrl+Shift+G"}
                </kbd>{" "}
                anywhere on your desktop
              </p>

              {/* Live Waveform Bars */}
              <div className="mt-4 flex items-center justify-center gap-1 h-6">
                {[0.3, 0.65, 1, 0.8, 0.5, 0.9, 0.45].map((w, i) => (
                  <span
                    key={i}
                    className="w-1 rounded-full transition-all duration-75"
                    style={{
                      backgroundColor: wakeListening ? "var(--accent)" : "rgba(161,161,170,0.25)",
                      height: wakeListening
                        ? `${Math.max(4, Math.min(24, 4 + audioLevel * 22 * w))}px`
                        : "4px",
                    }}
                  />
                ))}
              </div>

              {wakeError && (
                <p role="status" className="mt-2 text-[12px] text-amber-300">{wakeError}</p>
              )}
              {lastTranscript && (
                <div className="mt-3 w-full rounded-lg border border-white/[0.07] bg-black/30 px-3 py-1.5 text-[11.5px] font-mono text-zinc-300 truncate">
                  &ldquo;{lastTranscript}&rdquo;
                </div>
              )}
            </div>

            {/* Execution Mode Selector */}
            <div className="grid grid-cols-3 gap-2">
              {EXEC_MODES.map((m) => {
                const Icon = m.icon;
                const active = execMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMode(m.id)}
                    className={`rounded-xl border p-2.5 text-left transition active:scale-[0.98] ${
                      active
                        ? "accent-soft"
                        : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                    }`}
                  >
                    <Icon size={16} weight={active ? "duotone" : "regular"} className="mb-1" />
                    <div className="text-[12px] font-semibold">{m.label}</div>
                    <div className="text-[10px] opacity-75 leading-tight mt-0.5">{m.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Typing Speed + Auto-Minimize Strip */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-[11.5px]">
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-500 font-mono text-[10.5px]">Typing:</span>
                {["fast", "human"].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => {
                      setTypingSpeed(spd);
                      onSaveSettings?.({ skydive: { typingSpeed: spd } });
                    }}
                    className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                      typingSpeed === spd
                        ? "accent-soft border"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {spd === "fast" ? "Fast" : "Human"}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1.5 text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings?.skydive?.autoMinimize !== false}
                  onChange={(e) =>
                    onSaveSettings?.({ skydive: { autoMinimize: e.target.checked } })
                  }
                  className="h-3.5 w-3.5 accent-emerald-500"
                />
                <span>Step aside</span>
              </label>
            </div>

            {/* Text Command Form */}
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-white/[0.09] bg-[#121318] p-3.5 space-y-2.5"
            >
              <textarea
                rows={3}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder='Tell Gizmo to click, write essays/emails, open apps, drag, or control your browser...'
                className="w-full resize-none rounded-xl border border-white/[0.07] bg-black/30 p-3 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-white/[0.2] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PRESETS.map((p, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setGoal(p)}
                    className="rounded-md border border-white/[0.07] bg-white/[0.02] px-2 py-1 text-[10.5px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition truncate max-w-full"
                  >
                    {p}
                  </button>
                ))}
              </div>
              {skydiveState?.startError && (
                <p role="status" className="text-[12px] text-amber-300">{skydiveState.startError}</p>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-zinc-500">
                  {skydiveState?.running ? skydiveState.phase || "Running..." : "Ready"}
                </span>
                <div className="flex items-center gap-2">
                  {skydiveState?.running ? (
                    <button
                      type="button"
                      onClick={onStopSkydive}
                      className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/20 px-3.5 py-1.5 text-[12px] font-semibold text-rose-200 hover:bg-rose-500/30"
                    >
                      <Stop size={13} weight="fill" />
                      Emergency Stop
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!goal.trim()}
                      className="flex items-center gap-1.5 rounded-lg accent-bg px-4 py-1.5 text-[12.5px] font-semibold text-zinc-950 hover:brightness-110 disabled:opacity-40"
                    >
                      <Play size={13} weight="fill" />
                      Launch Skydive
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>

          {/* Right: Live Screen Vision Preview + Action Timeline */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-white/[0.08] bg-[#0e1014] overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
                <span className="flex items-center gap-2 text-[12px] font-medium text-zinc-300">
                  <Eye size={15} className="accent-text" />
                  Live Screen Vision
                </span>
                <button
                  type="button"
                  onClick={handleCapture}
                  disabled={capturing}
                  className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-zinc-300 hover:bg-white/[0.07]"
                >
                  <Camera size={13} />
                  {capturing ? "Capturing..." : "Capture Screen"}
                </button>
              </div>
              <div className="aspect-video w-full bg-black/50 flex items-center justify-center overflow-hidden">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Live desktop capture"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="text-center p-6">
                    <Camera size={28} className="mx-auto text-zinc-600 mb-2" />
                    <div className="text-[12.5px] text-zinc-500">
                      Click Capture Screen or launch a Skydive command to stream live vision.
                    </div>
                  </div>
                )}
              </div>
              {captureError && (
                <p role="status" className="border-t border-amber-400/10 px-4 py-2 text-[11.5px] text-amber-300">
                  {captureError}
                </p>
              )}
            </div>

            {/* Action History */}
            <div className="rounded-2xl border border-white/[0.08] bg-[#0e1014] p-4">
              <div className="mb-2.5 text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                Desktop Action Timeline
              </div>
              {(!skydiveState?.events || skydiveState.events.length === 0) ? (
                <div className="py-5 text-center text-[12px] text-zinc-600">
                  Every screen observation, pointer highlight, click, and keystroke appears here in real time.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto font-mono text-[11.5px]">
                  {skydiveState.events.map((ev, idx) => (
                    <div
                      key={idx}
                      className="flex items-start justify-between gap-3 rounded-lg border border-white/[0.05] bg-white/[0.02] px-3 py-2"
                    >
                      <span className="text-zinc-200">{ev.label}</span>
                      <span className="text-[10.5px] text-zinc-500 shrink-0">{ev.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
