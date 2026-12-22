const btnMic = document.getElementById("btn-mic");
const btnClear = document.getElementById("btn-clear");
const btnStop = document.getElementById("btn-stop");
const btnClose = document.getElementById("btn-close");
const btnWatch = document.getElementById("btn-watch");
const cmdForm = document.getElementById("cmd-form");
const cmdInput = document.getElementById("cmd-input");
const statusDot = document.getElementById("status-dot");
const statusText = document.getElementById("status-text");
const modelTag = document.getElementById("model-tag");
const waveBars = Array.from(document.querySelectorAll("#wave-bars span"));
const modeButtons = Array.from(document.querySelectorAll(".mode-chip"));
const approvalBar = document.getElementById("approval-bar");
const approvalText = document.getElementById("approval-text");
const btnApprove = document.getElementById("btn-approve");
const btnDeny = document.getElementById("btn-deny");
const replyPanel = document.getElementById("reply-suggestions");
const replyMessage = document.getElementById("reply-message");
const replyList = document.getElementById("reply-list");
const replyHint = document.getElementById("reply-hint");

let executionMode = "act";
let modeManuallySelected = false;
let micEnabled = false;
let isWorking = false;
let voiceSession = null;
let replySuggestions = [];
let selectedReplyIndex = -1;
let replyWatchActive = false;

function setStatus(text, kind = "listening") {
  statusText.textContent = text;
  statusDot.className = `status-dot ${kind}`;
}

function updateOrbState() {
  btnMic.classList.remove("listening", "working", "muted");
  if (isWorking) {
    btnMic.classList.add("working");
    btnStop.classList.remove("hidden");
  } else if (micEnabled) {
    btnMic.classList.add("listening");
    btnStop.classList.add("hidden");
  } else {
    btnMic.classList.add("muted");
    btnStop.classList.add("hidden");
  }
}

function setWaveLevel(level) {
  const weights = [0.65, 1.0, 0.85, 0.55];
  waveBars.forEach((bar, idx) => {
    const h = Math.max(4, Math.min(18, Math.round(4 + level * 15 * weights[idx])));
    bar.style.height = `${h}px`;
  });
}

function stripWakePrefix(raw) {
  return String(raw || "")
    .trim()
    .replace(/^(?:hey|hi|ok(?:ay)?|yo)?\s*(?:gizmo|guizmo|skydive)[,:\s-]*/i, "")
    .trim();
}

async function submitGoal(rawText) {
  const cleaned = stripWakePrefix(rawText) || String(rawText || "").trim();
  if (!cleaned) return;
  if (/^(?:(?:please|can you|could you|would you)\s+)?(?:watch|monitor)(?: the)? screen\b.*$|^(?:bevaka|övervaka) (?:min )?skärmen?\b.*$|^håll koll på skärmen\b.*$/i.test(cleaned)) {
    setStatus("Starting screen reply watch…", "working");
    try {
      const result = await window.skydiveHud?.watchReplies(true);
      if (result?.ok === false) setStatus(result.error || "Could not start screen reply watch.", "error");
    } catch (error) {
      setStatus(error?.message || "Could not start screen reply watch.", "error");
    }
    return;
  }
  if (/^(?:please\s+)?(?:stop|turn off|disable) watching(?: the)? screen$|^sluta (?:bevaka|övervaka) skärmen$|^sluta hålla koll på skärmen$/i.test(cleaned)) {
    try {
      await window.skydiveHud?.watchReplies(false);
      setStatus("Screen reply watch stopped", micEnabled ? "listening" : "muted");
    } catch (error) {
      setStatus(error?.message || "Could not stop screen reply watch.", "error");
    }
    return;
  }
  const replyAction = parseReplyAction(cleaned);
  if (replyAction) {
    if (replyAction.kind === "choose") {
      selectedReplyIndex = replyAction.index;
      setReplySelection(replyAction.index);
      setStatus(`Selected reply ${replyAction.index + 1}. Say “type it” or “send it”.`, "listening");
    } else {
      await applySuggestedReply(replyAction.index, replyAction.kind === "send");
    }
    return;
  }
  if (isWorking) {
    setStatus("A task is running. Stop it before starting another.", "working");
    return;
  }
  executionMode = window.GizmoSkydiveMode.resolveSkydiveMode(cleaned, executionMode, modeManuallySelected);
  modeButtons.forEach((button) => button.classList.toggle("active", button.dataset.mode === executionMode));
  cmdInput.value = "";
  isWorking = true;
  updateOrbState();
  setStatus(`Starting: ${cleaned}`, "working");
  try {
    const result = await window.skydiveHud?.run({ goal: cleaned, executionMode });
    if (!result?.ok) throw new Error(result?.error || "Could not start Skydive.");
  } catch (error) {
    isWorking = false;
    updateOrbState();
    setStatus(error.message || "Could not start Skydive.", "error");
  }
}

