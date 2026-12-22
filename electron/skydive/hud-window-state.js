function attachHudPersistence(hud, { isCurrent = () => true, isClosing = () => false, schedule = setTimeout } = {}) {
  const reinforce = () => {
    if (hud.isDestroyed?.() || !isCurrent() || isClosing()) return;
    try {
      hud.setAlwaysOnTop(true);
      hud.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch {
      // Some compositors reject changing window state during shutdown.
    }
  };
  const restore = ({ raise = false } = {}) => {
    if (hud.isDestroyed?.() || !isCurrent() || isClosing()) return;
    reinforce();
    if (raise || !hud.isVisible?.()) {
      try {
        hud.showInactive();
      } catch {
        // The window may have started closing while the compositor event queued.
      }
    }
  };
  const onHide = () => schedule(restore, 80);
  const onMinimize = (event) => {
    event?.preventDefault?.();
    schedule(restore, 80);
  };
  // Some Wayland compositors leave the HUD visible but stack it below a newly
  // focused browser window. Re-showing it inactive restores its z-order while
  // letting the browser keep keyboard focus.
  const onBlur = () => schedule(() => restore({ raise: true }), 80);
  hud.on("hide", onHide);
  hud.on("minimize", onMinimize);
  hud.on("blur", onBlur);
  reinforce();
  return () => {
    hud.removeListener("hide", onHide);
    hud.removeListener("minimize", onMinimize);
    hud.removeListener("blur", onBlur);
  };
}

module.exports = { attachHudPersistence };
