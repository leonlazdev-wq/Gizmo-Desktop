const DRAW_INTENT = /\b(?:draw|circle|outline|sketch|annotate|mark|highlight|arrow|rita|ritar|markera|ring(?:a)? in|rita in)\b/i;
const GUIDE_INTENT = /\b(?:guide me|walk me through|show(?: me(?: where| how| the)?| where| how| the)|point(?: me)? to|where (?:is|are)|how do i|help me find|explain where|visa(?: mig)?|peka ut|guida mig|var finns|var är|hur gör jag|hjälp mig hitta)\b/i;

function resolveSkydiveMode(goal, selectedMode = "act", manuallySelected = false) {
  const selected = ["act", "guide", "draw"].includes(selectedMode) ? selectedMode : "act";
  if (manuallySelected) return selected;
  const request = String(goal || "").trim();
  if (DRAW_INTENT.test(request)) return "draw";
  if (GUIDE_INTENT.test(request)) return "guide";
  return selected;
}

(function (root) {
  root.GizmoSkydiveMode = { resolveSkydiveMode };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GizmoSkydiveMode;
})(globalThis);
