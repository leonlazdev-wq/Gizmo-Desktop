/**
 * Gizmo Skydive ("Hey Gizmo") Real-Time Desktop Control & Live Overlay Engine.
 *
 * Inspired by OpenAI Skydive & OpenSky:
 * - Sees live desktop screenshots (0..1000 normalized coordinates)
 * - Controls real mouse & keyboard (click, double/triple/right click, drag,
 *   scroll, fast/human multi-line typing, hotkeys, app/URL launch)
 * - Controls desktop windows (minimize_window, maximize_window, focus_window, close_window)
 * - Draws directly on top of the screen (boxes, circles, arrows, freehand paths)
 *   and renders styled floating text callouts anywhere on screen!
 * - Strictly routes vision calls to the user's selected provider & model.
 */

const { chatCompletion } = require("../provider-client");
const { resolveSkydiveMode } = require("./execution-mode");

const DESTRUCTIVE_TERMS =
  /\b(delete|remove|erase|wipe|format|buy|purchase|pay|checkout|send|submit|publish|post|transfer|sign out|shutdown|reboot)\b/i;

const DRAW_ONLY_ACTIONS = new Set([
  "draw_box",
  "draw_circle",
  "draw_arrow",
  "draw_path",
  "draw_text",
  "clear_drawings",
  "point",
  "annotate",
]);

const SKYDIVE_SYSTEM_PROMPT = `You are Gizmo Skydive — a real-time ChatGPT-Skydive style visual desktop assistant & operator triggered by voice or text.
You see a live screenshot of the user's entire desktop (normalized coordinates: x from 0..1000 left-to-right, y from 0..1000 top-to-bottom).
You can:
1. Operate ANY app using real mouse & keyboard (click, double_click, triple_click, right_click, drag, scroll, type, write_text, press hotkeys, open_app, open_url).
2. Manage windows directly (minimize_window, maximize_window, focus_window, close_window — e.g. for "minimize Codeium", use minimize_window with "window": "Codeium" OR click its visible minimize button!).
3. Draw directly on top of the screen (draw_box, draw_circle, draw_arrow, draw_path) and output floating text anywhere on the screen (draw_text) — or attach a "drawings": [...] array to ANY step (including "finish") to highlight, circle, point with arrows, sketch paths, and place readable text callouts anywhere on screen!

Reply with EXACTLY ONE JSON object — no markdown fences, no extra prose outside the JSON:

{
  "thought": "short 1-sentence visual observation of what is on screen",
  "caption": "short friendly on-screen label for the user (max 60 chars)",
  "action": "click | double_click | triple_click | right_click | drag | type | write_text | press | scroll | open_app | open_url | focus_window | minimize_window | maximize_window | close_window | draw_box | draw_circle | draw_arrow | draw_path | draw_text | clear_drawings | point | annotate | wait | finish",
  "x": 500,
  "y": 500,
  "to_x": 650,
  "to_y": 500,
  "radius": 45,
  "box": {"x": 450, "y": 480, "w": 100, "h": 40},
  "points": [[300, 300], [420, 340], [500, 290]],
  "color": "cyan | emerald | amber | rose | white",
  "size": "sm | md | lg",
  "text": "text to type/write, text to render on screen (for draw_text), or final answer (for finish)",
  "label": "optional label attached to a box, circle, arrow, or path",
  "press_enter": false,
  "key": "Ctrl+L or Enter or Escape or Alt+Tab",
  "dy": -350,
  "app": "firefox",
  "url": "https://...",
  "window": "Codeium",
  "drawings": [
    {"type": "arrow", "x": 350, "y": 250, "to_x": 520, "to_y": 120, "color": "cyan", "label": "Click here"},
    {"type": "text", "x": 500, "y": 200, "text": "Floating on-screen note", "color": "cyan", "size": "md"}
  ],
  "destructive": false
}

Rules:
- Coordinates x, y, to_x, to_y, box, and points MUST be 0..1000 relative to the screenshot.
- For window requests like "minimize Codeium" / "focus Firefox" / "maximize VS Code": prefer "minimize_window" / "focus_window" / "maximize_window" with the app/window name in "window", OR click its visible titlebar button using "click".
- For drawing or putting text on screen: use draw_box, draw_circle, draw_arrow, draw_path, draw_text, OR return action="finish" with a "drawings": [...] array containing all shapes/text to keep displayed on screen!
- To write inside a document, editor, or text box: click it first if not focused, then use "write_text" (or "type" with "press_enter": true for search/URL bars).
- In GUIDE or DRAW mode: do NOT click or mutate apps — draw arrows, circles, boxes, paths, and floating text callouts so the user sees live visual guidance on screen.
- Mark "destructive": true if the action will delete, buy, pay, send, publish, close unsaved work, or submit something irreversible.
- Call action="finish" with a crisp spoken/HUD summary in "text" as soon as the goal is accomplished.`;

function normalizeDrawingItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rawType = String(raw.type || raw.action || "").toLowerCase().replace(/^draw_/, "");
  if (!["box", "circle", "arrow", "path", "text"].includes(rawType)) return null;
  const item = {
    type: rawType,
    color: String(raw.color || "cyan").toLowerCase(),
    label: String(raw.label || raw.caption || "").slice(0, 100),
    size: ["sm", "md", "lg"].includes(String(raw.size || "").toLowerCase())
      ? String(raw.size).toLowerCase()
      : "md",
  };
  if (rawType === "box") {
    const b = raw.box && typeof raw.box === "object" ? raw.box : raw;
    item.box = {
      x: Number.isFinite(Number(b.x)) ? Number(b.x) : 450,
      y: Number.isFinite(Number(b.y)) ? Number(b.y) : 450,
      w: Number.isFinite(Number(b.w ?? b.width)) ? Number(b.w ?? b.width) : 120,
      h: Number.isFinite(Number(b.h ?? b.height)) ? Number(b.h ?? b.height) : 60,
    };
  } else if (rawType === "circle") {
    item.x = Number.isFinite(Number(raw.x)) ? Number(raw.x) : 500;
    item.y = Number.isFinite(Number(raw.y)) ? Number(raw.y) : 500;
    item.radius = Number.isFinite(Number(raw.radius ?? raw.r)) ? Number(raw.radius ?? raw.r) : 42;
  } else if (rawType === "arrow") {
    item.x = Number.isFinite(Number(raw.x ?? raw.from_x)) ? Number(raw.x ?? raw.from_x) : 400;
    item.y = Number.isFinite(Number(raw.y ?? raw.from_y)) ? Number(raw.y ?? raw.from_y) : 400;
    item.to_x = Number.isFinite(Number(raw.to_x)) ? Number(raw.to_x) : 520;
    item.to_y = Number.isFinite(Number(raw.to_y)) ? Number(raw.to_y) : 320;
  } else if (rawType === "path") {
    const pts = Array.isArray(raw.points)
      ? raw.points
          .map((p) => {
            if (Array.isArray(p) && p.length >= 2) return [Number(p[0]) || 0, Number(p[1]) || 0];
            if (p && typeof p === "object") return [Number(p.x) || 0, Number(p.y) || 0];
            return null;
          })
          .filter(Boolean)
      : [];
    if (pts.length < 2) return null;
    item.points = pts;
    item.stroke_width = Number.isFinite(Number(raw.stroke_width)) ? Number(raw.stroke_width) : 4;
  } else if (rawType === "text") {
    item.x = Number.isFinite(Number(raw.x)) ? Number(raw.x) : 500;
    item.y = Number.isFinite(Number(raw.y)) ? Number(raw.y) : 200;
    item.text = String(raw.text || raw.label || "").slice(0, 320);
    if (!item.text) return null;
    item.bg = raw.bg !== false;
  }
  return item;
}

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
      drawings: [],
    };
  }
  try {
    const obj = JSON.parse(candidate.slice(start, end + 1));
    if (!obj || typeof obj !== "object") throw new Error("Invalid action object");
    const drawings = Array.isArray(obj.drawings)
      ? obj.drawings.map(normalizeDrawingItem).filter(Boolean)
      : [];
    return {
      thought: String(obj.thought || ""),
      caption: String(obj.caption || obj.label || obj.thought || "").slice(0, 80),
      action: String(obj.action || "finish").toLowerCase(),
      x: Number.isFinite(Number(obj.x)) ? Number(obj.x) : 500,
      y: Number.isFinite(Number(obj.y)) ? Number(obj.y) : 500,
      to_x: Number.isFinite(Number(obj.to_x)) ? Number(obj.to_x) : 500,
      to_y: Number.isFinite(Number(obj.to_y)) ? Number(obj.to_y) : 500,
      radius: Number.isFinite(Number(obj.radius ?? obj.r)) ? Number(obj.radius ?? obj.r) : 42,
      box: obj.box && typeof obj.box === "object" ? obj.box : null,
      points: Array.isArray(obj.points) ? obj.points : null,
      color: String(obj.color || "cyan").toLowerCase(),
      size: String(obj.size || "md").toLowerCase(),
      label: String(obj.label || "").slice(0, 100),
      text: String(obj.text || ""),
      press_enter: Boolean(obj.press_enter),
      key: String(obj.key || ""),
      dy: Number.isFinite(Number(obj.dy)) ? Number(obj.dy) : -350,
      app: String(obj.app || ""),
      url: String(obj.url || ""),
      window: String(obj.window || ""),
      drawings,
      destructive: Boolean(obj.destructive),
    };
  } catch {
    return {
      action: "finish",
      thought: "Unparseable JSON response",
      caption: "Stopped",
      text: text.slice(0, 600),
      drawings: [],
    };
  }
}

