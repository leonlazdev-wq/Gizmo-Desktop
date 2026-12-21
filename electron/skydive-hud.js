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
let micEnabled = true;
let isWorking = false;
let recognition = null;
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
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
    setWaveLevel(0);
  }
}

function stopMicVisualizer() {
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

function submitGoal(rawText) {
  const cleaned = stripWakePrefix(rawText) || String(rawText || "").trim();
  if (!cleaned) return;
  cmdInput.value = "";
  isWorking = true;
  updateOrbState();
  setStatus(`Running: ${cleaned}`, "working");
  window.skydiveHud?.run({ goal: cleaned, executionMode });
}

function startSpeechRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    setStatus("Voice API unavailable — type any Skydive command above", "muted");
    micEnabled = false;
    updateOrbState();
    return;
  }
  if (recognition) return;

  const rec = new SpeechRec();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = navigator.language || "en-US";

  rec.onresult = (event) => {
    if (!micEnabled) return;
    let interim = "";
    let finalText = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const piece = event.results[i][0]?.transcript || "";
      if (event.results[i].isFinal) finalText += piece;
      else interim += piece;
    }
    if (interim.trim()) {
      setStatus(`Hearing: "${interim.trim()}"`, "listening");
    }
    if (finalText.trim()) {
      const spoken = finalText.trim();
      if (/^(?:stop|cancel|abort|never\s*mind)$/i.test(spoken)) {
        window.skydiveHud?.stop();
        return;
      }
      if (/^clear(?:\s+(?:screen|drawings|annotations))?$/i.test(spoken)) {
        window.skydiveHud?.clearDrawings();
        setStatus("Cleared screen drawings", "listening");
        return;
      }
      submitGoal(spoken);
    }
  };

  rec.onerror = (err) => {
    if (err?.error === "not-allowed" || err?.error === "service-not-allowed") {
      micEnabled = false;
      updateOrbState();
      setStatus("Microphone blocked — type your command above", "error");
    }
  };

  rec.onend = () => {
    recognition = null;
    if (micEnabled) {
      setTimeout(() => {
        if (micEnabled) startSpeechRecognition();
      }, 320);
    }
  };

  recognition = rec;
  try {
    rec.start();
    startMicVisualizer();
    if (!isWorking) {
      setStatus('Listening — say e.g. "Minimize Codeium" or "Draw an arrow..."', "listening");
    }
  } catch {
    recognition = null;
  }
}

function stopSpeechRecognition() {
  if (recognition) {
    const r = recognition;
    recognition = null;
    try {
      r.onend = null;
      r.stop();
    } catch {
      // Ignore
    }
  }
  stopMicVisualizer();
}

btnMic.addEventListener("click", () => {
  micEnabled = !micEnabled;
  updateOrbState();
  if (micEnabled) {
    startSpeechRecognition();
  } else {
    stopSpeechRecognition();
    setStatus("Mic muted — type a command or click mic to speak", "muted");
  }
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
    if (state?.startListening && !micEnabled) {
      micEnabled = true;
      updateOrbState();
      startSpeechRecognition();
    }
    if (state?.focusInput) {
      cmdInput.focus();
    }
  });
}

updateOrbState();
startSpeechRecognition();
