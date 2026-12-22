import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const {
  LocalWhisperServer,
  MODEL_FILE,
  MODEL_SIZE,
} = require("../electron/skydive/local-whisper-server.js");
const { WhisperVoiceSession, downsample, downsampleStreaming, encodeWav } = require("../electron/skydive/whisper-voice-session.js");
const { ReplyWatcher, changedRatio } = require("../electron/skydive/reply-watcher.js");
const { createScreenReplyService } = require("../electron/skydive/screen-replies.js");
const { parseReplyAction } = require("../electron/skydive/reply-command.js");

test("local Whisper runtime starts once, requests automatic language detection and stops cleanly", async () => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-whisper-test-"));
  try {
    const root = path.join(homeDir, ".gizmo-desktop", "speech");
    const binaryName = process.platform === "win32" ? "whisper-server.exe" : "whisper-server";
    const binary = path.join(root, "whisper.cpp", "build-vulkan-gcc", "bin", binaryName);
    const model = path.join(root, "models", MODEL_FILE);
    fs.mkdirSync(path.dirname(binary), { recursive: true });
    fs.mkdirSync(path.dirname(model), { recursive: true });
    fs.writeFileSync(binary, "binary");
    fs.closeSync(fs.openSync(model, "w"));
    fs.truncateSync(model, MODEL_SIZE);
    let spawned = 0;
    let stopped = 0;
    let requestBody;
    const manager = new LocalWhisperServer({
      homeDir,
      spawnProcess: () => {
        spawned++;
        const child = new EventEmitter();
        child.stderr = new EventEmitter();
        child.exitCode = null;
        child.killed = false;
        child.kill = () => { stopped++; child.killed = true; child.exitCode = 0; return true; };
        return child;
      },
      getPort: async () => 18777,
      connect: async () => true,
      fetchImpl: async (url, options) => {
        requestBody = { url, form: options.body };
        return Response.json({ text: " hej there " });
      },
    });
    const [readyA, readyB] = await Promise.all([manager.ensureReady(), manager.ensureReady()]);
    assert.equal(readyA.ok, true);
    assert.equal(readyB.ok, true);
    assert.equal(spawned, 1);
    const result = await manager.transcribe(Buffer.alloc(2048));
    assert.equal(result.text, "hej there");
    assert.equal(requestBody.url, "http://127.0.0.1:18777/inference");
    assert.equal(requestBody.form.get("language"), "auto");
    assert.equal(requestBody.form.get("translate"), "false");
    assert.equal(requestBody.form.get("response_format"), "json");
    manager.stop();
    assert.equal(stopped, 1);
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});

test("local Whisper runtime gives a Fedora install command when the model or server is missing", async () => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-whisper-missing-"));
  try {
    const manager = new LocalWhisperServer({ homeDir });
    assert.equal(manager.isInstalled(), false);
    await assert.rejects(manager.ensureReady(), /bash scripts\/install-skydive-speech\.sh/);
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});

test("microphone audio is downsampled and encoded as 16 kHz mono PCM WAV", () => {
  assert.equal(downsample(new Float32Array(480), 48000).length, 160);
  const wav = encodeWav([new Float32Array([0, 0.5, -0.5])]);
  const view = new DataView(wav.buffer);
  assert.equal(Buffer.from(wav.slice(0, 4)).toString(), "RIFF");
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(40, true), 6);
});

test("streaming Whisper resampling preserves callback-boundary samples at common device rates", () => {
  for (const inputRate of [48000, 44100]) {
    const state = { pending: new Float32Array(0), position: 0 };
    let outputSamples = 0;
    for (let callback = 0; callback < 10; callback++) {
      outputSamples += downsampleStreaming(new Float32Array(2048).fill(0.1), inputRate, state).length;
    }
    assert.equal(outputSamples, Math.ceil(2048 * 10 * 16000 / inputRate), `${inputRate} Hz resampling`);

    const session = new WhisperVoiceSession({ minInterimSamples: Number.POSITIVE_INFINITY, now: () => 0 });
    session.active = true;
    session.context = { sampleRate: inputRate, close: async () => {} };
    for (let callback = 0; callback < 10; callback++) session._audio(new Float32Array(2048).fill(0.1));
    const utteranceSamples = session.utterance.reduce((total, frame) => total + frame.length, 0);
    assert.equal(utteranceSamples + session.frameRemainder.length, outputSamples, `${inputRate} Hz VAD framing`);
    session.stop();
  }
});

