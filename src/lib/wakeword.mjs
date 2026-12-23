/**
 * Real-time "Hey Gizmo" wake-word & voice command engine.
 * Uses local Vulkan Whisper on Linux and the Chromium speech fallback elsewhere.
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

export function appendDictatedText(current, transcript) {
  const left = String(current || "").trimEnd();
  const right = String(transcript || "").trim();
  if (!right) return left;
  return left ? `${left} ${right}` : right;
}

// The HUD uses the same restart and permission handling.
import "../../electron/skydive/voice-session.js";
import "../../electron/skydive/whisper-voice-session.js";

export class VoiceWakeController {
  constructor({ wakeWord = "hey gizmo", onTranscript = () => {}, onCommand = () => {},
    onLevel = () => {}, onState = () => {} } = {}) {
    Object.assign(this, { wakeWord, onTranscript, onCommand, onLevel, onState });
    this.running = false;
    this.requireWakeWord = true;
    this.wakeRequired = true;
    const shared = {
      onState: (state) => {
        this.running = state.active;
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
    };
    if (window.gizmo?.platform === "linux") {
      this.session = new globalThis.GizmoWhisperVoiceSession({
        ...shared,
        prepare: async () => {
          const result = await window.gizmo?.skydiveVoiceReady();
          if (!result?.ok) throw new Error(result?.error || "Local multilingual speech could not start.");
          return result;
        },
        transcribe: async (wav) => {
          const result = await window.gizmo?.skydiveVoiceTranscribe(wav);
          if (!result?.ok) throw new Error(result?.error || "Local speech recognition failed.");
          return result;
        },
        onLevel: this.onLevel,
      });
    } else {
      this.session = new globalThis.GizmoVoiceSession(shared);
    }
  }

  static isSupported() {
    return Boolean(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));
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
