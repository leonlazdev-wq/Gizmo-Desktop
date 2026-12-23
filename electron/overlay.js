const stage = document.getElementById("stage");
const drawLayer = document.getElementById("draw-layer");
const textLayer = document.getElementById("text-layer");
const edgeGlow = document.getElementById("edge-glow");

let pointerEl = null;
let captionEl = null;
let boxEl = null;
let statusEl = null;
let chatEl = null;
let chatMessages = [];

const SVG_NS = "http://www.w3.org/2000/svg";

const COLOR_MAP = {
  cyan: "#22d3ee",
  emerald: "#34d399",
  green: "#34d399",
  amber: "#fbbf24",
  yellow: "#fbbf24",
  rose: "#fb7185",
  red: "#fb7185",
  white: "#f8fafc",
  purple: "#c084fc",
};

function resolveColor(name) {
  return COLOR_MAP[String(name || "cyan").toLowerCase()] || "#22d3ee";
}

function clampNorm(v, fallback = 500) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1000, n));
}

function toPx(xNorm, yNorm) {
  return {
    x: Math.round((clampNorm(xNorm) / 1000) * window.innerWidth),
    y: Math.round((clampNorm(yNorm) / 1000) * window.innerHeight),
  };
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function ensurePointer() {
  if (!pointerEl) {
    pointerEl = document.createElement("div");
    pointerEl.className = "gizmo-pointer";
    pointerEl.innerHTML =
      '<svg viewBox="0 0 32 32" fill="none"><path d="M5 4L25 14L15 17L12 27L5 4Z" fill="#22d3ee" stroke="#09090b" stroke-width="2" stroke-linejoin="round"/></svg>';
    stage.appendChild(pointerEl);
  }
  return pointerEl;
}

function showMark(cmd) {
  const { x, y } = toPx(cmd.x, cmd.y);
  const ptr = ensurePointer();
  ptr.style.opacity = "1";
  ptr.style.transform = `translate(${x}px, ${y}px)`;

  if (["click", "double_click", "triple_click", "right_click", "point"].includes(cmd.action)) {
    const ripple = document.createElement("div");
    ripple.className = "gizmo-ripple";
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    stage.appendChild(ripple);
    setTimeout(() => ripple.remove(), 580);
  }

  if (cmd.box && typeof cmd.box === "object") {
    if (!boxEl) {
      boxEl = document.createElement("div");
      boxEl.className = "gizmo-box";
      stage.appendChild(boxEl);
    }
    const tl = toPx(cmd.box.x, cmd.box.y);
    const w = Math.max(20, Math.round(((Number(cmd.box.w) || 60) / 1000) * window.innerWidth));
    const h = Math.max(20, Math.round(((Number(cmd.box.h) || 36) / 1000) * window.innerHeight));
    boxEl.style.left = `${tl.x}px`;
    boxEl.style.top = `${tl.y}px`;
    boxEl.style.width = `${w}px`;
    boxEl.style.height = `${h}px`;
    boxEl.style.opacity = "1";
  } else if (boxEl) {
    boxEl.style.opacity = "0";
  }

  if (cmd.caption) {
    if (!captionEl) {
      captionEl = document.createElement("div");
      captionEl.className = "gizmo-caption";
      stage.appendChild(captionEl);
    }
    captionEl.innerHTML = "";
    const dot = document.createElement("span");
    dot.className = "gizmo-caption-dot";
    const label = document.createElement("span");
    label.textContent = `Gizmo · ${cmd.caption}`;
    captionEl.append(dot, label);
    const cx = Math.min(window.innerWidth - 300, Math.max(16, x));
    const cy = Math.min(window.innerHeight - 64, Math.max(16, y));
    captionEl.style.left = `${cx}px`;
    captionEl.style.top = `${cy}px`;
    captionEl.style.opacity = "1";
  }
}

function addLabelTag(xNorm, yNorm, labelText, colorHex) {
  if (!labelText) return;
  const pt = toPx(xNorm, yNorm);
  const tag = document.createElement("div");
  tag.className = "shape-label";
  tag.style.setProperty("--callout-color", colorHex);
  tag.textContent = labelText;
  tag.style.left = `${Math.min(window.innerWidth - 220, Math.max(12, pt.x))}px`;
  tag.style.top = `${Math.min(window.innerHeight - 40, Math.max(12, pt.y - 26))}px`;
  textLayer.appendChild(tag);
}

function renderDrawingItem(item) {
  if (!item || typeof item !== "object") return;
  const color = resolveColor(item.color);

  if (item.type === "box" && item.box) {
    const x = clampNorm(item.box.x, 420);
    const y = clampNorm(item.box.y, 420);
    const w = Math.max(12, Math.min(1000 - x, Number(item.box.w) || 120));
    const h = Math.max(12, Math.min(1000 - y, Number(item.box.h) || 60));
    const rect = svgEl("rect", {
      x,
      y,
      width: w,
      height: h,
      rx: 8,
      fill: `${color}1f`,
      stroke: color,
      "stroke-width": 3,
      filter: "url(#gizmo-glow)",
      class: "draw-shape",
    });
    drawLayer.appendChild(rect);
    if (item.label) addLabelTag(x, y, item.label, color);
    return;
  }

  if (item.type === "circle") {
    const cx = clampNorm(item.x, 500);
    const cy = clampNorm(item.y, 500);
    const r = Math.max(10, Math.min(280, Number(item.radius) || 42));
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const ellipse = svgEl("ellipse", {
      cx,
      cy,
      rx: r,
      ry: r * aspect,
      fill: `${color}18`,
      stroke: color,
      "stroke-width": 3.5,
      filter: "url(#gizmo-glow)",
      class: "draw-shape",
    });
    drawLayer.appendChild(ellipse);
    if (item.label) addLabelTag(cx - r, cy - r * aspect, item.label, color);
    return;
  }

  if (item.type === "arrow") {
    const x1 = clampNorm(item.x, 400);
    const y1 = clampNorm(item.y, 400);
    const x2 = clampNorm(item.to_x, 540);
    const y2 = clampNorm(item.to_y, 320);

    // Subtle curve for a hand-annotated Skydive look
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 - 22;
    const d = `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
    const line = svgEl("path", {
      d,
      fill: "none",
      stroke: color,
      "stroke-width": 3.8,
      "stroke-linecap": "round",
      filter: "url(#gizmo-glow)",
      class: "draw-shape",
    });
    drawLayer.appendChild(line);

    // Arrowhead angled along the tangent at (x2, y2)
    const angle = Math.atan2(y2 - my, x2 - mx);
    const headLen = 16;
    const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
    const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
    const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
    const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
    const head = svgEl("path", {
      d: `M ${ax1} ${ay1} L ${x2} ${y2} L ${ax2} ${ay2}`,
      fill: "none",
      stroke: color,
      "stroke-width": 3.8,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      filter: "url(#gizmo-glow)",
      class: "draw-shape",
    });
    drawLayer.appendChild(head);

    if (item.label) addLabelTag(x1, y1, item.label, color);
    return;
  }

  if (item.type === "path" && Array.isArray(item.points) && item.points.length >= 2) {
    const pts = item.points.map((p) => [clampNorm(p[0], 0), clampNorm(p[1], 0)]);
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      d += ` L ${pts[i][0]} ${pts[i][1]}`;
    }
    const pathEl = svgEl("path", {
      d,
      fill: "none",
      stroke: color,
      "stroke-width": Math.max(2, Math.min(12, Number(item.stroke_width) || 4)),
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      filter: "url(#gizmo-glow)",
      class: "draw-shape",
    });
    drawLayer.appendChild(pathEl);
    if (item.label) addLabelTag(pts[0][0], pts[0][1], item.label, color);
    return;
  }

  if (item.type === "text" && item.text) {
    const pt = toPx(item.x, item.y);
    const box = document.createElement("div");
    const sizeCls =
      item.size === "lg" ? "size-lg" : item.size === "sm" ? "size-sm" : "size-md";
    box.className = `screen-callout ${sizeCls}${item.bg === false ? " no-bg" : ""}`;
    box.style.setProperty("--callout-color", color);
    box.textContent = item.text;
    box.style.left = `${Math.min(window.innerWidth - 320, Math.max(16, pt.x))}px`;
    box.style.top = `${Math.min(window.innerHeight - 90, Math.max(16, pt.y))}px`;
    textLayer.appendChild(box);
  }
}

function clearPointer() {
  pointerEl?.remove();
  captionEl?.remove();
  boxEl?.remove();
  pointerEl = null;
  captionEl = null;
  boxEl = null;
}

function showStatusText(text) {
  if (!text) return;
  if (!statusEl) {
    statusEl = document.createElement("div");
    statusEl.className = "gizmo-status-text";
    stage.appendChild(statusEl);
  }
  statusEl.textContent = String(text);
  statusEl.style.opacity = "1";
}

function clearDrawings() {
  drawLayer.innerHTML = "";
  textLayer.innerHTML = "";
  statusEl?.remove();
  chatEl?.remove();
  statusEl = null;
  chatEl = null;
  chatMessages = [];
}

function showChatMessage(command) {
  const role = command.role === "user" ? "user" : "assistant";
  const text = String(command.text || "").trim();
  if (!text) return;
  if (role === "user") chatMessages = [{ role, text: text.slice(0, 320) }];
  else chatMessages = [...chatMessages, { role, text: text.slice(0, 320) }].slice(-6);

  if (!chatEl) {
    chatEl = document.createElement("section");
    chatEl.className = "gizmo-chat";
    chatEl.setAttribute("aria-live", "polite");
    const title = document.createElement("div");
    title.className = "gizmo-chat-title";
    title.textContent = "Gizmo Skydive";
    chatEl.appendChild(title);
    const list = document.createElement("div");
    list.className = "gizmo-chat-list";
    chatEl.appendChild(list);
    stage.appendChild(chatEl);
  }

  const list = chatEl.querySelector(".gizmo-chat-list");
  list.replaceChildren();
  for (const message of chatMessages) {
    const bubble = document.createElement("div");
    bubble.className = `gizmo-chat-message ${message.role}`;
    const label = document.createElement("span");
    label.className = "gizmo-chat-speaker";
    label.textContent = message.role === "user" ? "You" : "Gizmo";
    const body = document.createElement("span");
    body.className = "gizmo-chat-body";
    body.textContent = message.text;
    bubble.append(label, body);
    list.appendChild(bubble);
  }
  list.scrollTop = list.scrollHeight;
}

function clearAll() {
  clearPointer();
  clearDrawings();
  edgeGlow.classList.remove("active");
}

if (window.skydiveOverlay) {
  window.skydiveOverlay.onCommand((cmd) => {
    if (!cmd) return;
    if (cmd.type === "clear") {
      clearAll();
    } else if (cmd.type === "clear_pointer") {
      clearPointer();
    } else if (cmd.type === "clear_drawings") {
      clearDrawings();
    } else if (cmd.type === "edge_glow") {
      edgeGlow.classList.toggle("active", Boolean(cmd.active));
    } else if (cmd.type === "mark") {
      showMark(cmd);
    } else if (cmd.type === "status_text") {
      showStatusText(cmd.text || "");
    } else if (cmd.type === "chat_message") {
      showChatMessage(cmd);
    } else if (cmd.type === "draw" && Array.isArray(cmd.items)) {
      for (const item of cmd.items) {
        renderDrawingItem(item);
      }
    }
  });
}
