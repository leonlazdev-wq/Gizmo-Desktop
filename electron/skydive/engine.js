/**
 * Gizmo Skydive ("Hey Gizmo") Real-Time Desktop Control Engine.
 *
 * Strictly routes every vision step to the exact provider & model selected by
 * the user. Supports clicking, double/triple clicking, dragging, multi-line
 * writing (fast or human speed), hotkeys, browser/app launching, window focus,
 * auto-minimizing Gizmo while acting, click-through overlay annotations, and
 * safety approval gates.
 */

const { chatCompletion } = require("../provider-client");

const DESTRUCTIVE_TERMS =
  /\b(delete|remove|erase|wipe|format|buy|purchase|pay|checkout|send|submit|publish|post|transfer|sign out|shutdown|reboot)\b/i;

const SKYDIVE_SYSTEM_PROMPT = `You are Gizmo Skydive — a real-time visual desktop operator triggered by "Hey Gizmo".
You see a live screenshot of the user's screen (normalized coordinates: x from 0..1000 left-to-right, y from 0..1000 top-to-bottom).
You can do ANYTHING on the desktop: open apps, navigate browsers, write full essays/messages/code, click buttons, drag windows/sliders, use shortcuts, scroll, and guide the user visually.

Reply with EXACTLY ONE JSON object — no markdown fences, no extra prose outside the JSON:

{
  "thought": "short 1-sentence visual observation of what is on screen",
  "caption": "short friendly on-screen label for the user (max 60 chars)",
  "action": "click | double_click | triple_click | right_click | drag | type | write_text | press | scroll | open_app | open_url | focus_window | point | annotate | wait | finish",
  "x": 500,
  "y": 500,
  "to_x": 650,
  "to_y": 500,
  "box": {"x": 450, "y": 480, "w": 100, "h": 40},
  "text": "text to type/write (supports multiple lines with \\n) or final answer",
  "press_enter": false,
  "key": "Ctrl+L or Enter or Escape or Alt+Tab",
  "dy": -350,
  "app": "firefox",
  "url": "https://...",
  "window": "Firefox",
  "destructive": false
}

Rules:
- Coordinates x,y MUST be 0..1000 relative to the screenshot you see.
- To write inside a document, editor, or text box: click it first if not focused, then use "write_text" (or "type" with "press_enter": true for search/URL bars).
- To control a browser: use "open_url", or press "Ctrl+L" then "type" with "press_enter": true, or click links/tabs/buttons.
- In GUIDE mode, use "point" or "annotate" with "box" so the user sees where to act without clicking.
- Mark "destructive": true if the action will delete, buy, pay, send, publish, or submit something irreversible.
- Call action="finish" with a crisp summary in "text" as soon as the goal is accomplished.`;

function parseSkydiveAction(raw) {
  const text = String(raw || "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return {
      action: "finish",
      thought: "Model responded in plain text",
      caption: "Done",
      text: text.slice(0, 600),
    };
  }
  try {
    const obj = JSON.parse(candidate.slice(start, end + 1));
    if (!obj || typeof obj !== "object") throw new Error("Invalid action object");
    return {
      thought: String(obj.thought || ""),
      caption: String(obj.caption || obj.thought || "").slice(0, 80),
      action: String(obj.action || "finish").toLowerCase(),
      x: Number.isFinite(Number(obj.x)) ? Number(obj.x) : 500,
      y: Number.isFinite(Number(obj.y)) ? Number(obj.y) : 500,
      to_x: Number.isFinite(Number(obj.to_x)) ? Number(obj.to_x) : 500,
      to_y: Number.isFinite(Number(obj.to_y)) ? Number(obj.to_y) : 500,
      box: obj.box && typeof obj.box === "object" ? obj.box : null,
      text: String(obj.text || ""),
      press_enter: Boolean(obj.press_enter),
      key: String(obj.key || ""),
      dy: Number.isFinite(Number(obj.dy)) ? Number(obj.dy) : -350,
      app: String(obj.app || ""),
      url: String(obj.url || ""),
      window: String(obj.window || ""),
      destructive: Boolean(obj.destructive),
    };
  } catch {
    return {
      action: "finish",
      thought: "Unparseable JSON response",
      caption: "Stopped",
      text: text.slice(0, 600),
    };
  }
}

class SkydiveEngine {
  constructor({ driver, sendOverlay, emitEvent, minimizeHost, restoreHost }) {
    this.driver = driver;
    this.sendOverlay = sendOverlay || (() => {});
    this.emitEvent = emitEvent || (() => {});
    this.minimizeHost = minimizeHost || (() => {});
    this.restoreHost = restoreHost || (() => {});
    this._abortController = null;
    this._pendingApproval = null;
    this.running = false;
  }

