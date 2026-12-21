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

// The HUD uses the same restart and permission handling.
import "../../electron/skydive/voice-session.js";

export class VoiceWakeController {
  constructor({ wakeWord = "hey gizmo", onTranscript = () => {}, onCommand = () => {},
    onLevel = () => {}, onState = () => {} } = {}) {
    Object.assign(this, { wakeWord, onTranscript, onCommand, onLevel, onState });
    this.running = false;
    this.requireWakeWord = true;
    this.wakeRequired = true;
    this._stream = null;
    this._audioCtx = null;
    this._raf = null;
    this._meterGeneration = 0;
    this.session = new globalThis.GizmoVoiceSession({
      onState: (state) => {
        this.running = state.active;
        if (state.listening) this._startMeter();
        else this._stopMeter();
        this.onState({ ...state, awake: state.listening && !this.requireWakeWord });
      },
      onResult: (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || "";
          if (!result.isFinal) { interim += text; continue; }
          this.onTranscript(text, true);
          const parsed = this.requireWakeWord ? parseWakeCommand(text, this.wakeWord) :
            { matched: true, command: text.trim() };
          if (parsed.matched && parsed.command) {
            this.requireWakeWord = this.wakeRequired;
            this.onCommand(parsed.command);
          } else if (parsed.matched) {
            this.requireWakeWord = false;
            this.onState({ phase: "listening", active: true, listening: true, awake: true, error: "" });
          }
        }
        if (interim) this.onTranscript(interim, false);
      },
    });
  }

  static isSupported() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  async _startMeter() {
    if (this._stream || !navigator.mediaDevices?.getUserMedia) return;
    const generation = ++this._meterGeneration;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!this.running || generation !== this._meterGeneration) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this._stream = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      this._audioCtx = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!this.running) return;
        analyser.getByteFrequencyData(data);
        this.onLevel(Math.min(1, data.reduce((sum, value) => sum + value, 0) / data.length / 255 * 2.4));
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    } catch { /* The microphone meter is optional. */ }
  }

  _stopMeter() {
    this._meterGeneration++;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    this._stream?.getTracks().forEach((track) => track.stop());
    this._stream = null;
    this._audioCtx?.close().catch(() => {});
    this._audioCtx = null;
    this.onLevel(0);
  }

  start({ requireWakeWord = true } = {}) {
    this.wakeRequired = this.requireWakeWord = requireWakeWord;
    this.session.start();
    return this.session.active;
  }

  stop() {
    this.session.stop();
  }
}
