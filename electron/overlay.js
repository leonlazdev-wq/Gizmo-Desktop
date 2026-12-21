const stage = document.getElementById("stage");
let pointerEl = null;
let captionEl = null;
let boxEl = null;

function toPx(xNorm, yNorm) {
  return {
    x: Math.round((Math.max(0, Math.min(1000, Number(xNorm) || 0)) / 1000) * window.innerWidth),
    y: Math.round((Math.max(0, Math.min(1000, Number(yNorm) || 0)) / 1000) * window.innerHeight),
  };
}

function ensurePointer() {
  if (!pointerEl) {
    pointerEl = document.createElement("div");
    pointerEl.className = "gizmo-pointer";
    pointerEl.innerHTML =
      '<svg viewBox="0 0 32 32" fill="none"><path d="M5 4L25 14L15 17L12 27L5 4Z" fill="#34d399" stroke="#09090b" stroke-width="2" stroke-linejoin="round"/></svg>';
    stage.appendChild(pointerEl);
  }
  return pointerEl;
}

function showMark(cmd) {
  const { x, y } = toPx(cmd.x, cmd.y);
  const ptr = ensurePointer();
  ptr.style.opacity = "1";
  ptr.style.transform = `translate(${x}px, ${y}px)`;

  if (["click", "double_click", "right_click", "point"].includes(cmd.action)) {
    const ripple = document.createElement("div");
    ripple.className = "gizmo-ripple";
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    stage.appendChild(ripple);
    setTimeout(() => ripple.remove(), 560);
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
    const cx = Math.min(window.innerWidth - 280, Math.max(16, x));
    const cy = Math.min(window.innerHeight - 56, Math.max(16, y));
    captionEl.style.left = `${cx}px`;
    captionEl.style.top = `${cy}px`;
    captionEl.style.opacity = "1";
  }
}

function clearStage() {
  stage.innerHTML = "";
  pointerEl = null;
  captionEl = null;
  boxEl = null;
}

if (window.skydiveOverlay) {
  window.skydiveOverlay.onCommand((cmd) => {
    if (!cmd) return;
    if (cmd.type === "clear") clearStage();
    else if (cmd.type === "mark") showMark(cmd);
  });
}
