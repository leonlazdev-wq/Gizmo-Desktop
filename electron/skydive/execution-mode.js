const DRAW_INTENT = /\b(?:draw|circle|outline|sketch|annotate|mark|highlight|arrow|rita|ritar|markera|ring(?:a)? in|rita in)\b/i;
const GUIDE_INTENT = /\b(?:guide(?: me)?|walk me through|show(?: me(?: where| how| the)?| where| how| the)|point(?: me)? to|where (?:is|are)|how do i|help me find|explain where|visa(?: mig)?|peka ut|guida mig|var finns|var är|hur gör jag|hjälp mig hitta)\b/i;
const ACT_INTENT = /\b(?:click|double click|right click|press|pause|play|resume|open|close|type|write|enter|select|choose|scroll|search|navigate|switch|start|stop|turn on|turn off|klicka|tryck|pausa|spela|öppna|stäng|skriv|välj|scrolla|sök|starta|stoppa|slå på|slå av)\b/i;

function resolveSkydiveMode(goal, selectedMode = "act", manuallySelected = false) {
  const selected = ["act", "guide", "draw"].includes(selectedMode) ? selectedMode : "act";
  const request = String(goal || "").trim();
  if (DRAW_INTENT.test(request)) return "draw";
  if (GUIDE_INTENT.test(request)) return "guide";
  if (ACT_INTENT.test(request)) return "act";
  if (manuallySelected) return selected;
  return selected;
}

(function (root) {
  root.GizmoSkydiveMode = { resolveSkydiveMode };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GizmoSkydiveMode;
})(globalThis);
