function resolveSkydiveMode() {
  // Skydive always runs one unified loop. Drawing, visual guidance, and desktop
  // actions are available together and are selected step-by-step from intent.
  return "act";
}

(function (root) {
  root.GizmoSkydiveMode = { resolveSkydiveMode };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GizmoSkydiveMode;
})(globalThis);
