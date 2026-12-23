import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Sidebar from "./components/Sidebar";
import ModeHeader from "./components/ModeHeader";
import ChatView from "./components/ChatView";
import Composer from "./components/Composer";
import SkillsDrawer from "./components/SkillsDrawer";
import SettingsModal from "./components/SettingsModal";
import LoginModal from "./components/LoginModal";
import CommandPalette from "./components/CommandPalette";
import { VoiceWakeController, appendDictatedText } from "./lib/wakeword.mjs";

const StudioInspector = lazy(() => import("./components/StudioInspector"));
const SkydivePanel = lazy(() => import("./components/SkydivePanel"));
const GizmoHubPanel = lazy(() => import("./components/GizmoHubPanel"));
const MediaStudio = lazy(() => import("./components/MediaStudio"));

function PanelLoading() {
  return (
    <div role="status" className="flex flex-1 items-center justify-center p-4 text-sm"
      style={{ color: "var(--text-muted)" }}>
      Loading panel…
    </div>
  );
}

const MODE_ORDER = { code: 0, work: 1, hub: 2, skydive: 3 };

function newSessionObj(mode = "code") {
  return {
    id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: "New thread",
    mode: mode === "work" ? "work" : "code",
    messages: [],
    updatedAt: Date.now(),
  };
}

function initialBrowserState() {
  return {
    active: false,
    status: "idle",
    tool: "",
    url: "",
    title: "",
    task: "",
    screenshot: "",
    summary: "",
    consoleErrors: [],
    events: [],
  };
}

