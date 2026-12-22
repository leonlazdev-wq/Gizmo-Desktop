const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.setPath("userData", process.env.GIZMO_UI_SMOKE_PROFILE);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1440, height: 900,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), backgroundThrottling: false },
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    console.error("Renderer exited:", details.reason);
    app.exit(1);
  });
  await win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  win.webContents.on("console-message", (event) => console.error("Renderer console:", event.message));
  const js = async (code) => {
    try { return await win.webContents.executeJavaScript(code); }
    catch (error) { throw new Error("Renderer script failed: " + code + " " + error.message); }
  };
  async function until(code) {
    for (let i = 0; i < 100; i++) {
      const value = await js(code);
      if (value) return value;
      await delay(100);
    }
    throw new Error("Timed out waiting for " + code);
  }
  async function clickButton(text, startsWith = false) {
    const match = startsWith ? "startsWith" : "includes";
    await until("Array.from(document.querySelectorAll('button')).some(b => b.textContent.trim()." +
      match + "(" + JSON.stringify(text) + "))");
    await js("Array.from(document.querySelectorAll('button')).filter(b => b.textContent.trim()." +
      match + "(" + JSON.stringify(text) + ")).at(-1).click()");
  }

  await until("document.body.innerText.includes('What should we build?')");
  await clickButton("Sign In", true);
  await clickButton("Use public Gizmo");
  await until("document.querySelector('[placeholder^=\"http://127.0.0.1:7861 or\"]')?.value === 'https://gizmo-ai.com'");
  await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await until("!document.querySelector('[placeholder^=\"http://127.0.0.1:7861 or\"]')");
  await clickButton("Settings", true);
  await until("Array.from(document.querySelectorAll('nav button')).some(b => b.textContent.trim() === 'Code Mode')");
  await clickButton("Code Mode", true);
  await until("document.querySelector('#context-budget')?.value === '72000'");
  await js("(() => { const el = document.querySelector('#context-budget'); " +
    "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '48000'); " +
    "el.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await clickButton("Save Settings");
  await until("window.gizmo.getSettings().then(s => Number(s.code.contextBudgetChars) === 48000)");
  await until("!document.querySelector('#context-budget')");
  await js("document.querySelector('[aria-label=\"Open composer actions\"]').click()");
  await clickButton("Built-in & custom instructions");
  await until("document.body.innerText.includes('Skills Library') && document.body.innerText.includes('Component Tests')");
  await js("document.querySelector('[aria-label=\"Close skills drawer\"]').click()");
  await until("!document.querySelector('[aria-label=\"Skills Drawer\"]')");
  await js("(() => { const el = document.querySelector('textarea'); " +
    "Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Test a component'); " +
    "el.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await until("Array.from(document.querySelectorAll('button')).some(b => b.textContent.trim() === 'Send' && !b.disabled)");
  await clickButton("Send");
  await until("document.querySelector('[aria-label=\"Skills used for this response\"]')?.textContent.includes('Component Tests')");
  await until("document.body.innerText.includes('Earlier context was condensed')");
  await clickButton("Continue work");
  await until("document.body.innerText.includes('Completed after retry.')");
  await until("Boolean(document.querySelector('[aria-label=\"Revert src/item.js\"]'))");
  await js("document.querySelector('[aria-label=\"Revert src/item.js\"]').click()");
  await until("document.querySelector('[role=alert]')?.textContent.includes('File changed since the last edit')");
  await js("document.querySelector('[aria-label=\"Revert src/item.js\"]').click()");
  await until("!document.querySelector('[aria-label=\"Revert src/item.js\"]')");
  await until("window.gizmo.getRevertRequests().then(r => r.length === 2 && r.every(x => " +
    "x.path === 'src/item.js' && x.revision === 'fixture-revision'))");
  await js("(() => { const el = document.querySelector('textarea'); " +
    "Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Try the local model'); " +
    "el.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await clickButton("Send");
  await clickButton("Load selected model");
  await until("document.body.innerText.includes('Model temporarily unavailable')");
  await clickButton("Load selected model");
  await until("document.body.innerText.includes('Model loaded. Continue when ready.')");
  await clickButton("Continue work");
  await until("document.body.innerText.includes('Recovered model successfully.')");
  await clickButton("Gizmo Hub");
  await until("document.body.innerText.includes('Open the full Gizmo Web App')");
  await clickButton("Open Gizmo Web App");
  await until("document.body.innerText.includes('Gizmo Web App opened.')");
  await until("window.gizmo.getWebAppRequests().then(r => r.length === 1 && r[0] === 'http://127.0.0.1:7861')");
  if (await js("Boolean(document.querySelector('iframe'))")) throw new Error("Gizmo Hub must not frame the public app");
  await clickButton("Gizmo Hub");
  await until("Boolean(document.querySelector('textarea'))");
  const hud = new BrowserWindow({
    show: false, webPreferences: {
      preload: path.join(__dirname, "skydive-hud-preload.cjs"), contextIsolation: false, nodeIntegration: false, backgroundThrottling: false,
    },
  });
  const hudJs = async (code) => {
    try { return await hud.webContents.executeJavaScript(code); }
    catch (error) { throw new Error("HUD script failed: " + code + " " + error.message); }
  };
  hud.webContents.on("console-message", (event) => console.error("HUD console:", event.message));
  hud.webContents.on("did-fail-load", (_event, code, description, url) => console.error("HUD load failed:", code, description, url));
  async function hudUntil(code) {
    for (let i = 0; i < 80; i++) {
      if (await hudJs(code)) return;
      await delay(100);
    }
    const details = await hudJs("JSON.stringify({status:document.getElementById('status-text')?.textContent," +
      "voice:typeof window.GizmoVoiceSession,bridge:typeof window.skydiveHud,mode:typeof window.GizmoSkydiveMode," +
      "ready:document.documentElement.dataset.skydiveHudReady,sessions:window.__speechSessions?.length})");
    throw new Error("Timed out waiting for HUD " + code + " " + details);
  }
  await hud.loadFile(path.join(__dirname, "..", "electron", "skydive-hud.html"));
  await hudUntil("document.documentElement.dataset.skydiveHudReady === 'true'");
  // Create the speech mock in the page world, as the real Web Speech API lives there.
  await hudJs(`window.__speechSessions = []; window.__skydiveGoals = [];
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: class {
      constructor() { window.__speechSessions.push(this); }
      start() { this.started = true; queueMicrotask(() => this.onstart?.()); }
      abort() {}
    } });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    window.addEventListener('fixture-goal', e => window.__skydiveGoals.push(e.detail));`);
  await hudJs("window.dispatchEvent(new CustomEvent('fixture-hud-state', {detail:{startListening:true}}))");
  await hudUntil("document.getElementById('status-text').textContent.includes('Listening')");
  await hudJs("window.dispatchEvent(new CustomEvent('fixture-hud-state', {detail:{startListening:true}}))");
  await hudUntil("window.__speechSessions.length === 1");
  await hudJs("window.__speechSessions[0].onerror({error:'not-allowed'})");
  await hudUntil("document.getElementById('status-text').textContent.includes('permission was denied')");
  await hudJs("document.getElementById('cmd-input').value = 'Show the current time'; " +
    "document.getElementById('cmd-form').requestSubmit()");
  await hudUntil("window.__skydiveGoals.length === 1 && window.__skydiveGoals[0].goal === 'Show the current time'");
  hud.close();
  await js("(() => { const el = document.querySelector('textarea'); " +
    "Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Run check'); " +
    "el.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await clickButton("Send");
  await until("document.body.innerText.includes('Running check...')");
  await until("document.body.innerText.includes('Command completed.')");
  if (process.env.GIZMO_UI_SMOKE_SCREENSHOT) {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(process.env.GIZMO_UI_SMOKE_SCREENSHOT, image.toPNG());
  }
  console.log("UI smoke passed: settings, skills, streaming, continuation, model recovery, Gizmo Hub, Skydive startup and patch undo.");
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
setTimeout(() => { console.error("UI smoke timed out."); app.exit(1); }, 30000);