class SkydiveEngine {
  constructor({ driver, sendOverlay, emitEvent, minimizeHost, restoreHost, isHudOpen, chatCompletionFn }) {
    this.driver = driver;
    this.sendOverlay = sendOverlay || (() => {});
    this.emitEvent = emitEvent || (() => {});
    this.minimizeHost = minimizeHost || (() => {});
    this.restoreHost = restoreHost || (() => {});
    this.isHudOpen = isHudOpen || (() => false);
    this.chatCompletionFn = chatCompletionFn || chatCompletion;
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
    this.sendOverlay({ type: "clear_pointer" });
    if (!this.isHudOpen()) {
      this.sendOverlay({ type: "edge_glow", active: false });
      this.restoreHost();
    }
    this.emitEvent({ type: "status", running: false, message: reason });
  }

  clearDrawings() {
    this.sendOverlay({ type: "clear_drawings" });
    this.emitEvent({ type: "drawings_cleared" });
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
    if (["point", "annotate", "wait", "finish", ...DRAW_ONLY_ACTIONS].includes(step.action)) {
      return false;
    }
    if (policy === "every_click") return true;
    const combined = `${step.thought} ${step.caption} ${step.text} ${step.key} ${step.url}`;
    return Boolean(step.destructive || DESTRUCTIVE_TERMS.test(combined));
  }

