const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { cleanBaseUrl, gizmoHeaders } = require("./provider-client");

const PREVIEW_LIMIT = 24 * 1024 * 1024;

async function fetchMediaOutput(settings, output, fetchImpl = globalThis.fetch) {
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  const url = String(output?.url || "");
  if (!base || !settings.gizmoToken || !url.startsWith("/api/")) {
    throw new Error("A signed-in Gizmo server and a media output are required.");
  }
  const response = await fetchImpl(base + url, {
    headers: gizmoHeaders(settings), signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) throw new Error(`Could not retrieve media (HTTP ${response.status}).`);
  return response;
}

function mediaMime(response, output) {
  const type = String(response.headers.get("content-type") || "").split(";")[0].trim();
  if (/^(image|audio|video)\//i.test(type)) return type;
  const ext = path.extname(String(output?.filename || "")).toLowerCase();
  const byExtension = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".mp4": "video/mp4", ".webm": "video/webm" };
  return byExtension[ext] || ({ image: "image/png", audio: "audio/mpeg", video: "video/mp4" }[output?.type] || "");
}

async function previewMedia(settings, output, fetchImpl) {
  const response = await fetchMediaOutput(settings, output, fetchImpl);
  if (Number(response.headers.get("content-length")) > PREVIEW_LIMIT) {
    await response.body?.cancel();
    throw new Error("This file is too large to preview. Save it to play it locally.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > PREVIEW_LIMIT) throw new Error("This file is too large to preview. Save it to play it locally.");
    chunks.push(Buffer.from(chunk));
  }
  const mime = mediaMime(response, output);
  if (!mime) throw new Error("This media type cannot be previewed.");
  return { dataUrl: `data:${mime};base64,${Buffer.concat(chunks).toString("base64")}` };
}

async function saveMedia(settings, output, destination, fetchImpl) {
  const response = await fetchMediaOutput(settings, output, fetchImpl);
  const temp = path.join(path.dirname(destination), `.gizmo-${randomUUID()}.tmp`);
  try {
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temp, { flags: "wx" }));
    await fs.promises.rename(temp, destination);
  } finally {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
  }
  return { path: destination };
}

module.exports = { PREVIEW_LIMIT, previewMedia, saveMedia };