function parseReplyAction(text) {
  return window.GizmoReplyCommand.parse(text, replySuggestions.length, selectedReplyIndex);
}

function setReplySelection(index) {
  selectedReplyIndex = index;
  const rows = Array.from(replyList.children);
  rows.forEach((row, i) => row.classList.toggle("selected", i === index));
  replyHint.textContent = `Selected ${index + 1}. Focus the reply box, then say “type it” or “send it”.`;
}

async function applySuggestedReply(index, send) {
  const text = replySuggestions[index];
  if (!text) return;
  const result = await window.skydiveHud?.sendReply(text, send);
  if (!result?.ok) {
    setStatus(result?.error || "Could not type the selected reply.", "error");
    return;
  }
  selectedReplyIndex = index;
  setStatus(send ? "Reply typed and sent" : "Reply typed into the focused box", send ? "working" : "listening");
}

function showReplySuggestions(event) {
  replySuggestions = Array.isArray(event.suggestions) ? event.suggestions.slice(0, 3).map((text) => String(text)) : [];
  selectedReplyIndex = -1;
  if (!replySuggestions.length) return;
  replyMessage.textContent = event.message || "A new message appeared on screen";
  replyList.replaceChildren();
  replySuggestions.forEach((text, index) => {
    const row = document.createElement("div");
    row.className = "reply-option";
    const number = document.createElement("span");
    number.className = "reply-number";
    number.textContent = `${index + 1}.`;
    const content = document.createElement("span");
    content.className = "reply-text";
    content.textContent = text;
    row.append(number, content);
    replyList.append(row);
  });
  replyPanel.classList.remove("hidden");
  window.skydiveHud?.setReplyPanelVisible(true);
  replyHint.textContent = "Focus the reply box, then say “type option two” or “send option two”.";
  setStatus("New reply suggestions are ready", "listening");
}

async function toggleReplyWatch(enabled = !replyWatchActive) {
  setStatus(enabled ? "Starting screen reply watch…" : "Stopping screen reply watch…", "working");
  try {
    const result = await window.skydiveHud?.watchReplies(enabled);
    if (result?.ok === false) setStatus(result.error || "Could not update screen reply watch.", "error");
  } catch (error) {
    setStatus(error?.message || "Could not update screen reply watch.", "error");
  }
}

function startSpeechRecognition() {
  if (!voiceSession) {
    const localWhisper = window.skydiveHud?.platform === "linux";
    const Session = localWhisper ? window.GizmoWhisperVoiceSession : window.GizmoVoiceSession;
    voiceSession = new Session({
      ...(localWhisper ? {
        prepare: async () => {
          modelTag.textContent = "Loading local Whisper…";
          const result = await window.skydiveHud?.voiceReady();
          if (!result?.ok) throw new Error(result?.error || "Local multilingual speech could not start.");
          modelTag.textContent = result.gpu ? "Whisper Turbo · Vulkan GPU" : "Whisper Turbo · Local";
          return result;
        },
        transcribe: async (wav) => {
          const result = await window.skydiveHud?.voiceTranscribe(wav);
          if (!result?.ok) throw new Error(result?.error || "Local speech recognition failed.");
          return result;
        },
        onLevel: setWaveLevel,
      } : {}),
      onState: (state) => {
        micEnabled = state.active;
        updateOrbState();
        if (state.phase === "error") setStatus(state.error, "error");
        else if (!isWorking && state.phase === "starting") setStatus(localWhisper ? "Loading local speech model and microphone…" : "Starting microphone…", "listening");
        else if (state.listening) {
          if (!localWhisper) modelTag.textContent = "System speech recognition";
          if (!isWorking) setStatus(localWhisper ? "Listening with automatic multilingual detection — speak or switch languages naturally" : "Listening — speak a command or type above", "listening");
        }
        else if (!isWorking && state.phase === "idle") {
          modelTag.textContent = localWhisper ? "Whisper Turbo · Local" : "System speech recognition";
          setStatus("Mic muted — type a command or click mic", "muted");
        }
      },
      onResult: (event) => {
        let interim = "";
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) finalText += piece;
          else interim += piece;
        }
        if (interim.trim() && !isWorking) {
          cmdInput.value = interim.trim();
          setStatus(`Hearing: "${interim.trim()}"`, "listening");
        }
        if (!finalText.trim()) return;
        const spoken = finalText.trim();
        cmdInput.value = "";
        if (/^(?:stop|cancel|abort|never\s*mind)$/i.test(spoken)) {
          window.skydiveHud?.stop();
        } else if (/^clear(?:\s+(?:screen|drawings|annotations))?$/i.test(spoken)) {
          window.skydiveHud?.clearDrawings();
          setStatus("Cleared screen drawings", "listening");
        } else {
          submitGoal(spoken);
        }
      },
    });
  }
  voiceSession.start();
}

