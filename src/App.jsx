import React, { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Sidebar from "./components/Sidebar";
import ModeHeader from "./components/ModeHeader";
import ChatView from "./components/ChatView";
import Composer from "./components/Composer";
import CodeInspector from "./components/CodeInspector";
import WorkInspector from "./components/WorkInspector";
import AgentPanel from "./components/AgentPanel";
import SkydivePanel from "./components/SkydivePanel";
import GizmoHubPanel from "./components/GizmoHubPanel";
import SkillsModal from "./components/SkillsModal";
import SettingsModal from "./components/SettingsModal";
import CommandPalette from "./components/CommandPalette";
import { VoiceWakeController } from "./lib/wakeword";

const MODE_ORDER = { code: 0, work: 1, agent: 2, skydive: 3, hub: 4 };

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
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [transitionDir, setTransitionDir] = useState(1);

  // Live Goals, Artifacts & Recent Edits (Antigravity / Codex studio state)
  const [goalPlan, setGoalPlan] = useState(null);
  const [artifacts, setArtifacts] = useState([]);
  const [recentEdits, setRecentEdits] = useState([]);

  // Composer / chat stream state
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingTools, setStreamingTools] = useState([]);
  const [pendingToolApproval, setPendingToolApproval] = useState(null);
  const activeReqRef = useRef(null);

  // Modals
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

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
  const reducedMotion = settings?.appearance?.motion === "reduced";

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

  const switchMode = useCallback(
    (nextMode) => {
      const prevIdx = MODE_ORDER[mode] ?? 0;
      const nextIdx = MODE_ORDER[nextMode] ?? 0;
      setTransitionDir(nextIdx >= prevIdx ? 1 : -1);
      updateSettings({ mode: nextMode });
    },
    [mode, updateSettings],
  );

  // Chat streaming events (tokens, tool calls, live goal plans, artifacts, diffs)
  useEffect(() => {
    if (!window.gizmo) return;
    return window.gizmo.onChatEvent((evt) => {
      if (!evt || evt.requestId !== activeReqRef.current) return;
      if (evt.type === "token") {
        setStreamingText((prev) => prev + (evt.token || ""));
      } else if (evt.type === "goal_plan" && evt.plan) {
        setGoalPlan(evt.plan);
      } else if (evt.type === "artifact" && evt.artifact) {
        setArtifacts((prev) => [evt.artifact, ...prev.slice(0, 19)]);
      } else if (evt.type === "tool_approval_required") {
        setPendingToolApproval(evt.call);
      } else if (evt.type === "tool_start") {
        setPendingToolApproval(null);
        setStreamingTools((prev) => [...prev, evt.call]);
      } else if (evt.type === "tool_result") {
        setPendingToolApproval(null);
        setStreamingTools((prev) =>
          prev.map((c) => (c.id === evt.call.id ? evt.call : c)),
        );
        if (
          evt.call?.status === "done" &&
          ["edit_file", "write_file"].includes(evt.call.tool) &&
          evt.call.params?.path
        ) {
          setRecentEdits((prev) => [
            { path: evt.call.params.path, at: Date.now() },
            ...prev.filter((e) => e.path !== evt.call.params.path).slice(0, 9),
          ]);
        }
      } else if (evt.type === "done" || evt.type === "error") {
        setBusy(false);
        setPendingToolApproval(null);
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
      switchMode("skydive");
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
  }, [switchMode]);

  const startSkydive = useCallback(
    (goal, executionMode, typingSpeed) => {
      window.gizmo?.skydiveStart({
        goal,
        executionMode: executionMode || settings?.skydive?.executionMode || "act",
        typingSpeed: typingSpeed || settings?.skydive?.typingSpeed || "fast",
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
          switchMode("skydive");
          startSkydive(cmd);
        },
      });
      voiceRef.current = ctrl;
      ctrl.start({ requireWakeWord: !forceDirect });
    },
    [settings?.skydive?.wakeWord, startSkydive, switchMode],
  );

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
      } else if ((e.ctrlKey || e.metaKey) && ["1", "2", "3", "4", "5"].includes(e.key)) {
        const map = { 1: "code", 2: "work", 3: "agent", 4: "skydive", 5: "hub" };
        switchMode(map[e.key]);
      } else if (e.key === "Escape" && skydiveState.running) {
        window.gizmo?.skydiveStop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [skydiveState.running, switchMode]);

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
    let text = String(overrideText ?? input).trim();
    if (!text || busy || !activeSession) return;

    // Handle quick slash commands cleanly
    if (text.toLowerCase().startsWith("/skydive ")) {
      const goal = text.slice(9).trim();
      setInput("");
      switchMode("skydive");
      if (goal) startSkydive(goal);
      return;
    }
    if (text.toLowerCase() === "/fast") {
      setInput("");
      await updateSettings({ agent: { speedMode: "fast" } });
      return;
    }
    if (text.toLowerCase() === "/human") {
      setInput("");
      await updateSettings({ agent: { speedMode: "human" } });
      return;
    }
    if (text.toLowerCase().startsWith("/goal ")) {
      text =
        `GOAL MODE: First call set_goal_plan with a clear step-by-step checklist, then work thoroughly until every step is verified done.\n\nGoal: ${text.slice(6).trim()}`;
    } else if (text.toLowerCase().startsWith("/plan ")) {
      text =
        `PLAN MODE: Inspect the relevant files first and produce a crisp implementation plan via set_goal_plan before making edits.\n\nTask: ${text.slice(6).trim()}`;
    } else if (text.toLowerCase() === "/review") {
      text = "Inspect git_status and git_diff, then provide a thorough code review highlighting bugs, edge cases, and regressions.";
    } else if (text.toLowerCase() === "/test") {
      text = "Detect the project's test runner, run the test suite via run_command, and diagnose or fix any failures.";
    } else if (text.toLowerCase().startsWith("/research ")) {
      text =
        `DEEP RESEARCH: Use web_search and fetch_url to gather at least 3 distinct authoritative sources, then save a structured report with citations via create_artifact.\n\nTopic: ${text.slice(10).trim()}`;
    }

    setInput("");
    setBusy(true);
    setStreamingText("");
    setStreamingTools([]);

    const userMsg = { id: `u-${Date.now()}`, role: "user", content: text };
    const updatedSessions = sessions.map((s) => {
      if (s.id !== activeSession.id) return s;
      const title = s.messages.length === 0 ? text.slice(0, 46) : s.title;
      return { ...s, title, messages: [...s.messages, userMsg], updatedAt: Date.now() };
    });
    persistSessions(updatedSessions);

    const requestId = `req-${Date.now()}`;
    activeReqRef.current = requestId;
    await window.gizmo.sendChat({
      requestId,
      mode: mode === "code" ? "code" : "work",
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

  // Silky choreographed mode transition variants
  const stageMotion = reducedMotion
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 1 }, transition: { duration: 0 } }
    : {
        initial: { opacity: 0, x: transitionDir * 18, scale: 0.992 },
        animate: { opacity: 1, x: 0, scale: 1 },
        exit: { opacity: 0, x: transitionDir * -14, scale: 0.992 },
        transition: { duration: 0.24, ease: [0.23, 1, 0.32, 1] },
      };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#09090b] text-zinc-100">
      <Sidebar
        mode={mode}
        onModeChange={switchMode}
        workspacePath={settings.workspacePath}
        gitInfo={gitInfo}
        onPickWorkspace={handlePickWorkspace}
        sessions={sessions}
        activeSessionId={activeSession?.id}
        onNewSession={handleNewSession}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          if (!["code", "work"].includes(mode)) switchMode("code");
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

      {/* Right Workspace Column: Animated Mode Header + Animated Stage */}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <ModeHeader
          mode={mode}
          onModeChange={switchMode}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onOpenPalette={() => setPaletteOpen(true)}
          goalPlan={goalPlan}
          workspacePath={settings.workspacePath}
          reducedMotion={reducedMotion}
        />

        <main className="relative flex flex-1 min-w-0 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            {mode === "agent" ? (
              <motion.div
                key="stage-agent"
                {...stageMotion}
                className="flex flex-1 min-w-0 overflow-hidden"
              >
                <AgentPanel settings={settings} onSaveSettings={updateSettings} />
              </motion.div>
            ) : mode === "skydive" ? (
              <motion.div
                key="stage-skydive"
                {...stageMotion}
                className="flex flex-1 min-w-0 overflow-hidden"
              >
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
              </motion.div>
            ) : mode === "hub" ? (
              <motion.div
                key="stage-hub"
                {...stageMotion}
                className="flex flex-1 min-w-0 overflow-hidden"
              >
                <GizmoHubPanel settings={settings} />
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
                    streamingTools={streamingTools}
                    pendingToolApproval={pendingToolApproval}
                    onApproveTool={(approved) => {
                      setPendingToolApproval(null);
                      window.gizmo?.approveChatTool(approved);
                    }}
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
                    approvalMode={settings.code?.approvalMode || "auto_edit"}
                    onChangeApprovalMode={(approvalMode) =>
                      updateSettings({ code: { approvalMode } })
                    }
                    activeSkillsCount={activeSkillsCount}
                    onOpenSkills={() => setSkillsOpen(true)}
                    onOpenSettings={() => setSettingsOpen(true)}
                    wakeListening={wakeListening}
                    audioLevel={audioLevel}
                    onToggleWake={() => toggleWake(false)}
                  />
                </div>

                {/* Animated Right Studio Inspector (Code vs Work) */}
                <AnimatePresence initial={false}>
                  {inspectorOpen && (
                    <motion.div
                      key={`inspector-${mode}`}
                      initial={reducedMotion ? false : { opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 20 }}
                      transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
                      className="hidden xl:flex shrink-0 overflow-hidden"
                    >
                      {mode === "code" ? (
                        <CodeInspector
                          workspacePath={settings.workspacePath}
                          onPickWorkspace={handlePickWorkspace}
                          goalPlan={goalPlan}
                          onUpdateGoalPlan={setGoalPlan}
                          recentEdits={recentEdits}
                        />
                      ) : (
                        <WorkInspector
                          messages={activeSession?.messages || []}
                          skills={skills}
                          artifacts={artifacts}
                          onOpenSkills={() => setSkillsOpen(true)}
                        />
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Command Palette (Ctrl+K, zero-lag) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={{
          switchMode,
          pickWorkspace: handlePickWorkspace,
          newSession: handleNewSession,
          toggleWake: () => toggleWake(false),
          openSkills: () => setSkillsOpen(true),
          openSettings: () => setSettingsOpen(true),
          setSpeed: (speedMode) => updateSettings({ agent: { speedMode } }),
          setEffort: (effort) => updateSettings({ effort }),
        }}
      />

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
