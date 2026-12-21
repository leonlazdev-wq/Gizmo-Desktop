const btnMic = document.getElementById("btn-mic");
const btnClear = document.getElementById("btn-clear");
const btnStop = document.getElementById("btn-stop");
const btnClose = document.getElementById("btn-close");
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

let executionMode = "act";
let micEnabled = false;
let isWorking = false;
let voiceSession = null;
let micGeneration = 0;
let audioCtx = null;
let mediaStream = null;
let rafId = null;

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

async function startMicVisualizer() {
  if (!navigator.mediaDevices?.getUserMedia || mediaStream) return;
  const generation = ++micGeneration;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (generation !== micGeneration || !micEnabled) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    mediaStream = stream;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = audioCtx.createMediaStreamSource(mediaStream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!micEnabled) {
        setWaveLevel(0);
      } else {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setWaveLevel(Math.min(1, avg / 55));
      }
      rafId = requestAnimationFrame(tick);
    };
    tick();
  } catch {
    stopMicVisualizer();
  }
}

function stopMicVisualizer() {
  micGeneration++;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  setWaveLevel(0);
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
  if (isWorking) {
    setStatus("A task is running. Stop it before starting another.", "working");
    return;
  }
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

function startSpeechRecognition() {
  if (!voiceSession) {
    voiceSession = new window.GizmoVoiceSession({
      onState: (state) => {
        micEnabled = state.active;
        updateOrbState();
        if (state.listening) startMicVisualizer();
        else stopMicVisualizer();
        if (state.phase === "error") setStatus(state.error, "error");
        else if (!isWorking && state.phase === "starting") setStatus("Starting microphone...", "listening");
        else if (!isWorking && state.phase === "retrying") setStatus(state.error || "Reconnecting microphone...", "muted");
        else if (!isWorking && state.listening) setStatus("Listening — speak a command or type above", "listening");
        else if (!isWorking && state.phase === "idle") setStatus("Mic muted — type a command or click mic", "muted");
      },
      onResult: (event) => {
        let interim = "";
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) finalText += piece;
          else interim += piece;
        }
        if (interim.trim() && !isWorking) setStatus(`Hearing: "${interim.trim()}"`, "listening");
        if (!finalText.trim()) return;
        const spoken = finalText.trim();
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
  stopMicVisualizer();
}

btnMic.addEventListener("click", () => {
  if (voiceSession?.active) stopSpeechRecognition();
  else startSpeechRecognition();
});

modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    executionMode = btn.dataset.mode || "act";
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
    if (evt.type === "started") {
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
