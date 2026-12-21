import test from "node:test";
import assert from "node:assert/strict";
import { modelRecoveryFor } from "../src/lib/model-recovery.mjs";

test("saved model mismatch messages offer recovery after updating", () => {
  const message = {
    role: "assistant", provider: "gizmo", model: "local:fixture.gguf", stopReason: "model_error",
    content: 'Gizmo Server error (HTTP 409): {"code":"cli_model_changed"}',
  };
  assert.deepEqual(modelRecoveryFor(message), { model: "fixture.gguf", loadedModel: "" });
  assert.equal(modelRecoveryFor({ ...message, provider: "custom" }), null);
  assert.equal(modelRecoveryFor({ ...message, role: "user" }), null);
  assert.equal(modelRecoveryFor({ ...message, content: "Another error" }), null);
  assert.deepEqual(modelRecoveryFor({ ...message, modelRecovery: { model: "new.gguf" } }), { model: "new.gguf" });
});
