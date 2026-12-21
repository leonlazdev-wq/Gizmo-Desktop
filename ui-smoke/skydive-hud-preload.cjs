// Simulated desktop bridge for the isolated HUD smoke test.
window.skydiveHud = {
  run: async (payload) => {
    window.dispatchEvent(new CustomEvent("fixture-goal", { detail: payload }));
    return { ok: true };
  },
  stop: async () => ({ ok: true }),
  approve: async () => ({ ok: true }),
  clearDrawings: async () => ({ ok: true }),
  closeHud: async () => ({ ok: true }),
  getSettings: async () => ({}),
  onEvent: () => {},
  onHudState: (fn) => window.addEventListener("fixture-hud-state", (event) => fn(event.detail)),
};
