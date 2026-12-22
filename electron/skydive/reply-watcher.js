function changedRatio(previous, current, nativeImage) {
  try {
    const before = nativeImage.createFromDataURL(previous).resize({ width: 96, height: 54 }).toBitmap();
    const after = nativeImage.createFromDataURL(current).resize({ width: 96, height: 54 }).toBitmap();
    if (before.length !== after.length || before.length < 4) return 1;
    let changed = 0;
    const pixels = before.length / 4;
    for (let offset = 0; offset < before.length; offset += 4) {
      const difference = (Math.abs(before[offset] - after[offset]) +
        Math.abs(before[offset + 1] - after[offset + 1]) +
        Math.abs(before[offset + 2] - after[offset + 2])) / 3;
      if (difference > 22) changed++;
    }
    return changed / pixels;
  } catch {
    return 1;
  }
}

class ReplyWatcher {
  constructor({ capture, suggest, emit, nativeImage, now = () => Date.now(),
    setTimer = setTimeout, clearTimer = clearTimeout, intervalMs = 1800,
    changeThreshold = 0.0035, cooldownMs = 8500 } = {}) {
    Object.assign(this, { capture, suggest, emit, nativeImage, now, setTimer, clearTimer,
      intervalMs, changeThreshold, cooldownMs });
    this.active = false;
    this.generation = 0;
    this.timer = null;
    this.busy = false;
    this.lastAnalysisAt = 0;
    this.previous = null;
    this.pendingChange = null;
    this.analysisController = null;
  }

  async start() {
    if (this.active) return { ok: true, active: true };
    const generation = ++this.generation;
    this.active = true;
    this.previous = null;
    this.pendingChange = null;
    this.busy = false;
    this.lastAnalysisAt = 0;
    this.emit({ type: "screen_watch_status", active: true, message: "Watching the screen for new replies" });
    try {
      this.previous = await this.capture();
      if (!this.active || generation !== this.generation) return { ok: true, active: this.active };
      this._schedule(300, generation);
      return { ok: true, active: true };
    } catch (error) {
      if (!this.active || generation !== this.generation) return { ok: true, active: this.active };
      this.stop(error.message || "Could not capture the screen.");
      return { ok: false, error: error.message || "Could not capture the screen." };
    }
  }

  _schedule(delay = this.intervalMs, generation = this.generation) {
    if (!this.active || generation !== this.generation) return;
    this.timer = this.setTimer(() => {
      if (!this.active || generation !== this.generation) return;
      this._tick(generation);
    }, delay);
  }

  async _tick(generation = this.generation) {
    this.timer = null;
    if (!this.active || generation !== this.generation) return;
    if (this.busy) return this._schedule(this.intervalMs, generation);
    try {
      const screenshot = await this.capture();
      if (!this.active || generation !== this.generation) return;
      const before = this.previous;
      this.previous = screenshot;
      const ratio = before?.dataUrl && screenshot?.dataUrl
        ? changedRatio(before.dataUrl, screenshot.dataUrl, this.nativeImage) : 1;
      if (ratio >= this.changeThreshold && before) {
        if (this.pendingChange) this.pendingChange.current = screenshot.dataUrl;
        else this.pendingChange = { before: before.dataUrl, current: screenshot.dataUrl };
      }
      if (this.pendingChange && this.now() - this.lastAnalysisAt >= this.cooldownMs) {
        const change = this.pendingChange;
        const controller = new AbortController();
        this.busy = true;
        this.lastAnalysisAt = this.now();
        this.analysisController = controller;
        let analyzed = false;
        try {
          const result = await this.suggest(change.before, change.current, controller.signal);
          analyzed = true;
          if (this.active && generation === this.generation && result?.suggestions?.length) {
            this.emit({
              type: "reply_suggestions",
              message: result.message || "A new message appeared on screen",
              suggestions: result.suggestions.slice(0, 3),
            });
          }
        } catch (error) {
          if (this.active && generation === this.generation && !controller.signal.aborted) this.emit({
            type: "screen_watch_status",
            active: true,
            message: `Watching screen — ${error.message || "reply analysis failed"}`,
          });
        } finally {
          if (generation === this.generation && this.analysisController === controller) {
            this.busy = false;
            this.analysisController = null;
            if (analyzed && this.pendingChange === change) this.pendingChange = null;
          }
        }
      }
    } catch (error) {
      if (this.active && generation === this.generation) this.stop(error.message || "Screen monitoring failed.");
      return;
    }
    this._schedule(this.intervalMs, generation);
  }

  stop(message = "Screen reply watch stopped") {
    this.generation++;
    this.active = false;
    this.analysisController?.abort(new Error("Screen reply watch stopped."));
    this.analysisController = null;
    this.busy = false;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    this.previous = null;
    this.pendingChange = null;
    this.emit({ type: "screen_watch_status", active: false, message });
    return { ok: true, active: false };
  }
}

module.exports = { ReplyWatcher, changedRatio };