  stop(reason = "Stopped by user") {
    if (this._pendingApproval) {
      this._pendingApproval.resolve(false);
      this._pendingApproval = null;
    }
    if (this._abortController) {
      this._abortController.abort(new Error(reason));
      this._abortController = null;
    }
    this.running = false;
    this.sendOverlay({ type: "clear" });
    this.restoreHost();
    this.emitEvent({ type: "status", running: false, message: reason });
  }

  resolveApproval(approved) {
    if (this._pendingApproval) {
      const p = this._pendingApproval;
      this._pendingApproval = null;
      p.resolve(Boolean(approved));
    }
  }

  _needsApproval(step, policy) {
    if (policy === "auto") return false;
    if (["point", "annotate", "wait", "finish"].includes(step.action)) return false;
    if (policy === "every_click") return true;
    const combined = `${step.thought} ${step.caption} ${step.text} ${step.key} ${step.url}`;
    return Boolean(step.destructive || DESTRUCTIVE_TERMS.test(combined));
  }

  async _waitForApproval(step, stepIndex) {
    this.restoreHost();
    this.emitEvent({
      type: "approval_required",
      stepIndex,
      step,
    });
    this.sendOverlay({
      type: "mark",
      action: "approve",
      x: step.x,
      y: step.y,
      box: step.box,
      caption: `Approve: ${step.caption || step.action}?`,
    });
    return new Promise((resolve) => {
      this._pendingApproval = { resolve };
    });
  }

