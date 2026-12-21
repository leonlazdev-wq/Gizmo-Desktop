import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildMediaAnswers } from "../src/lib/media-questions.mjs";
const require = createRequire(import.meta.url);
const { createMediaClient, MEDIA_TOOL_DEFINITIONS } = require("../electron/gizmo-media.js");
const settings = { gizmoServerUrl: "https://example.test", gizmoToken: "test" };

function fixture(responses) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, method: options.method, body: options.body && JSON.parse(options.body) });
    const data = responses.shift();
    if (data instanceof Error) throw data;
    return Response.json(data.body ?? data, { status: typeof data.status === "number" ? data.status : 200 });
  };
  return { calls, client: createMediaClient(settings, { fetchImpl, wait: async () => {} }) };
}

test("media generation reviews a draft, starts once and reports completed outputs", async () => {
  const { calls, client } = fixture([
    { draft: { id: "md_1" }, questions: { questions: [] } },
    { draft: { id: "md_1" } },
    { job_id: "job_1", job: { id: "job_1", status: "queued" } },
    { id: "job_1", status: "running", progress: 0.5, current_step: "render" },
    { id: "job_1", status: "completed", outputs: [{ type: "audio", url: "/api/media/file/music:1" }] },
  ]);
  const progress = [];
  const result = await client.generate({ kind: "music", prompt: "Jazz", duration_s: 30, bpm: 90 },
    { onProgress: (job) => progress.push(job.status) });
  assert.equal(result.outputs[0].type, "audio");
  assert.deepEqual(calls.map((c) => c.method), ["POST", "PATCH", "POST", "GET", "GET"]);
  assert.deepEqual(calls[1].body.answers, { duration_s: 30, bpm: 90 });
  assert.deepEqual(progress, ["queued", "running", "completed"]);
});

test("media generation surfaces server failures and never repeats a start", async () => {
  const { calls, client } = fixture([
    { draft: { id: "md_2" } }, { status: 400, body: { error: "Model unavailable" } },
  ]);
  await assert.rejects(client.generate({ kind: "image", prompt: "Tree" }), /Model unavailable/);
  assert.equal(calls.length, 2);
});

test("stopping an active generation asks the server to cancel the exact job", async () => {
  const controller = new AbortController();
  const { calls, client } = fixture([
    { draft: { id: "md_3" } }, { job_id: "job_3", job: { id: "job_3", status: "running" } },
    { ok: true },
  ]);
  await assert.rejects(client.generate({ kind: "video", prompt: "Ocean" }, {
    signal: controller.signal, onProgress: () => controller.abort(),
  }), /abort|stop/i);
  assert.equal(calls.at(-1).url, "https://example.test/api/media/jobs/job_3/cancel");
});

test("media tools advertise all three kinds and validate empty prompts", async () => {
  assert.deepEqual(MEDIA_TOOL_DEFINITIONS.map((d) => d.name), ["generate_image", "generate_video", "generate_music"]);
  const { calls, client } = fixture([]);
  await assert.rejects(client.generate({ kind: "image", prompt: " " }), /prompt/i);
  assert.equal(calls.length, 0);
});

test("Media Studio preserves server-defined video, music, Elements and file questions", () => {
  const questions = [
    { id: "model_id" },
    { id: "video_backend", type: "single" },
    { id: "video_mode", type: "single" },
    { id: "fps_profile", show_if: { video_backend: "local", model_id: ["ltx-video"] } },
    { id: "source_image_b64", type: "file", show_if: { video_mode: "standard" } },
    { id: "reference_video_b64", type: "file", show_if: { video_backend: "local" } },
    { id: "selected_element_ids", type: "elements", show_if: { video_mode: "standard" } },
    { id: "educational_brief", type: "brief_sources", show_if: { video_mode: "educational" } },
    { id: "time_signature", type: "single", show_if: { model_id: { not: "musicgen-large" } } },
  ];
  const values = {
    model_id: "ltx-video",
    video_backend: "local",
    video_mode: "standard",
    fps_profile: "50",
    source_image_b64: "data:image/png;base64,abc",
    reference_video_b64: "data:video/mp4;base64,abc",
    selected_element_ids: ["character-1"],
    educational_brief: null,
    time_signature: 4,
  };
  const answers = buildMediaAnswers(questions, values);
  assert.deepEqual(answers, {
    model_id: "ltx-video",
    video_backend: "local",
    video_mode: "standard",
    fps_profile: "50",
    source_image_b64: "data:image/png;base64,abc",
    reference_video_b64: "data:video/mp4;base64,abc",
    selected_element_ids: ["character-1"],
    time_signature: 4,
  });
});
