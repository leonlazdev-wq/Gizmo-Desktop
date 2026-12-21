/**
 * Gizmo Skydive ("Hey Gizmo") Real-Time Desktop Control Engine.
 * Captures the live screen, plans actions with a vision-capable model,
 * projects pointers/bounding-boxes/captions on the click-through overlay,
 * enforces safety approvals, and drives Linux & Windows via DesktopDriver.
 */

const { chatCompletion } = require("../provider-client");

const DESTRUCTIVE_TERMS =
  /\b(delete|remove|erase|wipe|format|buy|purchase|pay|checkout|send|submit|publish|post|transfer|sign out|shutdown|reboot)\b/i;

const SKYDIVE_SYSTEM_PROMPT = `You are Gizmo Skydive — a real-time visual desktop operator triggered by "Hey Gizmo".
You see a live screenshot of the user's screen (normalized coordinates: x from 0..1000 left-to-right, y from 0..1000 top-to-bottom).
Reply with EXACTLY ONE JSON object — no markdown fences, no extra prose outside the JSON:

{
  "thought": "short 1-sentence visual observation",
  "caption": "short friendly on-screen label for the user (max 60 chars)",
  "action": "click | double_click | right_click | type | press | scroll | open_app | open_url | point | annotate | wait | finish",
  "x": 500,
  "y": 500,
  "box": {"x": 450, "y": 480, "w": 100, "h": 40},
  "text": "text to type or finish message",
  "key": "Ctrl+L or Enter or Escape",
  "dy": -350,
  "app": "firefox",
  "url": "https://...",
  "destructive": false
}

Rules:
- Coordinates x,y MUST be 0..1000 relative to the screenshot you see.
- To control a browser, you can open_url, press Ctrl+L then type+Enter, click tabs/buttons, or scroll.
- In GUIDE mode, use "point" or "annotate" so the user sees exactly where to click.
- Mark "destructive": true if clicking/typing will delete, buy, pay, send, publish, or submit something irreversible.
- Call action="finish" with your clear summary in "text" as soon as the goal is accomplished.`;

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
      box: obj.box && typeof obj.box === "object" ? obj.box : null,
      text: String(obj.text || ""),
      key: String(obj.key || ""),
      dy: Number.isFinite(Number(obj.dy)) ? Number(obj.dy) : -350,
      app: String(obj.app || ""),
      url: String(obj.url || ""),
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
  constructor({ driver, sendOverlay, emitEvent }) {
    this.driver = driver;
    this.sendOverlay = sendOverlay || (() => {});
    this.emitEvent = emitEvent || (() => {});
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
    // "destructive" default
    const combined = `${step.thought} ${step.caption} ${step.text} ${step.key} ${step.url}`;
    return Boolean(step.destructive || DESTRUCTIVE_TERMS.test(combined));
  }

  async _waitForApproval(step, stepIndex) {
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

  async run({ goal, settings, executionMode, provider, model }) {
    if (this.running) {
      this.stop("Replaced by new Skydive task");
    }
    this.running = true;
    const ctrl = new AbortController();
    this._abortController = ctrl;
    const mode = executionMode || settings.skydive?.executionMode || "act";
    const approvalPolicy = settings.skydive?.approvalPolicy || "destructive";
    const showOverlay = settings.skydive?.showOverlay !== false;
    const maxSteps = Math.max(1, Math.min(30, Number(settings.skydive?.maxSteps) || 15));
    const chosenModel = settings.skydive?.visionModel || model || settings.activeModel;

    this.emitEvent({
      type: "started",
      goal,
      executionMode: mode,
      capabilities: this.driver.getCapabilities(),
    });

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

        this.emitEvent({ type: "phase", step: i, phase: "thinking", message: "Planning next move..." });
        const promptMessages = [
          { role: "system", content: SKYDIVE_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              `Goal: ${goal}`,
              `Execution mode: ${mode.toUpperCase()}`,
              `Step: ${i} of ${maxSteps}`,
              history.length
                ? `Previous actions:\n${history
                    .slice(-6)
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
          provider: provider || settings.activeProvider,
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

        // Dry run: plan & visualize only, never mutate OS
        if (mode === "dry_run") {
          history.push({ step: i, action: step.action, caption: step.caption, outcome: "dry-run previewed" });
          this.emitEvent({ type: "action_done", stepIndex: i, step, outcome: "Dry Run preview only" });
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }

        // Guide mode: only point/annotate visually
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

        // Act mode: check approval policy
        if (this._needsApproval(step, approvalPolicy)) {
          const allowed = await this._waitForApproval(step, i);
          if (!allowed || ctrl.signal.aborted) {
            this.emitEvent({ type: "action_denied", stepIndex: i, step });
            this.emitEvent({ type: "completed", summary: "Stopped: action was not approved.", steps: i });
            break;
          }
        }

        // Execute OS action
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
            case "right_click":
              await this.driver.click(step.x, step.y, "right", 1, ctrl.signal);
              outcome = `Right-clicked (${step.x}, ${step.y})`;
              break;
            case "type":
              await this.driver.type(step.text, ctrl.signal);
              outcome = `Typed ${step.text.length} chars`;
              break;
            case "press":
              await this.driver.press(step.key, ctrl.signal);
              outcome = `Pressed ${step.key}`;
              break;
            case "scroll":
              await this.driver.scroll(step.dy, ctrl.signal);
              outcome = `Scrolled ${step.dy}px`;
              break;
            case "open_url":
              await this.driver.openUrl(step.url);
              outcome = `Opened ${step.url}`;
              break;
            case "open_app":
              await this.driver.openApp(step.app);
              outcome = `Launched ${step.app}`;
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

        // Brief settle so target window paints before next screenshot
        await new Promise((r) => setTimeout(r, 380));
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        this.emitEvent({ type: "error", error: err.message });
      }
    } finally {
      this.running = false;
      this._abortController = null;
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
