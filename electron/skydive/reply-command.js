(function (root) {
  function parseReplyAction(text, suggestionCount, selectedIndex = -1) {
    if (!suggestionCount) return null;
    const normalized = String(text || "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase()
      .replace(/^(?:please|could you|can you|would you|kan du|snalla)\s+/u, "");
    const action = normalized.match(/^(?:i\s+(?:like|choose)|jag\s+(?:gillar|valjer)|choose|pick|use|select|type|write|send|submit|skriv|skicka|valj)\b/);
    if (!action) return null;
    const number = normalized.match(/\b(first|1st|one|1|forsta|forst|ett|second|2nd|two|2|andra|tva|third|3rd|three|3|tredje|tre)\b/);
    let index = -1;
    if (number) {
      index = /^(?:first|1st|one|1|forsta|forst|ett)$/.test(number[1]) ? 0
        : /^(?:second|2nd|two|2|andra|tva)$/.test(number[1]) ? 1 : 2;
    } else if (selectedIndex >= 0 && /\b(?:it|that|one|den|det)\b/u.test(normalized)) {
      index = selectedIndex;
    }
    if (index < 0 || index >= suggestionCount) return null;
    const verb = action[0].split(/\s+/u).at(-1);
    if (["send", "submit", "skicka"].includes(verb)) return { kind: "send", index };
    if (["type", "write", "skriv"].includes(verb)) return { kind: "type", index };
    return { kind: "choose", index };
  }

  root.GizmoReplyCommand = { parse: parseReplyAction };
  if (typeof module !== "undefined" && module.exports) module.exports = { parseReplyAction };
})(globalThis);
