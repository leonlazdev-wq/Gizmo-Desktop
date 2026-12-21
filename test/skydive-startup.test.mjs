import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { VoiceSession } = require("../electron/skydive/voice-session");
const { createHotkeyManager } = require("../electron/skydive/hotkey-manager");

test("Electron screen-capture permission is allowed for Skydive on recent Electron releases", () => {
  const mainSource = fs.readFileSync(new URL("../electron/main.js", import.meta.url), "utf8");
  assert.match(mainSource, /"display-capture"/);
});

function voiceFixture() {
  const timers = new Map(), states = [], sessions = [], results = [];
  let id = 0;
  class Recognition {
    constructor() { sessions.push(this); }
    start() { this.started = true; }
    abort() { this.aborted = true; }
  }
  const voice = new VoiceSession({
    getRecognition: () => Recognition, language: () => "en-US",
    onState: (state) => states.push(state), onResult: (event) => results.push(event),
    setTimer: (fn, delay) => { const key = ++id; timers.set(key, { fn, delay }); return key; },
    clearTimer: (key) => timers.delete(key),
  });
  const advance = (delay) => {
    const entry = [...timers.entries()].find(([, timer]) => timer.delay === delay);
    assert.ok(entry, "expected timer at " + delay);
    timers.delete(entry[0]); entry[1].fn();
  };
  return { voice, timers, states, sessions, results, advance };
}

test("voice starts once, waits for actual readiness and stops pending restarts", () => {
  const f = voiceFixture();
  f.voice.start(); f.voice.start();
  assert.equal(f.sessions.length, 1);
  assert.equal(f.states.at(-1).phase, "starting");
  f.sessions[0].onstart();
  assert.equal(f.states.at(-1).listening, true);
  f.sessions[0].onend();
  assert.equal(f.states.at(-1).phase, "retrying");
  f.voice.stop();
  assert.equal(f.timers.size, 0);
  assert.equal(f.voice.active, false);
  assert.equal(f.states.at(-1).phase, "idle");
});

test("voice permission failure stops immediately and permits a fresh attempt", () => {
  const f = voiceFixture();
  f.voice.start();
  const old = f.sessions[0];
  old.onerror({ error: "not-allowed" });
  assert.equal(f.voice.active, false);
  assert.match(f.states.at(-1).error, /permission was denied/i);
  assert.equal(f.timers.size, 0);
  f.voice.start();
  assert.equal(f.sessions.length, 2);
  assert.equal(old.onresult, null);
  f.voice.stop();
});

test("repeated speech failures stop after bounded retries", () => {
  const f = voiceFixture();
  f.voice.start();
  f.sessions[0].onerror({ error: "network" });
  f.advance(500);
  f.sessions[1].onerror({ error: "network" });
  f.advance(1000);
  f.sessions[2].onerror({ error: "network" });
  assert.equal(f.voice.active, false);
  assert.equal(f.states.at(-1).phase, "error");
  assert.match(f.states.at(-1).error, /could not connect/);
  assert.equal(f.timers.size, 0);
});

test("a missing start event times out and stale events cannot revive the mic", () => {
  const f = voiceFixture();
  f.voice.start();
  const old = f.sessions[0], lateStart = old.onstart;
  f.advance(8000);
  lateStart();
  assert.equal(f.states.at(-1).phase, "retrying");
  f.voice.stop();
  assert.equal(f.timers.size, 0);
});

test("a rejected shortcut restores the previous binding and exposes the error", () => {
  const registered = new Map();
  const shortcuts = {
    register(key, fn) { if (key === "bad") return false; registered.set(key, fn); return true; },
    unregister(key) { registered.delete(key); },
  };
  let activated = 0;
  const manager = createHotkeyManager(shortcuts, () => activated++);
  assert.equal(manager.configure("good").registered, true);
  const failed = manager.configure("bad");
  assert.equal(failed.registered, false);
  assert.equal(failed.active, "good");
  assert.match(failed.error, /could not be registered/);
  registered.get("good")();
  assert.equal(activated, 1);
  manager.close();
  assert.equal(registered.size, 0);
});

test("invalid first shortcut can be retried", () => {
  const manager = createHotkeyManager({
    register(key) { if (key === "invalid") throw Error("invalid"); return true; }, unregister() {},
  }, () => {});
  assert.equal(manager.configure("invalid").active, "");
  assert.equal(manager.configure("valid").registered, true);
  manager.close();
});

test("stopping an old task cannot reset a newer Skydive session", async () => {
  const { SkydiveEngine } = require("../electron/skydive/engine");
  const captures = [], events = [];
  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({}),
      captureScreen: () => new Promise((resolve) => captures.push(resolve)),
    },
    emitEvent: (event) => events.push(event),
    chatCompletionFn: async () => { throw Error("Stopped captures should not reach the model"); },
  });
  const settings = { skydive: { autoMinimize: false, showOverlay: false } };
  const first = engine.run({ goal: "First task", settings });
  assert.equal(engine.running, true);
  assert.equal((await engine.run({ goal: "Duplicate", settings })).ok, false);
  engine.stop();
  const second = engine.run({ goal: "Second task", settings });
  assert.equal(engine.running, true);
  const eventCount = events.length;
  captures[0]({ dataUrl: "old", width: 1, height: 1 });
  await first;
  assert.equal(engine.running, true);
  assert.equal(events.length, eventCount);
  engine.stop();
  captures[1]({ dataUrl: "new", width: 1, height: 1 });
  await second;
  assert.equal(engine.running, false);
});

test("startup errors reset Skydive and are reported to the interface", async () => {
  const { SkydiveEngine } = require("../electron/skydive/engine");
  const events = [];
  const engine = new SkydiveEngine({
    driver: { getCapabilities() { throw Error("Display unavailable"); } },
    emitEvent: (event) => events.push(event),
  });
  await engine.run({ goal: "Inspect screen", settings: { skydive: { autoMinimize: false } } });
  assert.equal(engine.running, false);
  assert.ok(events.some((event) => event.type === "error" && event.error === "Display unavailable"));
});

test("reaching the step limit reports why Skydive stopped", async () => {
  const { SkydiveEngine } = require("../electron/skydive/engine");
  const events = [];
  const engine = new SkydiveEngine({
    driver: { getCapabilities: () => ({}), captureScreen: async () => ({ dataUrl: "fixture", width: 1, height: 1 }) },
    emitEvent: (event) => events.push(event),
    chatCompletionFn: async () => '{"action":"point","x":0,"y":0,"caption":"Look here"}',
  });
  await engine.run({ goal: "Inspect screen", settings: { skydive: { autoMinimize: false, showOverlay: false, maxSteps: 1 } } });
  assert.equal(engine.running, false);
  assert.ok(events.some((event) => event.type === "completed" && /step limit/i.test(event.summary)));
});

test("rapid speech sessions stop retrying and keep typed input available", () => {
  const f = voiceFixture();
  f.voice.start();
  f.sessions[0].onstart(); f.sessions[0].onend(); f.advance(500);
  f.sessions[1].onstart(); f.sessions[1].onend(); f.advance(1000);
  f.sessions[2].onstart(); f.sessions[2].onend();
  assert.equal(f.voice.active, false);
  assert.match(f.states.at(-1).error, /ended repeatedly/);
  assert.equal(f.timers.size, 0);
});
