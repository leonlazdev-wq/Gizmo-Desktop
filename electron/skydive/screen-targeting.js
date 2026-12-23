function normalizeText(value) {
  return String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function parseTesseractTsv(tsv, width, height) {
  const screenWidth = Math.max(1, Number(width) || 1);
  const screenHeight = Math.max(1, Number(height) || 1);
  const groups = new Map();
  const lines = String(tsv || "").split(/\r?\n/);
  for (const row of lines.slice(1)) {
    const columns = row.split("\t");
    if (columns.length < 12 || Number(columns[0]) !== 5) continue;
    const confidence = Number(columns[10]);
    const text = columns.slice(11).join("\t").trim();
    const left = Number(columns[6]);
    const top = Number(columns[7]);
    const boxWidth = Number(columns[8]);
    const boxHeight = Number(columns[9]);
    if (!text || !Number.isFinite(confidence) || confidence < 25 ||
        ![left, top, boxWidth, boxHeight].every(Number.isFinite) || boxWidth < 1 || boxHeight < 1) continue;
    const key = columns.slice(1, 5).join(":");
    const group = groups.get(key) || {
      words: [], left, top, right: left + boxWidth, bottom: top + boxHeight, confidence: 0,
    };
    group.words.push(text);
    group.left = Math.min(group.left, left);
    group.top = Math.min(group.top, top);
    group.right = Math.max(group.right, left + boxWidth);
    group.bottom = Math.max(group.bottom, top + boxHeight);
    group.confidence += confidence;
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const text = group.words.join(" ");
    return {
      text,
      normalized: normalizeText(text),
      x: Math.round(((group.left + group.right) / 2 / screenWidth) * 1000),
      y: Math.round(((group.top + group.bottom) / 2 / screenHeight) * 1000),
      w: Math.round(((group.right - group.left) / screenWidth) * 1000),
      h: Math.round(((group.bottom - group.top) / screenHeight) * 1000),
      confidence: Math.round(group.confidence / group.words.length),
    };
  }).filter((item) => item.normalized);
}

function findScreenTextTarget(targets, requestedText, hintX, hintY) {
  const requested = normalizeText(requestedText);
  if (!requested) return null;
  const hasHint = hintX !== undefined && hintY !== undefined && Number.isFinite(Number(hintX)) && Number.isFinite(Number(hintY));
  const matches = (targets || []).flatMap((target) => {
    const value = target?.normalized || normalizeText(target?.text);
    if (!value) return [];
    const exact = value === requested;
    const contains = requested.length >= 3 && (value.includes(requested) || requested.includes(value));
    if (!exact && !contains) return [];
    const proximity = hasHint
      ? Math.hypot((Number(target.x) - Number(hintX)) / 1000, (Number(target.y) - Number(hintY)) / 1000)
      : Number.POSITIVE_INFINITY;
    return [{ target, exact, proximity }];
  });
  const exactMatches = matches.filter((match) => match.exact);
  const candidates = exactMatches.length ? exactMatches : matches;
  if (!candidates.length || (candidates.length > 1 && !hasHint)) return null;
  candidates.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    if (Math.abs(a.proximity - b.proximity) > 0.001) return a.proximity - b.proximity;
    return Number(b.target.confidence || 0) - Number(a.target.confidence || 0);
  });
  return candidates[0]?.target || null;
}

module.exports = { normalizeText, parseTesseractTsv, findScreenTextTarget };