  async run({ goal, settings, executionMode, provider, model, typingSpeed }) {
    if (this.running) {
      this.stop("Replaced by new Skydive task");
    }
    this.running = true;
    const ctrl = new AbortController();
    this._abortController = ctrl;
    const mode = executionMode || settings.skydive?.executionMode || "act";
    const approvalPolicy = settings.skydive?.approvalPolicy || "destructive";
    const speedMode = typingSpeed || settings.skydive?.typingSpeed || "fast";
    const autoMinimize = settings.skydive?.autoMinimize !== false && mode === "act";
    const showOverlay = settings.skydive?.showOverlay !== false;
    const maxSteps = Math.max(1, Math.min(35, Number(settings.skydive?.maxSteps) || 20));

    // Strictly use the selected provider + model (unless user explicitly set a vision override)
    const activeProvider = provider || settings.activeProvider;
    const chosenModel = settings.skydive?.visionModel || model || settings.activeModel;

    this.emitEvent({
      type: "started",
      goal,
      executionMode: mode,
      provider: activeProvider,
      model: chosenModel,
      capabilities: this.driver.getCapabilities(),
    });

    if (autoMinimize) {
      this.minimizeHost();
      await new Promise((r) => setTimeout(r, 320));
    }

    const history = [];

    try {
      for (let i = 1; i <= maxSteps; i++) {
        if (ctrl.signal.aborted) break;

        this.emitEvent({ type: "phase", step: i, phase: "capturing", message: "Looking at screen..." });
        const shot = await this.driver.captureScreen(ctrl.signal);
        this.emitEvent({
          type: "screenshot",
          step: i,
          dataUrl: shot.dataUrl,
          width: shot.width,
          height: shot.height,
        });

        this.emitEvent({
          type: "phase",
          step: i,
          phase: "thinking",
          message: `Planning with ${activeProvider}:${chosenModel}...`,
        });

        const promptMessages = [
          { role: "system", content: SKYDIVE_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              `Goal: ${goal}`,
              `Execution mode: ${mode.toUpperCase()} | Typing speed: ${speedMode.toUpperCase()}`,
              `Step: ${i} of ${maxSteps}`,
              history.length
                ? `Previous actions:\n${history
                    .slice(-8)
                    .map((h) => `- Step ${h.step}: ${h.action} (${h.caption}) -> ${h.outcome}`)
                    .join("\n")}`
                : "No actions taken yet.",
              "Look at the attached screenshot and return the single JSON action object.",
            ].join("\n"),
            imageDataUrl: shot.dataUrl,
          },
        ];

        const raw = await chatCompletion({
          settings,
          provider: activeProvider,
          model: chosenModel,
          messages: promptMessages,
          effort: settings.effort || "medium",
          signal: ctrl.signal,
        });

        const step = parseSkydiveAction(raw);
        this.emitEvent({ type: "action_planned", stepIndex: i, step });

        if (showOverlay) {
          this.sendOverlay({
            type: "mark",
            action: step.action,
            x: step.x,
            y: step.y,
            box: step.box,
            caption: step.caption || step.action,
          });
        }

        if (step.action === "finish") {
          this.emitEvent({
            type: "completed",
            summary: step.text || step.caption || "Skydive task finished.",
            steps: history.length,
          });
          break;
        }

        if (mode === "dry_run") {
          history.push({ step: i, action: step.action, caption: step.caption, outcome: "dry-run previewed" });
          this.emitEvent({ type: "action_done", stepIndex: i, step, outcome: "Dry Run preview only" });
          await new Promise((r) => setTimeout(r, 850));
          continue;
        }

        if (mode === "guide") {
          history.push({ step: i, action: "point", caption: step.caption, outcome: "highlighted on screen" });
          this.emitEvent({
            type: "action_done",
            stepIndex: i,
            step,
            outcome: `Guided at (${step.x}, ${step.y})`,
          });
          this.emitEvent({
            type: "completed",
            summary: step.caption || `Highlighted target at (${step.x}, ${step.y}).`,
            steps: i,
          });
          break;
        }

        if (this._needsApproval(step, approvalPolicy)) {
          const allowed = await this._waitForApproval(step, i);
          if (!allowed || ctrl.signal.aborted) {
            this.emitEvent({ type: "action_denied", stepIndex: i, step });
            this.emitEvent({ type: "completed", summary: "Stopped: action was not approved.", steps: i });
            break;
          }
          if (autoMinimize) {
            this.minimizeHost();
            await new Promise((r) => setTimeout(r, 260));
          }
        }

        let outcome = "ok";
        try {
          switch (step.action) {
            case "click":
              await this.driver.click(step.x, step.y, "left", 1, ctrl.signal);
              outcome = `Clicked (${step.x}, ${step.y})`;
              break;
            case "double_click":
              await this.driver.click(step.x, step.y, "left", 2, ctrl.signal);
              outcome = `Double-clicked (${step.x}, ${step.y})`;
              break;
            case "triple_click":
              await this.driver.click(step.x, step.y, "left", 3, ctrl.signal);
              outcome = `Triple-clicked (${step.x}, ${step.y})`;
              break;
            case "right_click":
              await this.driver.click(step.x, step.y, "right", 1, ctrl.signal);
              outcome = `Right-clicked (${step.x}, ${step.y})`;
              break;
            case "drag":
              await this.driver.drag(step.x, step.y, step.to_x, step.to_y, ctrl.signal);
              outcome = `Dragged (${step.x},${step.y}) -> (${step.to_x},${step.to_y})`;
              break;
            case "type":
            case "write_text":
              await this.driver.type(step.text, ctrl.signal, {
                speedMode,
                pressEnter: step.press_enter,
              });
              outcome = `Wrote ${step.text.length} chars (${speedMode})${step.press_enter ? " + Enter" : ""}`;
              break;
            case "press":
            case "hotkey":
              await this.driver.press(step.key, ctrl.signal);
              outcome = `Pressed ${step.key}`;
              break;
            case "scroll":
              await this.driver.scroll(step.dy, ctrl.signal, { x: step.x, y: step.y });
              outcome = `Scrolled ${step.dy}px at (${step.x}, ${step.y})`;
              break;
            case "open_url":
              await this.driver.openUrl(step.url);
              outcome = `Opened ${step.url}`;
              break;
            case "open_app":
              await this.driver.openApp(step.app);
              outcome = `Launched ${step.app}`;
              break;
            case "focus_window":
              await this.driver.focusWindow(step.window || step.app, ctrl.signal);
              outcome = `Focused ${step.window || step.app}`;
              break;
            case "point":
            case "annotate":
              outcome = `Highlighted (${step.x}, ${step.y})`;
              break;
            case "wait":
              await new Promise((r) => setTimeout(r, 1200));
              outcome = "Waited 1.2s";
              break;
            default:
              outcome = `Ignored unknown action: ${step.action}`;
          }
        } catch (err) {
          outcome = `Failed: ${err.message}`;
        }

        history.push({ step: i, action: step.action, caption: step.caption, outcome });
        this.emitEvent({ type: "action_done", stepIndex: i, step, outcome });

        await new Promise((r) => setTimeout(r, 340));
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        this.emitEvent({ type: "error", error: err.message });
      }
    } finally {
      this.running = false;
      this._abortController = null;
      if (autoMinimize) this.restoreHost();
      setTimeout(() => {
        if (!this.running) this.sendOverlay({ type: "clear" });
      }, 2200);
      this.emitEvent({ type: "status", running: false });
    }
  }
}

module.exports = {
  SkydiveEngine,
  parseSkydiveAction,
  DESTRUCTIVE_TERMS,
};
