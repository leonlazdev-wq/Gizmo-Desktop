(function (root) {
  const SAMPLE_RATE = 16000;
  const FRAME_SAMPLES = 320;
  const AUDIO_PROCESSOR_BUFFER_SIZE = 2048;
  const MAX_UTTERANCE_SAMPLES = 20 * SAMPLE_RATE;

  function downsample(input, inputRate) {
    if (inputRate === SAMPLE_RATE) return new Float32Array(input);
    const ratio = inputRate / SAMPLE_RATE;
    const output = new Float32Array(Math.max(1, Math.floor(input.length / ratio)));
    for (let i = 0; i < output.length; i++) {
      const position = i * ratio;
      const left = Math.min(input.length - 1, Math.floor(position));
      const right = Math.min(input.length - 1, left + 1);
      const mix = position - left;
      output[i] = input[left] * (1 - mix) + input[right] * mix;
    }
    return output;
  }

  // ScriptProcessor callbacks rarely contain an exact multiple of the
  // resampling ratio. Keep the interpolation phase and last source samples
  // across callbacks so fractional output at a callback boundary is not lost.
  function downsampleStreaming(input, inputRate, state = {}) {
    if (inputRate === SAMPLE_RATE) {
      state.pending = new Float32Array(0);
      state.position = 0;
      return new Float32Array(input);
    }
    if (!Number.isFinite(inputRate) || inputRate <= 0) return new Float32Array(0);
    const ratio = inputRate / SAMPLE_RATE;
    const previous = state.pending || new Float32Array(0);
    const samples = previous.length
      ? (() => {
          const joined = new Float32Array(previous.length + input.length);
          joined.set(previous);
          joined.set(input, previous.length);
          return joined;
        })()
      : input;
    const output = [];
    let position = Number.isFinite(state.position) ? state.position : 0;
    const last = samples.length - 1;

    while (position <= last + 1e-8) {
      const left = Math.floor(position);
      const mix = position - left;
      if (mix > 1e-8 && left + 1 > last) break;
      const right = Math.min(last, left + 1);
      output.push(samples[left] * (1 - mix) + samples[right] * mix);
      position += ratio;
    }

    const consumed = Math.min(samples.length, Math.max(0, Math.floor(position)));
    state.pending = new Float32Array(samples.subarray(consumed));
    state.position = position - consumed;
    return new Float32Array(output);
  }

  function encodeWav(frames) {
    const length = frames.reduce((total, frame) => total + frame.length, 0);
    const buffer = new ArrayBuffer(44 + length * 2);
    const view = new DataView(buffer);
    const write = (offset, value) => {
      for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };
    write(0, "RIFF");
    view.setUint32(4, 36 + length * 2, true);
    write(8, "WAVE");
    write(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, "data");
    view.setUint32(40, length * 2, true);
    let offset = 44;
    for (const frame of frames) {
      for (const sample of frame) {
        const clipped = Math.max(-1, Math.min(1, sample));
        view.setInt16(offset, clipped < 0 ? clipped * 32768 : clipped * 32767, true);
        offset += 2;
      }
    }
    return new Uint8Array(buffer);
  }

  class WhisperVoiceSession {
    constructor({ prepare = () => Promise.resolve({ ok: true }), transcribe = () => Promise.reject(new Error("Local speech is unavailable.")),
      onState = () => {}, onResult = () => {}, onLevel = () => {}, mediaDevices = root.navigator?.mediaDevices,
      AudioContextType = root.AudioContext || root.webkitAudioContext, now = () => Date.now(),
      interimEveryMs = 1000, silenceMs = 420, minInterimSamples = SAMPLE_RATE * 1.2 } = {}) {
      Object.assign(this, { prepare, transcribe, onState, onResult, onLevel, mediaDevices, AudioContextType,
        now, interimEveryMs, silenceMs, minInterimSamples });
      this.active = false;
      this.generation = 0;
      this.stream = null;
      this.context = null;
      this.source = null;
      this.processor = null;
      this.preRoll = [];
      this.utterance = [];
      this.hasSpeech = false;
      this.inflight = false;
      this.pendingFinal = false;
      this.finalRequested = false;
      this.finalConsumedFrames = 0;
      this.speechAfterFinalAt = 0;
      this.lastSpeechAt = 0;
      this.lastRequestAt = 0;
      this.noiseFloor = 0.004;
      this.resampleState = { pending: new Float32Array(0), position: 0 };
      this.frameRemainder = new Float32Array(0);
    }

    state(phase, error = "") {
      this.onState({ phase, active: this.active, listening: phase === "listening", error });
    }

    async start() {
      if (this.active) return;
      this.active = true;
      const generation = ++this.generation;
      this.state("starting");
      try {
        if (!this.mediaDevices?.getUserMedia || !this.AudioContextType) {
          throw new Error("This build cannot access microphone audio. Type a command or install the current Gizmo Desktop version.");
        }
        const microphone = this.mediaDevices.getUserMedia({ audio: {
          channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
        } }).then((stream) => {
          if (!this.active || generation !== this.generation) {
            stream.getTracks().forEach((track) => track.stop());
          } else {
            this.stream = stream;
          }
          return stream;
        });
        await Promise.all([microphone, Promise.resolve().then(() => this.prepare())]);
        if (!this.active || generation !== this.generation) {
          if (this.stream) this._release();
          return;
        }
        const stream = this.stream;
        this.context = new this.AudioContextType({ latencyHint: "interactive" });
        await this.context.resume();
        this.source = this.context.createMediaStreamSource(stream);
        this.processor = this.context.createScriptProcessor(AUDIO_PROCESSOR_BUFFER_SIZE, 1, 1);
        this.processor.onaudioprocess = (event) => {
          event.outputBuffer.getChannelData(0).fill(0);
          this._audio(event.inputBuffer.getChannelData(0));
        };
        this.source.connect(this.processor);
        this.processor.connect(this.context.destination);
        this.state("listening");
      } catch (error) {
        if (generation === this.generation) this.fail(error?.message || "Local speech recognition could not start.");
      }
    }

    _audio(raw) {
      if (!this.active || !this.context) return;
      const samples = downsampleStreaming(raw, this.context.sampleRate, this.resampleState);
      const combined = new Float32Array(this.frameRemainder.length + samples.length);
      combined.set(this.frameRemainder);
      combined.set(samples, this.frameRemainder.length);
      const fullLength = Math.floor(combined.length / FRAME_SAMPLES) * FRAME_SAMPLES;
      this.frameRemainder = new Float32Array(combined.subarray(fullLength));
      for (let start = 0; start < fullLength; start += FRAME_SAMPLES) {
        const frame = combined.slice(start, start + FRAME_SAMPLES);
        let energy = 0;
        for (const sample of frame) energy += sample * sample;
        const rms = Math.sqrt(energy / frame.length);
        const time = this.now();
        this.onLevel(Math.min(1, rms * 9));

        if (!this.hasSpeech) {
          this.preRoll.push(frame);
          while (this.preRoll.reduce((total, item) => total + item.length, 0) > SAMPLE_RATE * 0.5) this.preRoll.shift();
          if (rms > Math.max(0.009, this.noiseFloor * 2.4)) {
            this.hasSpeech = true;
            this.utterance = this.preRoll.slice();
            this.lastSpeechAt = time;
            this.finalRequested = false;
          } else {
            this.noiseFloor = this.noiseFloor * 0.97 + rms * 0.03;
          }
        } else {
          this.utterance.push(frame);
          if (rms > Math.max(0.009, this.noiseFloor * 2.4)) {
            this.lastSpeechAt = time;
            if (this.finalRequested && this.inflight) this.speechAfterFinalAt = time;
          }
        }

        const sampleCount = this.utterance.reduce((total, item) => total + item.length, 0);
        if (this.hasSpeech && sampleCount >= MAX_UTTERANCE_SAMPLES) this._requestFinal();
        else if (this.hasSpeech && time - this.lastSpeechAt >= this.silenceMs) this._requestFinal();
        // Very short Whisper windows can guess the wrong language and show a
        // translated or heavily revised fragment. Wait for enough phonetic
        // context, then refresh while the person is still speaking.
        else if (this.hasSpeech && sampleCount >= this.minInterimSamples && time - this.lastRequestAt >= this.interimEveryMs) {
          this._transcribe(false);
        }
      }
    }

    _requestFinal() {
      if (this.finalRequested || !this.hasSpeech) return;
      if (this.frameRemainder.length) {
        this.utterance.push(this.frameRemainder);
        this.frameRemainder = new Float32Array(0);
      }
      if (this.inflight) {
        this.pendingFinal = true;
        return;
      }
      this.finalRequested = true;
      this._transcribe(true);
    }

    _transcribe(final) {
      if (!this.active || this.inflight || !this.utterance.length) return;
      const generation = this.generation;
      const audio = encodeWav(this.utterance);
      const consumedFrames = this.utterance.length;
      if (final) {
        this.finalConsumedFrames = consumedFrames;
        this.speechAfterFinalAt = 0;
      }
      this.inflight = true;
      this.lastRequestAt = this.now();
      Promise.resolve(this.transcribe(audio)).then((result) => {
        if (generation !== this.generation || !this.active) return;
        const transcript = String(result?.text || "").trim();
        if (transcript) {
          const item = [{ transcript }];
          item.isFinal = final;
          this.onResult({ resultIndex: 0, results: [item] });
        }
      }).catch((error) => {
        if (generation === this.generation && this.active) this.fail(error?.message || "Local speech recognition failed.");
      }).finally(() => {
        if (generation !== this.generation) return;
        this.inflight = false;
        if (final && this.finalRequested) {
          const remainingFrames = this.utterance.slice(this.finalConsumedFrames);
          let nextSpeechAt = this.speechAfterFinalAt;
          if (this.frameRemainder.length) {
            let energy = 0;
            for (const sample of this.frameRemainder) energy += sample * sample;
            const rms = Math.sqrt(energy / this.frameRemainder.length);
            if (rms > Math.max(0.009, this.noiseFloor * 2.4)) {
              nextSpeechAt ||= this.now();
              remainingFrames.push(this.frameRemainder);
            }
            this.frameRemainder = new Float32Array(0);
          }
          this.finalConsumedFrames = 0;
          this.speechAfterFinalAt = 0;
          this.finalRequested = false;
          if (nextSpeechAt && remainingFrames.length) {
            this.utterance = remainingFrames;
            this.preRoll = [];
            this.hasSpeech = true;
            this.lastSpeechAt = nextSpeechAt;
            if (this.now() - nextSpeechAt >= this.silenceMs) this._requestFinal();
          } else {
            this.utterance = [];
            this.preRoll = [];
            this.hasSpeech = false;
            this.lastSpeechAt = 0;
          }
        }
        if (this.pendingFinal && this.active) {
          this.pendingFinal = false;
          this.finalRequested = true;
          this._transcribe(true);
        }
      });
    }

    fail(message) {
      this.active = false;
      this._release();
      this.state("error", message);
    }

    _release() {
      if (this.processor) {
        this.processor.onaudioprocess = null;
        try { this.processor.disconnect(); } catch { /* Already disconnected. */ }
      }
      try { this.source?.disconnect(); } catch { /* Already disconnected. */ }
      this.stream?.getTracks().forEach((track) => track.stop());
      this.context?.close().catch(() => {});
      this.processor = this.source = this.stream = this.context = null;
      this.preRoll = [];
      this.utterance = [];
      this.hasSpeech = false;
      this.inflight = false;
      this.pendingFinal = false;
      this.finalRequested = false;
      this.finalConsumedFrames = 0;
      this.speechAfterFinalAt = 0;
      this.resampleState = { pending: new Float32Array(0), position: 0 };
      this.frameRemainder = new Float32Array(0);
      this.onLevel(0);
    }

    stop() {
      this.active = false;
      this.generation++;
      this._release();
      this.state("idle");
    }
  }

  root.GizmoWhisperVoiceSession = WhisperVoiceSession;
  root.GizmoWhisperAudio = { downsample, downsampleStreaming, encodeWav };
  if (typeof module !== "undefined" && module.exports) module.exports = { WhisperVoiceSession, downsample, downsampleStreaming, encodeWav };
})(globalThis);