test("microphone permission and Whisper startup begin together before listening", async () => {
  let resolveMicrophone;
  let resolvePrepare;
  let microphoneRequested = false;
  let stoppedTracks = 0;
  const states = [];
  class FakeAudioContext {
    constructor() { this.sampleRate = 16000; }
    async resume() {}
    createMediaStreamSource() { return { connect() {} }; }
    createScriptProcessor() { return { connect() {}, disconnect() {} }; }
    async close() {}
  }
  const session = new WhisperVoiceSession({
    prepare: () => new Promise((resolve) => { resolvePrepare = resolve; }),
    onState: (state) => states.push(state),
    mediaDevices: { getUserMedia: () => {
      microphoneRequested = true;
      return new Promise((resolve) => { resolveMicrophone = resolve; });
    } },
    AudioContextType: FakeAudioContext,
  });
  const starting = session.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(microphoneRequested, true);
  assert.equal(states.at(-1).phase, "starting");
  resolveMicrophone({ getTracks: () => [{ stop: () => stoppedTracks++ }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(states.some((state) => state.phase === "listening"), false);
  resolvePrepare({ ok: true, gpu: true });
  await starting;
  assert.equal(states.at(-1).phase, "listening");
  session.stop();
  assert.equal(stoppedTracks, 1);
});

test("a microphone stream that arrives after speech startup fails is stopped", async () => {
  let resolveMicrophone;
  let stoppedTracks = 0;
  const states = [];
  class FakeAudioContext {}
  const session = new WhisperVoiceSession({
    prepare: async () => { throw new Error("Whisper failed to start"); },
    onState: (state) => states.push(state),
    mediaDevices: { getUserMedia: () => new Promise((resolve) => { resolveMicrophone = resolve; }) },
    AudioContextType: FakeAudioContext,
  });
  await session.start();
  assert.equal(states.at(-1).phase, "error");
  resolveMicrophone({ getTracks: () => [{ stop: () => stoppedTracks++ }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stoppedTracks, 1);
});

test("multilingual voice session streams interim text and finalizes on a natural pause", async () => {
  let audioCallback;
  let processorBufferSize;
  let now = 0;
  let stoppedTracks = 0;
  class FakeAudioContext {
    constructor() { this.sampleRate = 16000; }
    async resume() {}
    createMediaStreamSource() { return { connect() {} }; }
    createScriptProcessor(bufferSize) {
      processorBufferSize = bufferSize;
      return {
        connect() {}, disconnect() {},
        set onaudioprocess(fn) { audioCallback = fn; },
      };
    }
    async close() {}
  }
  const results = [];
  const session = new WhisperVoiceSession({
    prepare: async () => ({ ok: true, gpu: true }),
    transcribe: async () => ({ text: "Hej there" }),
    onResult: (event) => results.push(event),
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => stoppedTracks++ }] }) },
    AudioContextType: FakeAudioContext,
    now: () => now,
    interimEveryMs: 500,
    silenceMs: 300,
  });
  await session.start();
  assert.equal(processorBufferSize, 2048);
  const frame = (value) => {
    const samples = new Float32Array(320).fill(value);
    audioCallback({ inputBuffer: { getChannelData: () => samples }, outputBuffer: { getChannelData: () => new Float32Array(320) } });
  };
  for (let i = 0; i < 60; i++) {
    now += 20;
    frame(0.12);
    if (i % 5 === 4) await new Promise((resolve) => setImmediate(resolve));
  }
  for (let i = 0; i < 35; i++) {
    now += 20;
    frame(0);
    if (i % 5 === 4) await new Promise((resolve) => setImmediate(resolve));
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(results.some((event) => !event.results[0].isFinal), true);
  assert.equal(results.some((event) => event.results[0].isFinal), true);
  session.stop();
  assert.equal(stoppedTracks, 1);
});

test("voice captured while a final phrase is processing is kept as the next phrase", async () => {
  let now = 0;
  const requests = [];
  let finishFirst;
  const session = new WhisperVoiceSession({
    transcribe: (wav) => {
      requests.push(wav);
      if (requests.length === 1) return new Promise((resolve) => { finishFirst = resolve; });
      return Promise.resolve({ text: "second phrase" });
    },
    now: () => now,
    silenceMs: 300,
  });
  session.active = true;
  session.generation = 1;
  session.context = { sampleRate: 16000, close: async () => {} };
  session.hasSpeech = true;
  session.utterance = [new Float32Array(320).fill(0.1)];
  session.finalRequested = true;
  session._transcribe(true);
  now = 100;
  const speech = new Float32Array(320).fill(0.12);
  session._audio(speech);
  finishFirst({ text: "first phrase" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(session.hasSpeech, true);
  assert.equal(session.utterance.length > 0, true);
  now = 500;
  session._audio(new Float32Array(320));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.length, 2);
  session.stop();
});

test("screen watcher compares changed images and emits only model reply suggestions", async () => {
  const image = (value) => Buffer.alloc(96 * 54 * 4, value);
  const nativeImage = { createFromDataURL: (value) => ({ resize: () => ({ toBitmap: () => image(value.includes("new") ? 255 : 0) }) }) };
  assert.equal(changedRatio("old", "new", nativeImage), 1);
  const events = [];
  const screenshots = [{ dataUrl: "old" }, { dataUrl: "new" }];
  const watcher = new ReplyWatcher({
    capture: async () => screenshots.shift(),
    suggest: async () => ({ message: "New message", suggestions: ["Hej!", "Ja, gärna 😊", "Tack, kanske senare."] }),
    emit: (event) => events.push(event),
    nativeImage,
    now: () => 9000,
    setTimer: () => 1,
    clearTimer: () => {},
  });
  await watcher.start();
  await watcher._tick();
  assert.equal(events.some((event) => event.type === "reply_suggestions" && event.suggestions.length === 3), true);
  watcher.stop();
  assert.equal(events.at(-1).active, false);
});

test("screen watcher retains a reply change detected during its cooldown", async () => {
  const nativeImage = {
    createFromDataURL: (value) => ({
      resize: () => ({
        toBitmap: () => Buffer.alloc(96 * 54 * 4, value.includes("new-message") ? 255 : value.includes("new-first") ? 80 : 0),
      }),
    }),
  };
  const image = (name) => ({ dataUrl: `data:image/png;base64,${name}` });
  const screenshots = [image("old"), image("new-first"), image("new-message"), image("new-message"), image("new-message")];
  const suggestions = [];
  const events = [];
  let now = 9000;
  const watcher = new ReplyWatcher({
    capture: async () => screenshots.shift(),
    suggest: async (_before, current) => {
      suggestions.push(current);
      return { message: "New message", suggestions: ["Reply"] };
    },
    emit: (event) => events.push(event),
    nativeImage,
    now: () => now,
    setTimer: () => 1,
    clearTimer: () => {},
  });
  await watcher.start();
  await watcher._tick();
  now = 10_000;
  await watcher._tick();
  assert.equal(suggestions.length, 1);
  now = 17_000;
  await watcher._tick();
  assert.equal(suggestions.length, 1);
  now = 17_500;
  await watcher._tick();
  assert.equal(suggestions.length, 2);
  assert.equal(events.filter((event) => event.type === "reply_suggestions").length, 2);
  watcher.stop();
});

test("screen watcher retries a failed reply analysis after its cooldown", async () => {
  const nativeImage = {
    createFromDataURL: (value) => ({
      resize: () => ({ toBitmap: () => Buffer.alloc(96 * 54 * 4, value.includes("new") ? 255 : 0) }),
    }),
  };
  const screenshots = [{ dataUrl: "old" }, { dataUrl: "new" }, { dataUrl: "new" }];
  const timers = [];
  let now = 9000;
  let calls = 0;
  const watcher = new ReplyWatcher({
    capture: async () => screenshots.shift(),
    suggest: async () => {
      calls++;
      if (calls === 1) throw new Error("Temporary provider error");
      return { suggestions: ["Looks good."] };
    },
    emit: () => {},
    nativeImage,
    now: () => now,
    setTimer: (fn) => { timers.push(fn); return timers.length; },
    clearTimer: () => {},
  });
  await watcher.start();
  await watcher._tick();
  assert.equal(calls, 1);
  assert.ok(watcher.pendingChange);
  now += 9000;
  await watcher._tick();
  assert.equal(calls, 2);
  assert.equal(watcher.pendingChange, null);
  watcher.stop();
});

test("stopping and restarting screen watch during capture creates only one polling loop", async () => {
  const captures = [];
  let timers = 0;
  const watcher = new ReplyWatcher({
    capture: () => new Promise((resolve) => captures.push(resolve)),
    suggest: async () => ({ suggestions: [] }),
    emit: () => {},
    nativeImage: { createFromDataURL: () => ({ resize: () => ({ toBitmap: () => Buffer.alloc(4) }) }) },
    setTimer: () => ++timers,
    clearTimer: () => {},
  });

  const oldStart = watcher.start();
  watcher.stop();
  const currentStart = watcher.start();
  assert.equal(captures.length, 2);
  captures[0]({ dataUrl: "old capture" });
  await oldStart;
  assert.equal(timers, 0);
  captures[1]({ dataUrl: "current capture" });
  await currentStart;
  assert.equal(timers, 1);
  watcher.stop();
});

test("screen replies compare current and previous screenshots and keep emoji suggestions", async () => {
  let request;
  const suggest = createScreenReplyService({
    complete: async (value) => {
      request = value;
      return '{"new_message":"Kommer du?","suggestions":["Ja, jag kommer 😊","Jag blir lite sen.","Tack för frågan!"]}';
    },
  });
  const shot = "data:image/png;base64,abc";
  const result = await suggest(shot, shot, { activeProvider: "gizmo", activeModel: "vision-model" });
  assert.equal(request.model, "vision-model");
  assert.equal(request.messages.filter((message) => message.imageDataUrl).length, 2);
  assert.equal(result.suggestions[0], "Ja, jag kommer 😊");
  assert.equal(result.suggestions.length, 3);
});

test("English and Swedish voice commands select, type and send numbered replies", () => {
  assert.deepEqual(parseReplyAction("send option two", 3), { kind: "send", index: 1 });
  assert.deepEqual(parseReplyAction("Skicka alternativ två", 3), { kind: "send", index: 1 });
  assert.deepEqual(parseReplyAction("Jag gillar den andra", 3), { kind: "choose", index: 1 });
  assert.deepEqual(parseReplyAction("skriv svar tre", 3), { kind: "type", index: 2 });
  assert.deepEqual(parseReplyAction("send it", 3, 0), { kind: "send", index: 0 });
});
