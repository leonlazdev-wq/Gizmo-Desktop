const GIZMO_WEB_PARTITION = "persist:gizmo-web";

function parseSafeWebUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === "https:") return url;
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname)) return url;
  } catch {
    // Malformed and opaque URLs are not navigable in the remote window.
  }
  return null;
}

function isAllowedPopupUrl(value) {
  return value === "about:blank" || Boolean(parseSafeWebUrl(value));
}

function createGizmoWebWindow({ BrowserWindow, fromPartition }) {
  let window = null;
  let webSession = null;
  let appOrigin = null;

  const getSession = () => {
    if (webSession) return webSession;
    webSession = fromPartition(GIZMO_WEB_PARTITION);
    const canUsePermission = (permission, requestingOrigin) =>
      requestingOrigin === appOrigin && ["media", "audioCapture", "microphone", "display-capture"].includes(permission);
    webSession.setPermissionRequestHandler((_contents, permission, callback, details = {}) => {
      let requestingOrigin = "";
      try {
        requestingOrigin = new URL(details.requestingUrl || "").origin;
      } catch {
        // Deny malformed and opaque origins below.
      }
      callback(canUsePermission(permission, requestingOrigin));
    });
    webSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
      canUsePermission(permission, requestingOrigin));
    return webSession;
  };

  const makeWindowOptions = () => ({
    width: 1360,
    height: 900,
    minWidth: 900,
    minHeight: 620,
    title: "Gizmo Web App",
    backgroundColor: "#09090b",
    autoHideMenuBar: true,
    webPreferences: {
      session: getSession(),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });

  const configureContents = (contents) => {
    contents.on("will-navigate", (event, url) => {
      if (!parseSafeWebUrl(url)) event.preventDefault();
    });
    contents.on("did-create-window", (child) => configureContents(child.webContents));
    contents.setWindowOpenHandler(({ url }) => {
      // OAuth clients commonly create a synchronous blank popup and navigate
      // it to the identity provider immediately afterward. It inherits the
      // already sandboxed opener's session and web preferences.
      if (!isAllowedPopupUrl(url)) return { action: "deny" };
      if (url === "about:blank") return { action: "allow" };
      return { action: "allow", overrideBrowserWindowOptions: makeWindowOptions() };
    });
  };

  const open = async (value) => {
    const url = parseSafeWebUrl(value);
    if (!url) return { ok: false, error: "Gizmo Web App URL must use HTTPS (or local loopback HTTP)." };
    appOrigin = url.origin;

    if (window && !window.isDestroyed()) {
      window.show();
      window.focus();
      if (new URL(window.webContents.getURL() || url.href).origin !== url.origin) await window.loadURL(url.href);
      return { ok: true, reused: true };
    }

    window = new BrowserWindow(makeWindowOptions());
    const openedWindow = window;
    configureContents(openedWindow.webContents);
    openedWindow.on("closed", () => {
      if (window === openedWindow) window = null;
    });
    try {
      await openedWindow.loadURL(url.href);
      openedWindow.show();
      return { ok: true, reused: false };
    } catch (error) {
      if (window === openedWindow) window = null;
      if (!openedWindow.isDestroyed()) openedWindow.close();
      return { ok: false, error: error?.message || "Could not open the Gizmo Web App." };
    }
  };

  return { open };
}

module.exports = { GIZMO_WEB_PARTITION, parseSafeWebUrl, isAllowedPopupUrl, createGizmoWebWindow };
