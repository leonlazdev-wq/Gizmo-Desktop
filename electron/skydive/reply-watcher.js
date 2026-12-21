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
    this.timer = null;
    this.busy = false;
    this.lastAnalysisAt = 0;
    this.previous = null;
    this.analysisController = null;
  }

  async start() {
    if (this.active) return { ok: true, active: true };
    this.active = true;
    this.previous = null;
    this.emit({ type: "screen_watch_status", active: true, message: "Watching the screen for new replies" });
    try {
      this.previous = await this.capture();
      if (!this.active) return { ok: true, active: false };
      this._schedule(300);
      return { ok: true, active: true };
    } catch (error) {
      this.stop(error.message || "Could not capture the screen.");
      return { ok: false, error: error.message || "Could not capture the screen." };
    }
  }

  _schedule(delay = this.intervalMs) {
    if (!this.active) return;
    this.timer = this.setTimer(() => this._tick(), delay);
  }

  async _tick() {
    this.timer = null;
    if (!this.active || this.busy) return this._schedule();
    try {
      const screenshot = await this.capture();
      if (!this.active) return;
      const before = this.previous;
      this.previous = screenshot;
      const ratio = before?.dataUrl && screenshot?.dataUrl
        ? changedRatio(before.dataUrl, screenshot.dataUrl, this.nativeImage) : 1;
      if (ratio >= this.changeThreshold && before && this.now() - this.lastAnalysisAt >= this.cooldownMs) {
        this.busy = true;
        this.lastAnalysisAt = this.now();
        this.analysisController = new AbortController();
        try {
          const result = await this.suggest(before.dataUrl, screenshot.dataUrl, this.analysisController.signal);
          if (this.active && result?.suggestions?.length) {
            this.emit({
              type: "reply_suggestions",
              message: result.message || "A new message appeared on screen",
              suggestions: result.suggestions.slice(0, 3),
            });
          }
        } catch (error) {
          if (this.active) this.emit({
            type: "screen_watch_status",
            active: true,
            message: `Watching screen — ${error.message || "reply analysis failed"}`,
          });
        } finally {
          this.busy = false;
          this.analysisController = null;
        }
      }
    } catch (error) {
      if (this.active) this.stop(error.message || "Screen monitoring failed.");
      return;
    }
    this._schedule();
  }

  stop(message = "Screen reply watch stopped") {
    this.active = false;
    this.analysisController?.abort(new Error("Screen reply watch stopped."));
    this.analysisController = null;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    this.previous = null;
    this.emit({ type: "screen_watch_status", active: false, message });
    return { ok: true, active: false };
  }
}

module.exports = { ReplyWatcher, changedRatio };
