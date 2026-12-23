function getHudTopCenterBounds(display, width = 700, height = 170, topOffset = 12) {
  const area = display?.workArea || display?.bounds || { x: 0, y: 0, width: 1920, height: 1080 };
  const safeWidth = Math.max(1, Math.min(Number(width) || 700, Number(area.width) || 700));
  const safeHeight = Math.max(1, Number(height) || 170);
  return {
    x: Math.round((Number(area.x) || 0) + ((Number(area.width) || safeWidth) - safeWidth) / 2),
    y: Math.round((Number(area.y) || 0) + Math.max(0, Number(topOffset) || 0)),
    width: safeWidth,
    height: safeHeight,
  };
}

function attachHudPersistence(hud, { isCurrent = () => true, isClosing = () => false, schedule = setTimeout } = {}) {
  const reinforce = () => {
    if (hud.isDestroyed?.() || !isCurrent() || isClosing()) return;
    try {
      hud.setAlwaysOnTop(true, "screen-saver");
      hud.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      hud.moveTop?.();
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
  const onShow = () => schedule(reinforce, 40);
  hud.on("hide", onHide);
  hud.on("minimize", onMinimize);
  hud.on("blur", onBlur);
  hud.on("show", onShow);
  reinforce();
  return () => {
    hud.removeListener("hide", onHide);
    hud.removeListener("minimize", onMinimize);
    hud.removeListener("blur", onBlur);
    hud.removeListener("show", onShow);
  };
}

module.exports = { attachHudPersistence, getHudTopCenterBounds };
