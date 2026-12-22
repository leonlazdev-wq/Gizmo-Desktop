const TOKEN_NAME = "skydivePortalRestoreToken";

function createPortalTokenStore({
  getSecret = require("../secrets-store").getSecret,
  setSecret = require("../secrets-store").setSecret,
  deleteSecret = require("../secrets-store").deleteSecret,
  baseDir,
} = {}) {
  const withBase = (fn, ...args) => baseDir ? fn(...args, baseDir) : fn(...args);
  return {
    load() {
      try {
        const token = withBase(getSecret, TOKEN_NAME);
        return typeof token === "string" && token.length <= 4096 ? token : "";
      } catch {
        return "";
      }
    },
    save(token) {
      const clean = typeof token === "string" ? token.trim() : "";
      if (!clean || clean.length > 4096) return false;
      withBase(setSecret, TOKEN_NAME, clean);
      return true;
    },
    clear() {
      withBase(deleteSecret, TOKEN_NAME);
    },
  };
}

module.exports = { createPortalTokenStore, TOKEN_NAME };
