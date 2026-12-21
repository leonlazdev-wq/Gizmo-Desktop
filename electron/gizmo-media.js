const { setTimeout: sleep } = require("node:timers/promises");
const { cleanBaseUrl, gizmoHeaders } = require("./provider-client");

const MEDIA_TOOL_DEFINITIONS = [
  ["image", "Create images using the signed-in Gizmo server."],
  ["video", "Create a video using the signed-in Gizmo server."],
  ["music", "Compose music using the signed-in Gizmo server."],
].map(([kind, description]) => ({
  name: "generate_" + kind,
  category: "media",
  description: description + " Ask for approval before starting generation.",
  params: {
    prompt: "Detailed production prompt",
    model_id: "optional model ID",
    ...(kind === "image" ? { count: "integer? number of images, 1 to 4" } : { duration_s: "number? duration in seconds" }),
    ...(kind === "music" ? {
      lyrics: "optional lyrics", bpm: "number? tempo", instrumental: "boolean? instrumental only",
    } : {}),
  },
}));

function abortError() {
  const error = new Error("Media generation stopped.");
  error.name = "AbortError";
  return error;
}

function checkAbort(signal) {
  if (signal?.aborted) throw abortError();
}

function createMediaClient(settings = {}, { fetchImpl = globalThis.fetch, wait = sleep } = {}) {
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  const headers = () => gizmoHeaders(settings);

  async function request(endpoint, method = "GET", body, signal) {
    if (!base || !String(settings.gizmoToken || "").trim()) {
      throw new Error("Sign in to your Gizmo server to use media generation.");
    }
    const timeout = AbortSignal.timeout(45000);
    const response = await fetchImpl(base + endpoint, {
      method,
      headers: headers(),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || data.message || `Gizmo returned HTTP ${response.status}.`);
    return data;
  }

  async function createDraft({ kind, prompt, model_id, duration_s } = {}) {
    if (!["image", "video", "music"].includes(kind)) throw new Error("Choose image, video or music.");
    const text = String(prompt || "").trim();
    if (!text) throw new Error("A media prompt is required.");
    const body = { kind, prompt: text };
    if (model_id) body.model_id = String(model_id);
    if (duration_s != null) body.duration_s = duration_s;
    const data = await request("/api/media/drafts", "POST", body);
    if (!data.draft?.id) throw new Error("Gizmo did not return a media draft.");
    return data;
  }

  async function updateDraft(id, answers) {
    return request(`/api/media/drafts/${encodeURIComponent(id)}`, "PATCH", { answers });
  }

  async function confirmDraft(id) {
    const data = await request(`/api/media/drafts/${encodeURIComponent(id)}/confirm`, "POST", {});
    if (!data.job_id || !data.job) throw new Error("Gizmo did not return a media job.");
    return data.job;
  }

  async function cancelJob(id) {
    return request(`/api/media/jobs/${encodeURIComponent(id)}/cancel`, "POST", {});
  }

  async function waitForJob(initial, { signal, onProgress } = {}) {
    const id = initial?.id;
    if (!id) throw new Error("Gizmo did not return a media job ID.");
    let job = initial;
    let failures = 0;
    try {
      while (true) {
        checkAbort(signal);
        onProgress?.(job);
        if (job.status === "completed") return job;
        if (job.status === "failed" || job.status === "cancelled") {
          throw new Error(job.error || job.message || `Media job ${job.status}.`);
        }
        await wait(2000, undefined, { signal });
        try {
          job = await request(`/api/media/jobs/${encodeURIComponent(id)}`, "GET", undefined, signal);
          if (!job.id || !job.status) throw new Error("Invalid media job response.");
          failures = 0;
        } catch (error) {
          checkAbort(signal);
          if (++failures >= 3) throw new Error(`Could not check media job ${id}. ${error.message}`);
        }
      }
    } catch (error) {
      if (signal?.aborted) {
        // A stopped client must also ask the server to stop its own generation.
        try { await cancelJob(id); } catch { /* The job ID remains available in the server gallery. */ }
        throw abortError();
      }
      throw error;
    }
  }

  async function generate(options = {}, controls = {}) {
    checkAbort(controls.signal);
    const draft = await createDraft(options);
    checkAbort(controls.signal);
    const answers = {};
    for (const key of ["model_id", "count", "duration_s", "lyrics", "bpm", "instrumental"]) {
      if (options[key] != null) answers[key] = options[key];
    }
    return runDraft(draft.draft.id, answers, controls);
  }

  async function runDraft(id, answers = {}, controls = {}) {
    checkAbort(controls.signal);
    if (Object.keys(answers).length) await updateDraft(id, answers);
    checkAbort(controls.signal);
    // Receive the job ID even if the user stops during the confirm request.
    const job = await confirmDraft(id);
    return waitForJob(job, controls);
  }

  return { createDraft, updateDraft, confirmDraft, cancelJob, waitForJob, runDraft, generate };
}

module.exports = { createMediaClient, MEDIA_TOOL_DEFINITIONS };
