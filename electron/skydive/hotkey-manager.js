// Keep the previous shortcut working when a new one cannot be registered.
function createHotkeyManager(shortcuts, activate) {
  let active = "";
  let status = { requested: "", active: "", registered: false, error: "" };
  const register = (key) => {
    try { return Boolean(shortcuts.register(key, activate)); } catch { return false; }
  };
  return {
    configure(value) {
      const requested = String(value || "CommandOrControl+Shift+G").trim();
      if (requested === active && active) {
        status = { requested, active, registered: true, error: "" };
        return { ...status };
      }
      const previous = active;
      if (previous) shortcuts.unregister(previous);
      active = "";
      if (requested && register(requested)) {
        active = requested;
        status = { requested, active, registered: true, error: "" };
      } else {
        if (previous && register(previous)) active = previous;
        status = { requested, active, registered: false,
          error: "The shortcut could not be registered. Choose another shortcut or open Skydive from the app." };
      }
      return { ...status };
    },
    status: () => ({ ...status }),
    close() {
      if (active) shortcuts.unregister(active);
      active = "";
    },
  };
}

module.exports = { createHotkeyManager };