function stopSpeechRecognition() {
  voiceSession?.stop();
  micEnabled = false;
  setWaveLevel(0);
}

btnMic.addEventListener("click", () => {
  if (voiceSession?.active) stopSpeechRecognition();
  else startSpeechRecognition();
});

btnWatch.addEventListener("click", () => toggleReplyWatch());

modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    executionMode = btn.dataset.mode || "act";
    modeManuallySelected = true;
    modeButtons.forEach((b) => b.classList.toggle("active", b === btn));
    setStatus(`Mode: ${executionMode.toUpperCase()} — ready`, micEnabled ? "listening" : "muted");
  });
});

cmdForm.addEventListener("submit", (e) => {
  e.preventDefault();
  submitGoal(cmdInput.value);
});

btnClear.addEventListener("click", () => {
  window.skydiveHud?.clearDrawings();
  setStatus("Cleared drawings & on-screen text", micEnabled ? "listening" : "muted");
});

btnStop.addEventListener("click", () => {
  window.skydiveHud?.stop();
  isWorking = false;
  approvalBar.classList.add("hidden");
  updateOrbState();
  setStatus("Stopped", micEnabled ? "listening" : "muted");
});

btnClose.addEventListener("click", () => {
  stopSpeechRecognition();
  window.skydiveHud?.closeHud(true);
});

btnApprove.addEventListener("click", () => {
  approvalBar.classList.add("hidden");
  window.skydiveHud?.approve(true);
  setStatus("Approved — executing...", "working");
});

btnDeny.addEventListener("click", () => {
  approvalBar.classList.add("hidden");
  window.skydiveHud?.approve(false);
  setStatus("Denied action", micEnabled ? "listening" : "muted");
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (isWorking) {
      window.skydiveHud?.stop();
    } else {
      window.skydiveHud?.clearDrawings();
    }
  }
});

if (window.skydiveHud) {
  window.skydiveHud.getSettings?.().then((s) => {
    if (s?.activeModel) {
      const short = String(s.activeModel).split(":").slice(-1)[0];
      modelTag.textContent = short.slice(0, 26);
    }
  });

  window.skydiveHud.onEvent((evt) => {
    if (!evt) return;
    if (evt.type === "screen_watch_status") {
      replyWatchActive = Boolean(evt.active);
      btnWatch.classList.toggle("active", replyWatchActive);
      btnWatch.title = replyWatchActive ? "Stop watching for new replies" : "Watch screen for new replies";
      if (!replyWatchActive && !replySuggestions.length) window.skydiveHud?.setReplyPanelVisible(false);
      if (evt.message) setStatus(evt.message, evt.active ? "listening" : "muted");
    } else if (evt.type === "reply_suggestions") {
      showReplySuggestions(evt);
    } else if (evt.type === "started") {
      isWorking = true;
      approvalBar.classList.add("hidden");
      updateOrbState();
      setStatus(`Skydive: ${evt.goal}`, "working");
    } else if (evt.type === "phase") {
      isWorking = true;
      updateOrbState();
      setStatus(`Step ${evt.step}: ${evt.message}`, "working");
    } else if (evt.type === "action_planned") {
      setStatus(evt.step?.caption || evt.step?.action || "Acting...", "working");
    } else if (evt.type === "approval_required") {
      approvalText.textContent = evt.step?.caption || `${evt.step?.action || "Action"} requires approval`;
      approvalBar.classList.remove("hidden");
      setStatus("Waiting for your approval...", "working");
    } else if (evt.type === "action_done") {
      approvalBar.classList.add("hidden");
      setStatus(evt.outcome || "Step complete", "working");
    } else if (evt.type === "completed") {
      isWorking = false;
      approvalBar.classList.add("hidden");
      updateOrbState();
      setStatus(evt.summary || "Done — listening for next command", micEnabled ? "listening" : "muted");
    } else if (evt.type === "error") {
      isWorking = false;
      approvalBar.classList.add("hidden");
      updateOrbState();
      setStatus(`Error: ${evt.error}`, "error");
    } else if (evt.type === "status") {
      isWorking = Boolean(evt.running);
      updateOrbState();
      if (!isWorking && evt.message) {
        setStatus(evt.message, micEnabled ? "listening" : "muted");
      }
    }
  });

  window.skydiveHud.onHudState((state) => {
    if (state?.mode) {
      executionMode = state.mode;
      modeManuallySelected = false;
      modeButtons.forEach((b) => b.classList.toggle("active", b.dataset.mode === executionMode));
    }
    if (state?.startListening === true) startSpeechRecognition();
    else if (state?.startListening === false) stopSpeechRecognition();
    if (state?.focusInput) {
      cmdInput.focus();
    }
  });
}

window.addEventListener("beforeunload", stopSpeechRecognition);
updateOrbState();
setStatus("Ready — type a command or start the microphone", "muted");
document.documentElement.dataset.skydiveHudReady = "true";