export default function App() {
  const [settings, setSettings] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [skills, setSkills] = useState([]);
  const [modelGroups, setModelGroups] = useState([]);
  const [modelStatus, setModelStatus] = useState({});
  const [authRequired, setAuthRequired] = useState(false);
  const [authState, setAuthState] = useState({
    authenticated: false,
    username: "",
    role: "",
    serverOnline: false,
  });
  const [gitInfo, setGitInfo] = useState(null);

  // Right Studio Inspector defaults to CLOSED so the main workspace breathes cleanly
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState("goals");
  const [transitionDir, setTransitionDir] = useState(1);

  // Live Goals, Artifacts, Recent Edits & Auto-Activating Browser State
  const [goalPlan, setGoalPlan] = useState(null);
  const [artifacts, setArtifacts] = useState([]);
  const [recentEdits, setRecentEdits] = useState([]);
  const [browserState, setBrowserState] = useState(initialBrowserState);

  // Composer "+" Feature Toggles & Attachments
  const [skydiveEnabled, setSkydiveEnabled] = useState(false);
  const [goalModeEnabled, setGoalModeEnabled] = useState(false);
  const [browserAgentEnabled, setBrowserAgentEnabled] = useState(false);
  const [attachments, setAttachments] = useState([]);

  // Composer / chat stream state
  const [input, setInput] = useState("");
  const inputRef = useRef("");
  const dictationBaseRef = useRef("");
  const dictationDraftRef = useRef("");
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingThinking, setStreamingThinking] = useState("");
  const [streamingTools, setStreamingTools] = useState([]);
  const [streamingStatus, setStreamingStatus] = useState("");
  const [pendingToolApproval, setPendingToolApproval] = useState(null);
  const activeReqRef = useRef(null);
  const selectedSkillsRef = useRef([]);
  const contextCompactedRef = useRef(false);

  // Modals / Drawers
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);

  // Voice dictation & Skydive state
  const voiceRef = useRef(null);
  const [wakeListening, setWakeListening] = useState(false);
  const [wakeError, setWakeError] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [lastTranscript, setLastTranscript] = useState("");
  const [dictationUpdate, setDictationUpdate] = useState({ text: "", revision: 0 });
  const [skydiveState, setSkydiveState] = useState({
    active: false,
    running: false,
    phase: "",
    latestScreenshot: "",
    pendingApproval: null,
    replyWatchActive: false,
    replyWatchMessage: "",
    replyMessage: "",
    replySuggestions: [],
    events: [],
  });

  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  const updateComposerInput = useCallback((nextValue) => {
    const text = String(nextValue || "");
    dictationBaseRef.current = "";
    dictationDraftRef.current = "";
    inputRef.current = text;
    setInput(text);
  }, []);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  const rawMode = settings?.mode || "code";
  const mode = rawMode === "agent" ? "work" : rawMode;
  const inspectorMode = mode === "work" ? "work" : "code";
  const reducedMotion = settings?.appearance?.motion === "reduced";

  // Apply Theme, Accent & Active Mode to <html>
  useEffect(() => {
    const theme = settings?.appearance?.theme || "gizmo";
    const accent = settings?.appearance?.accent || "cyan";
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-accent", accent);
    document.documentElement.setAttribute("data-mode", mode);
  }, [settings?.appearance?.theme, settings?.appearance?.accent, mode]);

  const openInspectorTab = useCallback(
    (tab) => {
      if (tab === "goals" && inspectorMode === "work") {
        setInspectorTab("artifacts");
      } else {
        setInspectorTab(tab);
      }
      setInspectorOpen(true);
    },
    [inspectorMode],
  );

  const refreshModels = useCallback(async () => {
    if (!window.gizmo) return;
    const res = await window.gizmo.discoverModels();
    if (res) {
      setModelGroups(res.groups || []);
      setModelStatus(res.status || {});
      setAuthRequired(Boolean(res.authRequired));
      if (res.auth) {
        setAuthState((prev) => ({
          authenticated: Boolean(res.auth.authenticated),
          username: res.auth.username || "",
          role: res.auth.role || "",
          serverOnline:
            typeof res.auth.serverOnline === "boolean"
              ? res.auth.serverOnline
              : prev.serverOnline,
        }));
      }
    }
    return res;
  }, []);

  const refreshAuth = useCallback(async () => {
    if (!window.gizmo) return null;
    if (typeof window.gizmo.checkAuth === "function") {
      try {
        const res = await window.gizmo.checkAuth();
        if (res) {
          setAuthState({
            authenticated: Boolean(res.authenticated),
            username: res.username || "",
            role: res.role || "",
            serverOnline: Boolean(res.serverOnline),
          });
          if (res.settings) {
            setSettings(res.settings);
          } else {
            setSettings((prev) =>
              prev
                ? {
                    ...prev,
                    gizmoUsername: res.authenticated ? res.username || prev.gizmoUsername : "",
                    gizmoRole: res.authenticated ? res.role || prev.gizmoRole : "",
                  }
                : prev,
            );
          }
          return res;
        }
      } catch {
        // Fall through gracefully
      }
    }
    return null;
  }, []);

  useEffect(() => {
    (async () => {
      if (!window.gizmo) return;
      const [s, sess, sk] = await Promise.all([
        window.gizmo.getSettings(),
        window.gizmo.getSessions(),
        window.gizmo.listSkills(),
      ]);
      const normalizedSettings =
        s && s.mode === "agent" ? { ...s, mode: "work" } : s;
      setSettings(normalizedSettings);
      setSkills(sk || []);
      setAuthState({
        authenticated: Boolean(s?.secrets?.gizmoToken?.configured),
        username: s?.gizmoUsername || "",
        role: s?.gizmoRole || "",
        serverOnline: false,
      });
      if (sess && sess.length > 0) {
        setSessions(sess);
        setActiveSessionId(sess[0].id);
      } else {
        const fresh = newSessionObj(
          normalizedSettings?.mode === "work" ? "work" : "code",
        );
        setSessions([fresh]);
        setActiveSessionId(fresh.id);
      }
      await refreshAuth();
      await refreshModels();
    })();
  }, [refreshAuth, refreshModels]);

  useEffect(() => {
    if (settings?.workspacePath && window.gizmo) {
      window.gizmo.getGitInfo(settings.workspacePath).then(setGitInfo).catch(() => {});
    } else {
      setGitInfo(null);
    }
  }, [settings?.workspacePath, recentEdits.length]);

  const persistSessions = useCallback((next) => {
    setSessions(next);
    window.gizmo?.saveSessions(next);
  }, []);

  const updateSettings = useCallback(async (patch) => {
    if (!window.gizmo) return;
    const updated = await window.gizmo.saveSettings(patch);
    setSettings(updated);
    return updated;
  }, []);

  const handleLoginGizmo = useCallback(
    async (serverUrl, username, password) => {
      const res = await window.gizmo.loginGizmo({ serverUrl, username, password });
      if (res?.settings) {
        setSettings(res.settings);
      }
      setAuthState({
        authenticated: true,
        username: res?.username || res?.settings?.gizmoUsername || username,
        role: res?.role || res?.settings?.gizmoRole || "user",
        serverOnline: true,
      });
      await refreshModels();
      return res;
    },
    [refreshModels],
  );

  const handleLogoutGizmo = useCallback(async () => {
    const updated = await window.gizmo.logoutGizmo();
    if (updated) setSettings(updated);
    setAuthState({
      authenticated: false,
      username: "",
      role: "",
      serverOnline: false,
    });
    await refreshModels();
    return updated;
  }, [refreshModels]);

  const switchMode = useCallback(
    (nextMode) => {
      const target = nextMode === "agent" ? "work" : nextMode;
      const prevIdx = MODE_ORDER[mode] ?? 0;
      const nextIdx = MODE_ORDER[target] ?? 0;
      setTransitionDir(nextIdx >= prevIdx ? 1 : -1);
      if (target === "code" && inspectorTab === "artifacts") setInspectorTab("goals");
      if (target === "work" && ["goals", "files", "git", "terminal"].includes(inspectorTab)) {
        setInspectorTab("artifacts");
      }
      updateSettings({ mode: target });
    },
    [mode, inspectorTab, updateSettings],
  );

  // Attachment handlers for Composer "+"
  const handleAddAttachments = useCallback((items) => {
    if (!Array.isArray(items) || !items.length) return;
    setAttachments((prev) => {
      const next = [...prev];
      for (const item of items) {
        const withId = item.id
          ? item
          : {
              ...item,
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            };
        next.push(withId);
      }
      return next.slice(-12);
    });
  }, []);

  const handleRemoveAttachment = useCallback((id) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleClearAttachments = useCallback(() => {
    setAttachments([]);
  }, []);

  // Unified handler for chat/agent streaming events (auto-opens StudioInspector tabs)
  const handleStreamEvent = useCallback(
    (evt) => {
      if (!evt) return;
      const isGlobalActivation =
        evt.type === "browser_activated" ||
        evt.type === "browser_update" ||
        evt.type === "skydive_activated";
      if (!isGlobalActivation && evt.requestId && evt.requestId !== activeReqRef.current) {
        return;
      }

      if (evt.type === "round_start") {
        setStreamingText("");
        setStreamingStatus("Thinking through the next step…");
      } else if (evt.type === "agent_status") {
        setStreamingStatus(evt.message || "Working on the requested task…");
      } else if (evt.type === "skills_selected") {
        selectedSkillsRef.current = Array.isArray(evt.skills) ? evt.skills : [];
      } else if (evt.type === "skill_read" && evt.skill) {
        if (!selectedSkillsRef.current.some((skill) => skill.id === evt.skill.id)) {
          selectedSkillsRef.current = [...selectedSkillsRef.current, evt.skill];
        }
      } else if (evt.type === "context_compacted") {
        contextCompactedRef.current = true;
      } else if (evt.type === "round_text") {
        setStreamingText(evt.text || "");
      } else if (evt.type === "thinking") {
        setStreamingStatus("Model is thinking…");
        setStreamingThinking((prev) => prev + (evt.token || ""));
      } else if (evt.type === "token") {
        setStreamingStatus("Writing response…");
        setStreamingText((prev) => prev + (evt.token || ""));
      } else if (evt.type === "browser_activated") {
        setBrowserState((prev) => ({
          ...prev,
          active: true,
          status: evt.status || "running",
          tool: evt.tool || prev.tool,
          url: evt.url || prev.url,
          task: evt.task || prev.task,
          events: [
            {
              label: `${evt.tool || "Browser"} started`,
              detail: evt.url || evt.task || "",
            },
            ...prev.events.slice(0, 29),
          ],
        }));
        setInspectorTab("browser");
        setInspectorOpen(true);
      } else if (evt.type === "browser_update") {
        setBrowserState((prev) => {
          const nextErrors = Array.isArray(evt.consoleErrors)
            ? evt.consoleErrors
            : evt.consoleError
              ? [...prev.consoleErrors, evt.consoleError]
              : prev.consoleErrors;
          const label =
            evt.message ||
            (evt.status === "done" || evt.status === "completed"
              ? "Browser check completed"
              : evt.status === "error"
                ? `Browser error: ${evt.error || "failed"}`
                : "Browser updated");
          return {
            ...prev,
            active: true,
            status: evt.status || prev.status,
            url: evt.url || prev.url,
            title: evt.title || prev.title,
            screenshot: evt.screenshot || evt.dataUrl || prev.screenshot,
            summary: evt.summary || evt.error || prev.summary,
            consoleErrors: nextErrors,
            events: [
              { label, detail: evt.url || evt.summary || "" },
              ...prev.events.slice(0, 29),
            ],
          };
        });
        setInspectorTab("browser");
        setInspectorOpen(true);
      } else if (evt.type === "skydive_activated") {
        setSkydiveState((prev) => ({
          ...prev,
          active: true,
          running:
            evt.status !== "done" &&
            evt.status !== "completed" &&
            evt.status !== "error",
          phase: evt.goal || evt.action || prev.phase || "Active",
          events: [
            {
              label: evt.goal || evt.tool || "Skydive activated",
              detail: evt.executionMode || evt.action || evt.status || "running",
            },
            ...prev.events.slice(0, 29),
          ],
        }));
        setInspectorTab("skydive");
        setInspectorOpen(true);
      } else if (evt.type === "goal_plan" && evt.plan) {
        setGoalPlan(evt.plan);
        setInspectorTab("goals");
        setInspectorOpen(true);
      } else if (evt.type === "artifact" && evt.artifact) {
        setArtifacts((prev) => [evt.artifact, ...prev.slice(0, 19)]);
        setInspectorTab("artifacts");
        setInspectorOpen(true);
      } else if (evt.type === "file_diff" && evt.path) {
        setRecentEdits((prev) => [
          { path: evt.path, at: Date.now() },
          ...prev.filter((e) => e.path !== evt.path).slice(0, 9),
        ]);
        setInspectorTab("git");
        setInspectorOpen(true);
      } else if (evt.type === "tool_approval_required") {
        setStreamingStatus("Waiting for your approval…");
        setPendingToolApproval(evt.call);
      } else if (evt.type === "tool_start") {
        setStreamingStatus(`Running ${evt.call?.tool || "tool"}…`);
        setPendingToolApproval(null);
        setStreamingTools((prev) => [...prev, evt.call]);
        if (
          ["browser_test_feature", "browser_research", "agent_browser_run"].includes(
            evt.call?.tool,
          )
        ) {
          setBrowserState((prev) => ({
            ...prev,
            active: true,
            status: "running",
            tool: evt.call.tool,
            url: evt.call.params?.url || evt.call.params?.query_or_url || prev.url,
            task: evt.call.params?.instructions || evt.call.params?.goal || evt.call.params?.task || "",
            events: [
              {
                label: `${evt.call.tool}`,
                detail:
                  evt.call.params?.url ||
                  evt.call.params?.query_or_url ||
                  evt.call.params?.task ||
                  "",
              },
              ...prev.events.slice(0, 29),
            ],
          }));
          setInspectorTab("browser");
          setInspectorOpen(true);
        }
      } else if (evt.type === "tool_output") {
        setStreamingTools((prev) => prev.map((call) => call.id === evt.id ? {
          ...call, output: { ...call.output, [evt.stream]: ((call.output?.[evt.stream] || "") + evt.text).slice(-16000) },
        } : call));
      } else if (evt.type === "tool_result") {
        setStreamingStatus("Reviewing the tool result…");
        setPendingToolApproval(null);
        setStreamingTools((prev) =>
          prev.map((c) => (c.id === evt.call.id ? evt.call : c)),
        );
        const editedPaths = evt.call?.status === "done" && evt.call.tool === "apply_patch"
          ? (evt.call.result?.result?.files || []).map((file) => file.path)
          : evt.call?.status === "done" && evt.call.params?.path &&
              (["edit_file", "write_file", "multi_edit"].includes(evt.call.tool) || evt.call.result?.result?.diff)
            ? [evt.call.params.path] : [];
        if (editedPaths.length) {
          setRecentEdits((prev) => [
            ...editedPaths.map((path) => ({ path, at: Date.now() })),
            ...prev.filter((edit) => !editedPaths.includes(edit.path)),
          ].slice(0, 10));
          setInspectorTab("git");
          setInspectorOpen(true);
        }
      } else if (evt.type === "done" || evt.type === "error") {
        const provider = String(settings?.activeProvider || "").toLowerCase();
        const localModel =
          ["ollama", "llama", "lmstudio"].includes(provider) ||
          (provider === "gizmo" && String(settings?.activeModel || "").startsWith("local:"));
        if (localModel) refreshModels().catch(() => {});
        setBusy(false);
        setStreamingStatus("");
        setPendingToolApproval(null);
        activeReqRef.current = null;
        setSessions((prev) => {
          const next = prev.map((s) => {
            if (s.id !== activeSessionId) return s;
            const msg = {
              id: `m-${Date.now()}`,
              role: "assistant",
              content: evt.type === "done" ? evt.reply || "" : "",
              thinking: evt.type === "done" ? evt.thinking || "" : "",
              error: evt.type === "error" ? evt.error : "",
              toolCalls: evt.toolCalls || [],
              selectedSkills: selectedSkillsRef.current,
              contextCompacted: contextCompactedRef.current,
              stopReason: evt.stopReason || null,
              modelRecovery: evt.modelRecovery || undefined,
              provider: settings?.activeProvider,
              model: settings?.activeModel,
              effort: settings?.effort,
            };
            return { ...s, messages: [...s.messages, msg], updatedAt: Date.now() };
          });
          window.gizmo?.saveSessions(next);
          return next;
        });
        setStreamingText("");
        setStreamingThinking("");
        setStreamingTools([]);
      }
    },
    [activeSessionId, settings?.activeProvider, settings?.activeModel, settings?.effort, refreshModels],
  );

  // Subscribe to chat:event (and agent:event if exposed by preload)
  useEffect(() => {
    if (!window.gizmo) return;
    const offChat = window.gizmo.onChatEvent?.(handleStreamEvent);
    const offAgent = window.gizmo.onAgentEvent?.(handleStreamEvent);
    return () => {
      offChat?.();
      offAgent?.();
    };
  }, [handleStreamEvent]);

  // Skydive events & deep links
  useEffect(() => {
    if (!window.gizmo) return;
    const offSky = window.gizmo.onSkydiveEvent((evt) => {
      if (!evt) return;
      if (evt.type === "started" || evt.type === "approval_required") {
        setInspectorTab("skydive");
        setInspectorOpen(true);
      } else if (evt.type === "screen_watch_status") {
        setSkydiveState((prev) => ({
          ...prev,
          replyWatchActive: Boolean(evt.active),
          replyWatchMessage: evt.message || "",
        }));
      } else if (evt.type === "reply_suggestions") {
        setSkydiveState((prev) => ({
          ...prev,
          replyMessage: evt.message || "A new message appeared on screen",
          replySuggestions: Array.isArray(evt.suggestions) ? evt.suggestions.slice(0, 3) : [],
          events: [
            { label: "New screen reply suggestions", detail: evt.message || "Choose a reply in the Skydive HUD" },
            ...prev.events.slice(0, 29),
          ],
        }));
        setInspectorTab("skydive");
        setInspectorOpen(true);
      }
      setSkydiveState((prev) => {
        const next = { ...prev, active: true };
        if (evt.type === "started") {
          next.running = true;
          next.startError = "";
          next.pendingApproval = null;
          next.phase = `Running (${evt.executionMode})`;
          next.events = [
            { label: `Started: ${evt.goal}`, detail: evt.executionMode },
            ...prev.events.slice(0, 29),
          ];
        } else if (evt.type === "phase") {
          next.phase = `Step ${evt.step}: ${evt.message}`;
        } else if (evt.type === "screenshot") {
          next.latestScreenshot = evt.dataUrl;
        } else if (evt.type === "approval_required") {
          next.pendingApproval = evt;
        } else if (evt.type === "action_done") {
          next.pendingApproval = null;
          next.events = [
            {
              label: `Step ${evt.stepIndex} - ${evt.step.action}: ${evt.step.caption || evt.step.text || ""}`,
              detail: evt.outcome,
            },
            ...prev.events.slice(0, 29),
          ];
        } else if (evt.type === "completed") {
          next.running = false;
          next.pendingApproval = null;
          next.phase = "Finished";
          next.events = [
            { label: `Finished: ${evt.summary}`, detail: `${evt.steps || 0} steps` },
            ...prev.events.slice(0, 29),
          ];
        } else if (evt.type === "error") {
          next.running = false;
          next.phase = "Error";
          next.startError = evt.error || "Skydive stopped.";
          next.events = [
            { label: `Error: ${evt.error}`, detail: "failed" },
            ...prev.events.slice(0, 29),
          ];
        } else if (evt.type === "status") {
          next.running = Boolean(evt.running);
        }
        return next;
      });
    });

    const offWake = window.gizmo.onSkydiveWake((event) => {
      setSkydiveEnabled(event?.open !== false);
      if (event?.open !== false) {
        // The HUD owns the microphone while it is open.
        voiceRef.current?.stop();
        setInspectorTab("skydive");
      }
    });

    const offLink = window.gizmo.onDeepLink((data) => {
      if (data?.settings) setSettings(data.settings);
      refreshAuth();
      refreshModels();
    });

    return () => {
      offSky?.();
      offWake?.();
      offLink?.();
    };
  }, [refreshAuth, refreshModels]);

  const startSkydive = useCallback(
    (goal, executionMode, typingSpeed) => {
      setSkydiveState((prev) => ({ ...prev, active: true, startError: "" }));
      setInspectorTab("skydive");
      setInspectorOpen(true);
      window.gizmo?.skydiveStart({
        goal,
        executionMode: executionMode || settings?.skydive?.executionMode || "act",
        typingSpeed: typingSpeed || settings?.skydive?.typingSpeed || "fast",
        provider: settings?.activeProvider,
        model: settings?.activeModel,
      }).then((result) => {
        if (result?.ok === false) {
          setSkydiveState((prev) => ({ ...prev, phase: "Error", startError: result.error, running: false }));
        }
      }).catch((error) => {
        setSkydiveState((prev) => ({ ...prev, phase: "Error", startError: error.message, running: false }));
      });
    },
    [settings],
  );

  const toggleReplyWatch = useCallback(async (enabled) => {
    setSkydiveState((prev) => ({ ...prev, replyWatchMessage: "" }));
    try {
      if (enabled) {
        await window.gizmo?.openSkydiveHud?.({
          minimizeMain: true,
          startListening: true,
          focusInput: false,
          source: "screen-reply-watch",
        });
      }
      const result = await window.gizmo?.skydiveReplyWatch?.(Boolean(enabled));
      if (!result?.ok) throw new Error(result?.error || "Could not update screen reply watch.");
    } catch (error) {
      setSkydiveState((prev) => ({
        ...prev,
        replyWatchMessage: error?.message || "Could not update screen reply watch.",
      }));
    }
  }, []);

  const toggleWake = useCallback(
    () => {
      if (voiceRef.current?.running) {
        voiceRef.current.stop();
        dictationBaseRef.current = "";
        dictationDraftRef.current = "";
        return;
      }
      const ctrl = new VoiceWakeController({
        onTranscript: (txt, final) => {
          setLastTranscript(txt);
          const interim = String(txt || "").trim();
          if (final || !interim || mode === "skydive") return;
          if (!dictationDraftRef.current) dictationBaseRef.current = inputRef.current;
          dictationDraftRef.current = interim;
          const preview = appendDictatedText(dictationBaseRef.current, interim);
          inputRef.current = preview;
          setInput(preview);
        },
        onLevel: (lvl) => setAudioLevel(lvl),
        onState: (st) => {
          setWakeListening(Boolean(st.active));
          setWakeError(st.error || "");
        },
        onCommand: (cmd) => {
          const text = String(cmd || "").trim();
          if (!text) return;
          setLastTranscript(text);
          setDictationUpdate((prev) => ({ text, revision: prev.revision + 1 }));
          if (mode !== "skydive") {
            const base = dictationDraftRef.current ? dictationBaseRef.current : inputRef.current;
            const committed = appendDictatedText(base, text);
            dictationBaseRef.current = "";
            dictationDraftRef.current = "";
            inputRef.current = committed;
            setInput(committed);
          }
        },
      });
      voiceRef.current = ctrl;
      dictationBaseRef.current = "";
      dictationDraftRef.current = "";
      ctrl.start({ requireWakeWord: false });
    },
    [mode],
  );

  const handleNewSession = useCallback(() => {
    const fresh = newSessionObj(mode === "work" ? "work" : "code");
    const next = [fresh, ...sessions];
    persistSessions(next);
    setActiveSessionId(fresh.id);
    if (mode === "hub" || mode === "skydive") {
      switchMode("code");
    }
  }, [mode, sessions, persistSessions, switchMode]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleNewSession();
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "1") {
        switchMode("code");
      } else if ((e.ctrlKey || e.metaKey) && e.key === "2") {
        switchMode("work");
      } else if ((e.ctrlKey || e.metaKey) && e.key === "3") {
        switchMode("hub");
      } else if (e.key === "Escape" && skydiveState.running) {
        window.gizmo?.skydiveStop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [skydiveState.running, switchMode, handleNewSession]);

  const handleDeleteSession = (id) => {
    const remaining = sessions.filter((s) => s.id !== id);
    if (!remaining.length) {
      const fresh = newSessionObj(mode === "work" ? "work" : "code");
      persistSessions([fresh]);
      setActiveSessionId(fresh.id);
    } else {
      persistSessions(remaining);
      if (activeSessionId === id) setActiveSessionId(remaining[0].id);
    }
  };

  const handleRevertFile = useCallback(
    async (relPath, revision) => {
      if (!settings?.workspacePath || !relPath) return;
      const result = await window.gizmo?.revertWorkspaceFile(settings.workspacePath, relPath, revision);
      if (result?.ok) {
        window.gizmo?.getGitInfo(settings.workspacePath).then(setGitInfo).catch(() => {});
      }
      return result;
    },
    [settings?.workspacePath],
  );

  const sendMessage = async (overrideText) => {
    let text = String(overrideText ?? input).trim();
    const sentAttachments = attachments;
    if ((!text && sentAttachments.length === 0) || busy || !activeSession) return;

    if (!text && sentAttachments.length > 0) {
      text = "Please inspect the attached files/screenshots.";
    }

    if (text.toLowerCase().startsWith("/skydive ")) {
      const goal = text.slice(9).trim();
      updateComposerInput("");
      setSkydiveEnabled(true);
      if (goal) startSkydive(goal);
      return;
    }
    if (text.toLowerCase() === "/fast") {
      updateComposerInput("");
      await updateSettings({ agent: { speedMode: "fast" } });
      return;
    }
    if (text.toLowerCase() === "/human") {
      updateComposerInput("");
      await updateSettings({ agent: { speedMode: "human" } });
      return;
    }
    if (text.toLowerCase().startsWith("/goal ")) {
      setGoalModeEnabled(true);
      text = `GOAL MODE: First emit a clear step-by-step checklist via goal_plan / set_goal_plan, then work thoroughly until every step is verified done.\n\nGoal: ${text.slice(6).trim()}`;
    } else if (text.toLowerCase().startsWith("/plan ")) {
      text = `PLAN MODE: Inspect the relevant files first and produce a crisp implementation plan before making edits.\n\nTask: ${text.slice(6).trim()}`;
    } else if (text.toLowerCase() === "/review") {
      text =
        "Inspect git_status and git_diff, then provide a thorough code review highlighting bugs, edge cases, and regressions.";
    } else if (text.toLowerCase() === "/test") {
      text =
        "Detect the project's test runner, run the test suite via run_command, and diagnose or fix any failures.";
    } else if (text.toLowerCase() === "/fix") {
      text =
        "Find and diagnose the failing issue, apply minimal surgical edits, and verify with tests or a browser check.";
    } else if (text.toLowerCase().startsWith("/research ")) {
      setBrowserAgentEnabled(true);
      text = `DEEP RESEARCH: Use browser_research / web_search to gather authoritative sources, then save a structured report with citations via create_artifact.\n\nTopic: ${text.slice(10).trim()}`;
    }

    updateComposerInput("");
    setAttachments([]);
    setBusy(true);
    setStreamingStatus("Preparing your request…");
    setStreamingText("");
    setStreamingThinking("");
    setStreamingTools([]);

    const userMsg = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      attachments: sentAttachments.map((a) => ({
        id: a.id,
        kind: a.kind,
        name: a.name,
        path: a.path,
      })),
    };
    const updatedSessions = sessions.map((s) => {
      if (s.id !== activeSession.id) return s;
      const title = s.messages.length === 0 ? text.slice(0, 46) : s.title;
      return { ...s, title, messages: [...s.messages, userMsg], updatedAt: Date.now() };
    });
    persistSessions(updatedSessions);

    const requestId = `req-${Date.now()}`;
    activeReqRef.current = requestId;
    selectedSkillsRef.current = [];
    contextCompactedRef.current = false;

    const payload = {
      requestId,
      mode: mode === "work" ? "work" : "code",
      effort: settings?.effort || "medium",
      provider: settings?.activeProvider || "gizmo",
      model: settings?.activeModel || "auto",
      workspacePath: settings?.workspacePath || "",
      history: activeSession.messages.slice(-16),
      message: text,
      skydiveEnabled,
      goalModeEnabled,
      browserAgentEnabled,
      attachments: sentAttachments,
    };

    if (typeof window.gizmo.runAgent === "function") {
      await window.gizmo.runAgent(payload);
    } else {
      await window.gizmo.sendChat(payload);
    }
  };

  const handlePickWorkspace = async () => {
    const res = await window.gizmo?.pickWorkspace();
    if (res && !res.canceled && res.path) {
      setSettings((prev) => ({ ...prev, workspacePath: res.path }));
    }
  };

  if (!settings) {
    return (
      <div
        className="flex h-full items-center justify-center font-mono text-xs"
        style={{ backgroundColor: "var(--bg-primary)", color: "var(--text-muted)" }}
      >
        Starting Gizmo Desktop...
      </div>
    );
  }

  const activeSkillsCount = skills.filter((s) => s.enabled).length;
  const localOnline = Boolean(
    modelStatus?.ollama?.online ||
      modelStatus?.llama?.online ||
      modelStatus?.lmstudio?.online,
  );
  const serverOnline = Boolean(modelStatus?.gizmo?.online || authState?.serverOnline);

  const stageMotion = reducedMotion
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 1 }, transition: { duration: 0 } }
    : {
        initial: {
          opacity: 0,
          transform: `translateX(${transitionDir * 14}px) scale(0.994)`,
        },
        animate: {
          opacity: 1,
          transform: "translateX(0px) scale(1)",
        },
        exit: {
          opacity: 0,
          transform: `translateX(${transitionDir * -10}px) scale(0.994)`,
        },
        transition: { duration: 0.2, ease: [0.23, 1, 0.32, 1] },
      };

  return (
    <div className="gizmo-canvas-bg flex h-full w-full overflow-hidden">
      <Sidebar
        mode={mode}
        onModeChange={switchMode}
        sessions={sessions}
        activeSessionId={activeSession?.id}
        onNewSession={handleNewSession}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          if (mode === "hub" || mode === "skydive") {
            const target = sessions.find((s) => s.id === id);
            switchMode(target?.mode === "work" ? "work" : "code");
          }
        }}
        onDeleteSession={handleDeleteSession}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenMedia={() => setMediaOpen(true)}
        serverOnline={serverOnline}
        localOnline={localOnline}
        wakeListening={wakeListening}
      />

      {/* Main Workspace Column */}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <ModeHeader
          mode={mode}
          onModeChange={switchMode}
          workspacePath={settings.workspacePath}
          gitInfo={gitInfo}
          onPickWorkspace={handlePickWorkspace}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onOpenInspectorTab={openInspectorTab}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenLogin={() => setLoginOpen(true)}
          authState={{ ...authState, serverOnline }}
          goalPlan={goalPlan}
          browserState={browserState}
          skydiveState={skydiveState}
          reducedMotion={reducedMotion}
        />

        <main className="relative flex flex-1 min-w-0 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            {mode === "skydive" ? (
              <motion.div
                key="stage-skydive"
                {...stageMotion}
                className="flex flex-1 min-w-0 overflow-hidden"
              >
                <Suspense fallback={<PanelLoading />}>
                  <SkydivePanel
                    settings={settings}
                    onSaveSettings={updateSettings}
                    wakeListening={wakeListening}
                    wakeError={wakeError}
                    lastTranscript={lastTranscript}
                    audioLevel={audioLevel}
                    onOpenHud={() => window.gizmo?.openSkydiveHud?.({
                      minimizeMain: true, startListening: false, focusInput: true,
                    })}
                    onToggleWake={toggleWake}
                    dictationUpdate={dictationUpdate}
                    skydiveState={skydiveState}
                    onStartSkydive={startSkydive}
                    onStopSkydive={() => window.gizmo?.skydiveStop()}
                    onApproveAction={(approved) => window.gizmo?.skydiveApprove(approved)}
                    onToggleReplyWatch={toggleReplyWatch}
                  />
                </Suspense>
              </motion.div>
            ) : mode === "hub" ? (
              <motion.div
                key="stage-hub"
                {...stageMotion}
                className="flex flex-1 min-w-0 overflow-hidden"
              >
                <Suspense fallback={<PanelLoading />}>
                  <GizmoHubPanel settings={settings} />
                </Suspense>
              </motion.div>
            ) : (
              <motion.div
                key={`stage-${mode}`}
                {...stageMotion}
                className="flex flex-1 min-w-0 overflow-hidden"
              >
                <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
                  <ChatView
                    mode={mode}
                    messages={activeSession?.messages || []}
                    streamingText={streamingText}
                    streamingThinking={streamingThinking}
                    streamingTools={streamingTools}
                    streamingStatus={streamingStatus}
                    pendingToolApproval={pendingToolApproval}
                    onApproveTool={async (approved, alwaysAllow = false) => {
                      setPendingToolApproval(null);
                      const res = await window.gizmo?.approveChatTool(approved, alwaysAllow);
                      if (res?.settings) setSettings(res.settings);
                    }}
                    onRevertFile={handleRevertFile}
                    onOpenInspectorTab={openInspectorTab}
                    busy={busy}
                    onQuickPrompt={(p) => sendMessage(p)}
                    onLoadModel={(model) => window.gizmo.loadGizmoLocalModel(model)}
                    reducedMotion={reducedMotion}
                    activeProvider={settings?.activeProvider}
                    activeModel={settings?.activeModel}
                    modelGroups={modelGroups}
                    modelStatus={modelStatus}
                  />
                  <Composer
                    mode={mode}
                    value={input}
                    onChange={updateComposerInput}
                    onSend={() => sendMessage()}
                    onStop={() => window.gizmo?.abortChat()}
                    busy={busy}
                    modelGroups={modelGroups}
                    authRequired={authRequired}
                    authState={authState}
                    activeProvider={settings.activeProvider}
                    activeModel={settings.activeModel}
                    onSelectModel={(provider, model) =>
                      updateSettings({ activeProvider: provider, activeModel: model })
                    }
                    onRefreshModels={refreshModels}
                    effort={settings.effort}
                    onChangeEffort={(effort) => updateSettings({ effort })}
                    approvalMode={settings.code?.approvalMode || "auto_edit"}
                    onChangeApprovalMode={(approvalMode) =>
                      updateSettings({ code: { approvalMode } })
                    }
                    activeSkillsCount={activeSkillsCount}
                    onOpenSkills={() => setSkillsOpen(true)}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onOpenLogin={() => setLoginOpen(true)}
                    wakeListening={wakeListening}
                    audioLevel={audioLevel}
                    onToggleWake={toggleWake}
                    dictationRevision={dictationUpdate.revision}
                    skydiveEnabled={skydiveEnabled}
                    onToggleSkydive={(next) => {
                      const willEnable =
                        typeof next === "boolean" ? next : !skydiveEnabled;
                      setSkydiveEnabled(willEnable);
                      if (willEnable) {
                        window.gizmo?.openSkydiveHud?.({
                          minimizeMain: true,
                          startListening: true,
                        });
                      } else {
                        window.gizmo?.closeSkydiveHud?.({ restoreMain: true });
                      }
                    }}
                    skydiveActive={Boolean(skydiveState?.running)}
                    onOpenSkydiveControls={() => {
                      setSkydiveEnabled(true);
                      window.gizmo?.openSkydiveHud?.({
                        minimizeMain: true,
                        startListening: true,
                      });
                    }}
                    goalModeEnabled={goalModeEnabled}
                    onToggleGoalMode={(next) =>
                      setGoalModeEnabled((prev) =>
                        typeof next === "boolean" ? next : !prev,
                      )
                    }
                    browserAgentEnabled={browserAgentEnabled}
                    onToggleBrowserAgent={(next) =>
                      setBrowserAgentEnabled((prev) =>
                        typeof next === "boolean" ? next : !prev,
                      )
                    }
                    browserActive={browserState?.status === "running"}
                    attachments={attachments}
                    onAddAttachments={handleAddAttachments}
                    onRemoveAttachment={handleRemoveAttachment}
                    onClearAttachments={handleClearAttachments}
                    reducedMotion={reducedMotion}
                  />
                </div>

                {/* Right Studio Inspector — closed by default, auto-opens on browser/skydive/goal/diff/artifact */}
                <AnimatePresence initial={false}>
                  {inspectorOpen && (
                    <motion.div
                      key="studio-inspector"
                      initial={
                        reducedMotion
                          ? false
                          : { opacity: 0, transform: "translateX(20px)" }
                      }
                      animate={{ opacity: 1, transform: "translateX(0px)" }}
                      exit={
                        reducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, transform: "translateX(16px)" }
                      }
                      transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                      className="hidden lg:flex shrink-0 overflow-hidden"
                    >
                      <Suspense fallback={<PanelLoading />}>
                        <StudioInspector
                          mode={inspectorMode}
                          activeTab={inspectorTab}
                          onTabChange={setInspectorTab}
                          onClose={() => setInspectorOpen(false)}
                          workspacePath={settings.workspacePath}
                          onPickWorkspace={handlePickWorkspace}
                          goalPlan={goalPlan}
                          onUpdateGoalPlan={setGoalPlan}
                          recentEdits={recentEdits}
                          messages={activeSession?.messages || []}
                          skills={skills}
                          artifacts={artifacts}
                          onOpenSkills={() => setSkillsOpen(true)}
                          browserState={browserState}
                          skydiveState={skydiveState}
                          wakeListening={wakeListening}
                          onToggleWake={toggleWake}
                          onStartSkydive={startSkydive}
                          onStopSkydive={() => window.gizmo?.skydiveStop()}
                          onApproveSkydive={(approved) =>
                            window.gizmo?.skydiveApprove(approved)
                          }
                          onOpenExternal={(url) => window.gizmo?.openExternal?.(url)}
                        />
                      </Suspense>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Command Palette (Ctrl+K) */}
      {mediaOpen && <Suspense fallback={<PanelLoading />}>
        <MediaStudio onClose={() => setMediaOpen(false)} />
      </Suspense>}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={{
          switchMode,
          pickWorkspace: handlePickWorkspace,
          newSession: handleNewSession,
          toggleWake,
          openSkills: () => setSkillsOpen(true),
          openSettings: () => setSettingsOpen(true),
          openLogin: () => setLoginOpen(true),
          openHub: () => switchMode("hub"),
          toggleSkydive: () => setSkydiveEnabled((v) => !v),
          toggleGoalMode: () => setGoalModeEnabled((v) => !v),
          toggleBrowserAgent: () => setBrowserAgentEnabled((v) => !v),
          setSpeed: (speedMode) => updateSettings({ agent: { speedMode } }),
          setEffort: (effort) => updateSettings({ effort }),
        }}
        state={{
          mode,
          authenticated: authState.authenticated,
          username: authState.username,
          skydiveEnabled,
          goalModeEnabled,
          browserAgentEnabled,
          activeSkillsCount,
        }}
        reducedMotion={reducedMotion}
      />

      {/* Skills Drawer */}
      <SkillsDrawer
        open={skillsOpen}
        skills={skills}
        onClose={() => setSkillsOpen(false)}
        onToggle={async (id, enabled) => {
          const next = await window.gizmo.toggleSkill(id, enabled);
          setSkills(next);
        }}
        onSave={async (skill) => {
          const res = await window.gizmo.saveSkill(skill);
          if (res?.skills) setSkills(res.skills);
        }}
        onDelete={async (slug) => {
          const next = await window.gizmo.deleteSkill(slug);
          setSkills(next);
        }}
        reducedMotion={reducedMotion}
      />

      {/* Modals */}
      <AnimatePresence>
        {loginOpen && (
          <LoginModal
            settings={settings}
            authState={{ ...authState, serverOnline }}
            onLogin={handleLoginGizmo}
            onLogout={handleLogoutGizmo}
            onRefreshAuth={async () => {
              const res = await refreshAuth();
              await refreshModels();
              return res;
            }}
            onClose={() => setLoginOpen(false)}
          />
        )}
        {settingsOpen && (
          <SettingsModal
            settings={settings}
            modelStatus={modelStatus}
            onSave={updateSettings}
            onLoginGizmo={handleLoginGizmo}
            onLogoutGizmo={handleLogoutGizmo}
            onRefreshModels={refreshModels}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
