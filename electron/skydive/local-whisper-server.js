const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");

const MODEL_FILE = "ggml-large-v3-turbo-q5_0.bin";
const MODEL_SIZE = 574041195;
const INSTALL_COMMAND = "bash scripts/install-skydive-speech.sh";

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function canConnect(port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const done = (connected) => {
      socket.destroy();
      resolve(connected);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

class LocalWhisperServer {
  constructor({ homeDir = os.homedir(), spawnProcess = spawn, fetchImpl = globalThis.fetch,
    getPort = availablePort, connect = canConnect, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    startupTimeoutMs = 90000 } = {}) {
    this.homeDir = homeDir;
    this.spawnProcess = spawnProcess;
    this.fetchImpl = fetchImpl;
    this.getPort = getPort;
    this.connect = connect;
    this.wait = wait;
    this.startupTimeoutMs = startupTimeoutMs;
    this.child = null;
    this.port = null;
    this.startPromise = null;
    this.stderr = "";
    this.gpuDetected = false;
  }

  get paths() {
    const root = path.join(this.homeDir, ".gizmo-desktop", "speech");
    return {
      binary: path.join(root, "whisper.cpp", "build-vulkan-gcc", "bin", process.platform === "win32" ? "whisper-server.exe" : "whisper-server"),
      model: path.join(root, "models", MODEL_FILE),
    };
  }

  isInstalled() {
    const { binary, model } = this.paths;
    try {
      return fs.statSync(binary).isFile() && fs.statSync(model).size === MODEL_SIZE;
    } catch {
      return false;
    }
  }

  async _start() {
    if (!this.isInstalled()) {
      throw new Error(`Local multilingual speech is not installed. From the Gizmo Desktop folder, run: ${INSTALL_COMMAND}`);
    }
    const { binary, model } = this.paths;
    this.port = await this.getPort();
    this.stderr = "";
    this.gpuDetected = false;
    const child = this.spawnProcess(binary, ["--host", "127.0.0.1", "--port", String(this.port), "--model", model,
      "--threads", String(Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2))))], {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    child.stderr?.on("data", (chunk) => {
      const text = chunk.toString();
      this.stderr = (this.stderr + text).slice(-6000);
      if (/ggml_vulkan: Found [1-9]\d* Vulkan devices/i.test(this.stderr)) this.gpuDetected = true;
    });
    let exited = null;
    child.once("error", (error) => { exited = error; });
    child.once("exit", (code, signal) => {
      exited = new Error(`Whisper server exited before or during speech recognition (${signal || code}).`);
      if (this.child === child) {
        this.child = null;
        this.port = null;
      }
    });

    const startedAt = Date.now();
    while (Date.now() - startedAt < this.startupTimeoutMs) {
      if (exited) throw new Error(`${exited.message}${this.stderr ? ` ${this.stderr.trim().slice(-1200)}` : ""}`);
      if (await this.connect(this.port)) return { ok: true, gpu: this.gpuDetected };
      await this.wait(200);
    }
    this.stop();
    throw new Error(`The local speech model did not start in time.${this.stderr ? ` ${this.stderr.trim().slice(-1200)}` : ""}`);
  }

  async ensureReady() {
    if (this.child && this.port) return { ok: true, gpu: this.gpuDetected };
    if (!this.startPromise) {
      this.startPromise = this._start().finally(() => { this.startPromise = null; });
    }
    return this.startPromise;
  }

  async transcribe(wav) {
    const audio = Buffer.isBuffer(wav) ? wav : Buffer.from(wav || []);
    if (audio.length < 2048 || audio.length > 960044) throw new Error("Speech audio is empty or longer than 30 seconds.");
    await this.ensureReady();
    const form = new FormData();
    form.append("file", new Blob([audio], { type: "audio/wav" }), "skydive.wav");
    form.append("language", "auto");
    // Keep the words in the language spoken. Whisper's API has a separate
    // translation switch, and this UI is a command dictation surface.
    form.append("translate", "false");
    form.append("response_format", "json");
    form.append("temperature", "0");
    form.append("temperature_inc", "0");
    const response = await this.fetchImpl(`http://127.0.0.1:${this.port}/inference`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Local speech recognition failed (HTTP ${response.status}).`);
    const result = await response.json();
    const text = String(result?.text || result?.segments?.map((segment) => segment.text || "").join(" ") || "")
      .replace(/\s+/gu, " ").trim();
    return { text, gpu: this.gpuDetected };
  }

  stop() {
    const child = this.child;
    this.child = null;
    this.port = null;
    if (child && child.exitCode === null && !child.killed) child.kill();
  }
}

module.exports = { LocalWhisperServer, MODEL_FILE, MODEL_SIZE, INSTALL_COMMAND, availablePort };