  async _waitForApproval(step, stepIndex) {
    if (!this.isHudOpen()) {
      this.restoreHost();
    }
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

  _emitStepDrawings(step) {
    const items = [];
    if (Array.isArray(step.drawings) && step.drawings.length) {
      items.push(...step.drawings);
    }
    if (
      ["draw_box", "draw_circle", "draw_arrow", "draw_path", "draw_text"].includes(step.action)
    ) {
      const single = normalizeDrawingItem({
        type: step.action.replace(/^draw_/, ""),
        x: step.x,
        y: step.y,
        to_x: step.to_x,
        to_y: step.to_y,
        radius: step.radius,
        box: step.box,
        points: step.points,
        color: step.color,
        size: step.size,
        text: step.text,
        label: step.label || step.caption,
      });
      if (single) items.push(single);
    }
    if (items.length) {
      this.sendOverlay({ type: "draw", items });
    }
    return items;
  }

  async run({ goal, settings = {}, executionMode, provider, model, typingSpeed }) {
    if (this.running) return { ok: false, error: "A Skydive task is already running." };
    if (!String(goal || "").trim()) return { ok: false, error: "Enter a Skydive command first." };
    this.running = true;
    const ctrl = new AbortController();
    this._abortController = ctrl;
    const requestedMode = executionMode || settings.skydive?.executionMode || "act";
    const mode = resolveSkydiveMode(goal, requestedMode, true);
    const approvalPolicy = settings.skydive?.approvalPolicy || "destructive";
    const speedMode = typingSpeed || settings.skydive?.typingSpeed || "fast";
    const autoMinimize = settings.skydive?.autoMinimize !== false && mode === "act";
    const showOverlay = settings.skydive?.showOverlay !== false;
    const maxSteps = Math.max(1, Math.min(35, Number(settings.skydive?.maxSteps) || 20));

    // Strictly use the selected provider + model (unless user explicitly set a vision override)
    const activeProvider = provider || settings.activeProvider;
    const chosenModel = settings.skydive?.visionModel || model || settings.activeModel;

    try {
      if (showOverlay) {
        this.sendOverlay({ type: "edge_glow", active: true });
      }

      this.emitEvent({
        type: "started", goal, executionMode: mode, provider: activeProvider,
        model: chosenModel, capabilities: this.driver.getCapabilities(),
      });

      if (autoMinimize) {
        this.minimizeHost();
        await new Promise((r) => setTimeout(r, 260));
      }

      const history = [];
      let finished = false;

      for (let i = 1; i <= maxSteps; i++) {
        if (ctrl.signal.aborted) break;

        this.emitEvent({ type: "phase", step: i, phase: "capturing", message: "Looking at your screen..." });
        const shot = await this.driver.captureScreen(ctrl.signal);
        if (ctrl.signal.aborted) break;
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
          message: `Planning next step...`,
        });

        const promptMessages = [
          { role: "system", content: SKYDIVE_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              `User request: ${goal}`,
              `Execution mode: ${mode.toUpperCase()} | Typing speed: ${speedMode.toUpperCase()} | Screen: ${shot.width}x${shot.height}`,
              `Step: ${i} of ${maxSteps}`,
              history.length
                ? `Previous actions:\n${history
                    .slice(-8)
                    .map((h) => `- Step ${h.step}: ${h.action} (${h.caption}) -> ${h.outcome}`)
                    .join("\n")}`
                : "No actions taken yet.",
              "Inspect the attached live screenshot and return the single JSON action object.",
            ].join("\n"),
            imageDataUrl: shot.dataUrl,
          },
        ];

        const raw = await this.chatCompletionFn({
          settings,
          provider: activeProvider,
          model: chosenModel,
          messages: promptMessages,
          effort: settings.effort || "medium",
          signal: ctrl.signal,
        });

        if (ctrl.signal.aborted) break;
        const step = parseSkydiveAction(raw);
        this.emitEvent({ type: "action_planned", stepIndex: i, step });

        if (showOverlay) {
          this._emitStepDrawings(step);
          if (!DRAW_ONLY_ACTIONS.has(step.action) && step.action !== "finish") {
            this.sendOverlay({
              type: "mark",
              action: step.action,
              x: step.x,
              y: step.y,
              to_x: step.to_x,
              to_y: step.to_y,
              box: step.box,
              caption: step.caption || step.action,
            });
          }
        }

        if (step.action === "finish") {
          finished = true;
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

        if (mode === "guide" || mode === "draw") {
          finished = true;
          if (showOverlay && !DRAW_ONLY_ACTIONS.has(step.action)) {
            this.sendOverlay({
              type: "mark",
              action: "point",
              x: step.x,
              y: step.y,
              box: step.box,
              caption: step.caption || "Look here",
            });
          }
          history.push({ step: i, action: step.action, caption: step.caption, outcome: "rendered on screen" });
          this.emitEvent({
            type: "action_done",
            stepIndex: i,
            step,
            outcome: step.caption || `Rendered visual guidance`,
          });
          this.emitEvent({
            type: "completed",
            summary: step.text || step.caption || "Displayed visual guide on screen.",
            steps: i,
          });
          break;
        }

        if (this._needsApproval(step, approvalPolicy)) {
          const allowed = await this._waitForApproval(step, i);
          if (ctrl.signal.aborted) break;
          if (!allowed) {
            finished = true;
            this.emitEvent({ type: "action_denied", stepIndex: i, step });
            this.emitEvent({ type: "completed", summary: "Stopped: action was not approved.", steps: i });
            break;
          }
          if (autoMinimize && !this.isHudOpen()) {
            this.minimizeHost();
            await new Promise((r) => setTimeout(r, 240));
          }
        }

        if (ctrl.signal.aborted) break;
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
              outcome = `Typed ${step.text.length} chars (${speedMode})`;
              break;
            case "press":
              await this.driver.press(step.key, ctrl.signal);
              outcome = `Pressed ${step.key}`;
              break;
            case "scroll":
              await this.driver.scroll(step.dy, ctrl.signal, { x: step.x, y: step.y });
              outcome = `Scrolled ${step.dy}`;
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
              await this.driver.focusWindow(step.window, ctrl.signal);
              outcome = `Focused ${step.window}`;
              break;
            case "minimize_window":
              await this.driver.minimizeWindow(step.window || step.app, ctrl.signal);
              outcome = `Minimized ${step.window || step.app}`;
              break;
            case "maximize_window":
              await this.driver.maximizeWindow(step.window || step.app, ctrl.signal);
              outcome = `Maximized ${step.window || step.app}`;
              break;
            case "close_window":
              await this.driver.closeWindow(step.window || step.app, ctrl.signal);
              outcome = `Closed ${step.window || step.app}`;
              break;
            case "draw_box":
            case "draw_circle":
            case "draw_arrow":
            case "draw_path":
            case "draw_text":
              outcome = `Drew ${step.action.replace(/^draw_/, "")} on screen`;
              break;
            case "clear_drawings":
              this.sendOverlay({ type: "clear_drawings" });
              outcome = "Cleared screen drawings";
              break;
            case "point":
            case "annotate":
              outcome = `Annotated (${step.x}, ${step.y})`;
              break;
            case "wait":
              await new Promise((r) => setTimeout(r, 900));
              outcome = "Waited";
              break;
            default:
              outcome = `Unknown action: ${step.action}`;
          }
        } catch (err) {
          outcome = `Failed: ${err.message}`;
        }

        if (ctrl.signal.aborted) break;
        history.push({ step: i, action: step.action, caption: step.caption, outcome });
        this.emitEvent({ type: "action_done", stepIndex: i, step, outcome });
        await new Promise((r) => setTimeout(r, 380));
      }
      if (!finished && !ctrl.signal.aborted) {
        this.emitEvent({ type: "completed", summary: "Skydive reached its step limit. Review the progress before continuing.",
          steps: history.length });
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        this.emitEvent({ type: "error", error: err.message });
      }
    } finally {
      // A stopped task can settle after a newer task has started.
      if (this._abortController === ctrl) {
        this.running = false;
        this._abortController = null;
        this.sendOverlay({ type: "clear_pointer" });
        if (!this.isHudOpen()) {
          this.sendOverlay({ type: "edge_glow", active: false });
          if (autoMinimize) this.restoreHost();
        }
        this.emitEvent({ type: "status", running: false });
      }
    }
  }
}

module.exports = {
  SKYDIVE_SYSTEM_PROMPT,
  parseSkydiveAction,
  normalizeDrawingItem,
  SkydiveEngine,
};
