import React, { useState, useEffect, useRef, useCallback } from "react";
import { AnimatePresence } from "framer-motion";
import Sidebar from "./components/Sidebar";
import ChatView from "./components/ChatView";
import Composer from "./components/Composer";
import CodeInspector from "./components/CodeInspector";
import WorkInspector from "./components/WorkInspector";
import AgentPanel from "./components/AgentPanel";
import SkydivePanel from "./components/SkydivePanel";
import SkillsModal from "./components/SkillsModal";
import SettingsModal from "./components/SettingsModal";
import { VoiceWakeController } from "./lib/wakeword";

function newSessionObj(mode = "code") {
  return {
    id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: "New thread",
    mode,
    messages: [],
    updatedAt: Date.now(),
  };
}

export default function App() {
  const [settings, setSettings] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [skills, setSkills] = useState([]);
  const [modelGroups, setModelGroups] = useState([]);
  const [modelStatus, setModelStatus] = useState({});
  const [gitInfo, setGitInfo] = useState(null);

  // Composer / chat stream state
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingTools, setStreamingTools] = useState([]);
  const activeReqRef = useRef(null);

  // Modals
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Voice "Hey Gizmo" & Skydive state
  const voiceRef = useRef(null);
  const [wakeListening, setWakeListening] = useState(false);
  const [wakeAwake, setWakeAwake] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [lastTranscript, setLastTranscript] = useState("");
  const [skydiveState, setSkydiveState] = useState({
    running: false,
    phase: "",
    latestScreenshot: "",
    pendingApproval: null,
    events: [],
  });

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  const mode = settings?.mode || "code";

  // Apply accent attribute
  useEffect(() => {
    const accent = settings?.appearance?.accent || "emerald";
    document.documentElement.setAttribute("data-accent", accent);
  }, [settings?.appearance?.accent]);

  const refreshModels = useCallback(async () => {
    if (!window.gizmo) return;
    const res = await window.gizmo.discoverModels();
    if (res) {
      setModelGroups(res.groups || []);
      setModelStatus(res.status || {});
    }
  }, []);

  // Boot load
  useEffect(() => {
    (async () => {
      if (!window.gizmo) return;
      const [s, sess, sk] = await Promise.all([
        window.gizmo.getSettings(),
        window.gizmo.getSessions(),
        window.gizmo.listSkills(),
      ]);
      setSettings(s);
      setSkills(sk || []);
      if (sess && sess.length > 0) {
        setSessions(sess);
        setActiveSessionId(sess[0].id);
      } else {
        const fresh = newSessionObj(s?.mode || "code");
        setSessions([fresh]);
        setActiveSessionId(fresh.id);
      }
      refreshModels();
    })();
  }, [refreshModels]);

  // Refresh git badge when workspace changes
  useEffect(() => {
    if (settings?.workspacePath && window.gizmo) {
      window.gizmo.getGitInfo(settings.workspacePath).then(setGitInfo).catch(() => {});
    } else {
      setGitInfo(null);
    }
  }, [settings?.workspacePath]);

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

  // Chat streaming events
  useEffect(() => {
    if (!window.gizmo) return;
    return window.gizmo.onChatEvent((evt) => {
      if (!evt || evt.requestId !== activeReqRef.current) return;
      if (evt.type === "token") {
        setStreamingText((prev) => prev + (evt.token || ""));
      } else if (evt.type === "tool_start") {
        setStreamingTools((prev) => [...prev, evt.call]);
      } else if (evt.type === "tool_result") {
        setStreamingTools((prev) =>
          prev.map((c) => (c.id === evt.call.id ? evt.call : c)),
        );
      } else if (evt.type === "done" || evt.type === "error") {
        setBusy(false);
        activeReqRef.current = null;
        setSessions((prev) => {
          const next = prev.map((s) => {
            if (s.id !== activeSessionId) return s;
            const msg = {
              id: `m-${Date.now()}`,
              role: "assistant",
              content: evt.type === "done" ? evt.reply || "" : "",
              error: evt.type === "error" ? evt.error : "",
              toolCalls: evt.toolCalls || [],
              model: settings?.activeModel,
              effort: settings?.effort,
            };
            return { ...s, messages: [...s.messages, msg], updatedAt: Date.now() };
          });
          window.gizmo?.saveSessions(next);
          return next;
        });
        setStreamingText("");
        setStreamingTools([]);
      }
    });
  }, [activeSessionId, settings?.activeModel, settings?.effort]);

  // Skydive events & deep links
  useEffect(() => {
    if (!window.gizmo) return;
    const offSky = window.gizmo.onSkydiveEvent((evt) => {
      if (!evt) return;
      setSkydiveState((prev) => {
        const next = { ...prev };
        if (evt.type === "started") {
          next.running = true;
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
              label: `Step ${evt.stepIndex} · ${evt.step.action}: ${evt.step.caption || evt.step.text || ""}`,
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

    const offWake = window.gizmo.onSkydiveWake(() => {
      updateSettings({ mode: "skydive" });
      toggleWake(true);
    });

    const offLink = window.gizmo.onDeepLink((data) => {
      if (data?.settings) setSettings(data.settings);
    });

    return () => {
      offSky?.();
      offWake?.();
      offLink?.();
    };
  }, [updateSettings]);

  const startSkydive = useCallback(
    (goal, executionMode) => {
      window.gizmo?.skydiveStart({
        goal,
        executionMode: executionMode || settings?.skydive?.executionMode || "act",
        provider: settings?.activeProvider,
        model: settings?.activeModel,
      });
    },
    [settings],
  );

  const toggleWake = useCallback(
    (forceDirect = false) => {
      if (voiceRef.current?.running) {
        voiceRef.current.stop();
        return;
      }
      const ctrl = new VoiceWakeController({
        wakeWord: settings?.skydive?.wakeWord || "hey gizmo",
        onTranscript: (txt) => setLastTranscript(txt),
        onLevel: (lvl) => setAudioLevel(lvl),
        onState: (st) => {
          setWakeListening(Boolean(st.listening));
          setWakeAwake(Boolean(st.awake));
        },
        onCommand: (cmd) => {
          setLastTranscript(cmd);
          updateSettings({ mode: "skydive" });
          startSkydive(cmd);
        },
      });
      voiceRef.current = ctrl;
      ctrl.start({ requireWakeWord: !forceDirect });
    },
    [settings?.skydive?.wakeWord, startSkydive, updateSettings],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleNewSession();
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && ["1", "2", "3", "4"].includes(e.key)) {
        const map = { 1: "code", 2: "work", 3: "agent", 4: "skydive" };
        updateSettings({ mode: map[e.key] });
      } else if (e.key === "Escape" && skydiveState.running) {
        window.gizmo?.skydiveStop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [skydiveState.running, updateSettings]);

  const handleNewSession = () => {
    const fresh = newSessionObj(mode);
    const next = [fresh, ...sessions];
    persistSessions(next);
    setActiveSessionId(fresh.id);
  };

  const handleDeleteSession = (id) => {
    const remaining = sessions.filter((s) => s.id !== id);
    if (!remaining.length) {
      const fresh = newSessionObj(mode);
      persistSessions([fresh]);
      setActiveSessionId(fresh.id);
    } else {
      persistSessions(remaining);
      if (activeSessionId === id) setActiveSessionId(remaining[0].id);
    }
  };

  const sendMessage = async (overrideText) => {
    const text = String(overrideText ?? input).trim();
    if (!text || busy || !activeSession) return;
    setInput("");
    setBusy(true);
    setStreamingText("");
    setStreamingTools([]);

    const userMsg = { id: `u-${Date.now()}`, role: "user", content: text };
    const updatedSessions = sessions.map((s) => {
      if (s.id !== activeSession.id) return s;
      const title =
        s.messages.length === 0 ? text.slice(0, 46) : s.title;
      return { ...s, title, messages: [...s.messages, userMsg], updatedAt: Date.now() };
    });
    persistSessions(updatedSessions);

    const requestId = `req-${Date.now()}`;
    activeReqRef.current = requestId;
    await window.gizmo.sendChat({
      requestId,
      mode,
      effort: settings?.effort || "medium",
      provider: settings?.activeProvider || "gizmo",
      model: settings?.activeModel || "auto",
      workspacePath: settings?.workspacePath || "",
      history: activeSession.messages.slice(-16),
      message: text,
    });
  };

  const handlePickWorkspace = async () => {
    const res = await window.gizmo?.pickWorkspace();
    if (res && !res.canceled && res.path) {
      setSettings((prev) => ({ ...prev, workspacePath: res.path }));
    }
  };

  if (!settings) {
    return (
      <div className="flex h-full items-center justify-center bg-[#09090b] text-zinc-500 font-mono text-xs">
        Starting Gizmo Desktop...
      </div>
    );
  }

  const activeSkillsCount = skills.filter((s) => s.enabled).length;
  const localOnline = Boolean(
    modelStatus?.ollama?.online || modelStatus?.llama?.online || modelStatus?.lmstudio?.online,
  );

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#09090b] text-zinc-100">
      <Sidebar
        mode={mode}
        onModeChange={(nextMode) => updateSettings({ mode: nextMode })}
        workspacePath={settings.workspacePath}
        gitInfo={gitInfo}
        onPickWorkspace={handlePickWorkspace}
        sessions={sessions}
        activeSessionId={activeSession?.id}
        onNewSession={handleNewSession}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          if (mode === "agent" || mode === "skydive") {
            updateSettings({ mode: "code" });
          }
        }}
        onDeleteSession={handleDeleteSession}
        skillsCount={activeSkillsCount}
        onOpenSkills={() => setSkillsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        serverOnline={Boolean(modelStatus?.gizmo?.online)}
        localOnline={localOnline}
        wakeListening={wakeListening}
        onToggleWake={() => toggleWake(false)}
      />

      {/* Main Content Stage */}
      <main className="flex flex-1 min-w-0 overflow-hidden">
        {mode === "agent" ? (
          <AgentPanel settings={settings} onSaveSettings={updateSettings} />
        ) : mode === "skydive" ? (
          <SkydivePanel
            settings={settings}
            onSaveSettings={updateSettings}
            wakeListening={wakeListening}
            wakeAwake={wakeAwake}
            lastTranscript={lastTranscript}
            audioLevel={audioLevel}
            onToggleWake={() => toggleWake(false)}
            skydiveState={skydiveState}
            onStartSkydive={startSkydive}
            onStopSkydive={() => window.gizmo?.skydiveStop()}
            onApproveAction={(approved) => window.gizmo?.skydiveApprove(approved)}
          />
        ) : (
          <>
            <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
              <ChatView
                mode={mode}
                messages={activeSession?.messages || []}
                streamingText={streamingText}
                streamingTools={streamingTools}
                busy={busy}
                workspacePath={settings.workspacePath}
                onPickWorkspace={handlePickWorkspace}
                onQuickPrompt={(p) => sendMessage(p)}
              />
              <Composer
                mode={mode}
                value={input}
                onChange={setInput}
                onSend={() => sendMessage()}
                onStop={() => window.gizmo?.abortChat()}
                busy={busy}
                modelGroups={modelGroups}
                activeProvider={settings.activeProvider}
                activeModel={settings.activeModel}
                onSelectModel={(provider, model) =>
                  updateSettings({ activeProvider: provider, activeModel: model })
                }
                onRefreshModels={refreshModels}
                effort={settings.effort}
                onChangeEffort={(effort) => updateSettings({ effort })}
                activeSkillsCount={activeSkillsCount}
                onOpenSkills={() => setSkillsOpen(true)}
                wakeListening={wakeListening}
                audioLevel={audioLevel}
                onToggleWake={() => toggleWake(false)}
              />
            </div>

            {mode === "code" ? (
              <CodeInspector
                workspacePath={settings.workspacePath}
                onPickWorkspace={handlePickWorkspace}
              />
            ) : (
              <WorkInspector
                messages={activeSession?.messages || []}
                skills={skills}
                onOpenSkills={() => setSkillsOpen(true)}
              />
            )}
          </>
        )}
      </main>

      {/* Modals */}
      <AnimatePresence>
        {skillsOpen && (
          <SkillsModal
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
          />
        )}
        {settingsOpen && (
          <SettingsModal
            settings={settings}
            modelStatus={modelStatus}
            onSave={updateSettings}
            onLoginGizmo={async (serverUrl, username, password) => {
              const res = await window.gizmo.loginGizmo({ serverUrl, username, password });
              if (res?.settings) setSettings(res.settings);
              await refreshModels();
              return res;
            }}
            onLogoutGizmo={async () => {
              const updated = await window.gizmo.logoutGizmo();
              setSettings(updated);
              await refreshModels();
            }}
            onRefreshModels={refreshModels}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
