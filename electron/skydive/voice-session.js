// Shared by the Skydive HUD and the main desktop window.
(function (root) {
  const messages = {
    "not-allowed": "Microphone permission was denied. Allow microphone access and try again, or type a command.",
    "service-not-allowed": "Speech recognition is unavailable in this session. Type a command or try again.",
    "language-not-supported": "The selected speech language is unavailable. Type a command or change the system language.",
    "audio-capture": "No microphone is available. Check your input device or type a command.",
    network: "Speech recognition could not connect. Check your connection or type a command.",
  };

  class VoiceSession {
    constructor({ getRecognition = () => root.SpeechRecognition || root.webkitSpeechRecognition,
      language = () => root.navigator?.language || "en-US", onState = () => {}, onResult = () => {},
      setTimer = (fn, delay) => setTimeout(fn, delay), clearTimer = (id) => clearTimeout(id) } = {}) {
      Object.assign(this, { getRecognition, language, onState, onResult, setTimer, clearTimer });
      this.active = false;
      this.recognition = null;
      this.timer = null;
      this.watchdog = null;
      this.stableTimer = null;
      this.failures = 0;
    }

    state(phase, error = "") {
      this.onState({ phase, active: this.active, listening: phase === "listening", error });
    }

    release() {
      this.clearTimer(this.timer);
      this.clearTimer(this.watchdog);
      this.clearTimer(this.stableTimer);
      this.timer = this.watchdog = this.stableTimer = null;
      const rec = this.recognition;
      this.recognition = null;
      if (rec) {
        rec.onstart = rec.onresult = rec.onerror = rec.onend = null;
        try { rec.abort(); } catch { /* Already ended. */ }
      }
    }

    fail(message) {
      this.active = false;
      this.release();
      this.state("error", message);
    }

    retry(rec, error = "", countFailure = true) {
      if (!this.active || (rec && this.recognition !== rec)) return;
      this.release();
      if (countFailure) this.failures++;
      if (this.failures >= 3) {
        this.fail(error || "Speech recognition could not start. Type a command or try the microphone again.");
        return;
      }
      this.state("retrying", error);
      if (this.active) this.timer = this.setTimer(() => this.begin(), countFailure ? 500 * 2 ** (this.failures - 1) : 450);
    }

    begin() {
      if (!this.active) return;
      const Recognition = this.getRecognition();
      if (!Recognition) {
        this.fail("Speech recognition is unavailable in this build. Type a command instead.");
        return;
      }
      let rec;
      try {
        rec = new Recognition();
        this.recognition = rec;
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = this.language();
        let started = false;
        let startedAt = 0;
        rec.onstart = () => {
          if (this.recognition !== rec || !this.active) return;
          started = true;
          startedAt = Date.now();
          this.clearTimer(this.watchdog);
          this.watchdog = null;
          this.stableTimer = this.setTimer(() => {
            if (this.recognition === rec) this.failures = 0;
          }, 10000);
          this.state("listening");
        };
        rec.onresult = (event) => {
          if (this.recognition !== rec || !this.active) return;
          this.failures = 0;
          this.onResult(event);
        };
        rec.onerror = (event) => {
          if (this.recognition !== rec || !this.active) return;
          const code = event?.error || "unknown";
          if (["not-allowed", "service-not-allowed", "language-not-supported"].includes(code)) {
            this.fail(messages[code]);
          } else {
            const normalSilence = code === "no-speech" && started && Date.now() - startedAt >= 1000;
            this.retry(rec, messages[code] || "Speech recognition stopped. You can type a command.", !normalSilence);
          }
        };
        rec.onend = () => this.retry(rec, "Speech recognition ended repeatedly. Try the microphone again or type a command.",
          !started || Date.now() - startedAt < 1000);
        this.state("starting");
        this.watchdog = this.setTimer(() => this.retry(rec, "Microphone startup timed out. Type a command or try again."), 8000);
        rec.start();
      } catch {
        this.retry(rec, "Speech recognition could not start. Type a command or try again.");
      }
    }

    start() {
      if (this.active) return;
      this.active = true;
      this.failures = 0;
      this.begin();
    }

    stop() {
      this.active = false;
      this.release();
      this.state("idle");
    }
  }

  root.GizmoVoiceSession = VoiceSession;
  if (typeof module !== "undefined" && module.exports) module.exports = { VoiceSession };
})(globalThis);
