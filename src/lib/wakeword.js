/**
 * Real-time "Hey Gizmo" wake-word & voice command engine.
 * Uses Web Speech API (available in Electron Chromium) for low-latency
 * transcript detection + Web Audio API analyser for smooth audio bars.
 */

export function parseWakeCommand(transcript, wakeWord = "hey gizmo") {
  const raw = String(transcript || "").trim();
  if (!raw) return { matched: false, command: "" };
  const lower = raw.toLowerCase();
  const wake = String(wakeWord || "hey gizmo").trim().toLowerCase();
  const variants = [wake, "hey gizmo", "ok gizmo", "okay gizmo", "hi gizmo", "gizmo"];

  for (const phrase of variants) {
    if (!phrase) continue;
    const idx = lower.indexOf(phrase);
    if (idx !== -1) {
      const rest = raw
        .slice(idx + phrase.length)
        .replace(/^[\s,.:;!?-]+/, "")
        .trim();
      return { matched: true, command: rest, raw };
    }
  }
  return { matched: false, command: "" };
}

export class VoiceWakeController {
  constructor({ wakeWord = "hey gizmo", onTranscript, onCommand, onLevel, onState }) {
    this.wakeWord = wakeWord;
    this.onTranscript = onTranscript || (() => {});
    this.onCommand = onCommand || (() => {});
    this.onLevel = onLevel || (() => {});
    this.onState = onState || (() => {});
    this.recognition = null;
    this.running = false;
    this.requireWakeWord = true;
    this._stream = null;
    this._audioCtx = null;
    this._raf = null;
  }

  static isSupported() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  async _startMeter() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this._stream = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      this._audioCtx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!this.running) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / Math.max(1, data.length) / 255;
        this.onLevel(Math.min(1, avg * 2.4));
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    } catch {
      // Meter is optional; speech recognition may still work
    }
  }

  _stopMeter() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    if (this._stream) {
      this._stream.getTracks().forEach((t) => t.stop());
      this._stream = null;
    }
    if (this._audioCtx) {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
    this.onLevel(0);
  }

  start({ requireWakeWord = true } = {}) {
    if (this.running) return true;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      this.onState({
        listening: false,
        error: "Browser speech recognition is unavailable in this build. Use text input or configure Local Whisper in Settings.",
      });
      return false;
    }

    this.requireWakeWord = requireWakeWord;
    this.running = true;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript || "";
        if (res.isFinal) {
          this.onTranscript(text, true);
          if (!this.requireWakeWord) {
            const clean = text.trim();
            if (clean) this.onCommand(clean);
          } else {
            const parsed = parseWakeCommand(text, this.wakeWord);
            if (parsed.matched && parsed.command) {
              this.onCommand(parsed.command);
            } else if (parsed.matched) {
              // User just said "Hey Gizmo" — switch to capturing the next phrase directly
              this.requireWakeWord = false;
              this.onState({ listening: true, awake: true, error: "" });
            }
          }
        } else {
          interim += text;
        }
      }
      if (interim) this.onTranscript(interim, false);
    };

    rec.onerror = (evt) => {
      if (evt.error === "no-speech" || evt.error === "aborted") return;
      this.onState({ listening: false, error: `Voice error: ${evt.error}` });
    };

    rec.onend = () => {
      if (this.running) {
        try {
          rec.start();
        } catch {
          this.running = false;
          this._stopMeter();
          this.onState({ listening: false, awake: false, error: "" });
        }
      }
    };

    this.recognition = rec;
    try {
      rec.start();
      this._startMeter();
      this.onState({ listening: true, awake: !requireWakeWord, error: "" });
      return true;
    } catch (err) {
      this.running = false;
      this.onState({ listening: false, error: err.message });
      return false;
    }
  }

  stop() {
    this.running = false;
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // Ignore
      }
      this.recognition = null;
    }
    this._stopMeter();
    this.onState({ listening: false, awake: false, error: "" });
  }
}
