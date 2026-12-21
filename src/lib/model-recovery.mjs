export function modelRecoveryFor(message) {
  if (message?.role !== "assistant") return null;
  if (message.modelRecovery?.model) return message.modelRecovery;
  const model = String(message.model || "");
  if (
    message.stopReason === "model_error" &&
    message.provider === "gizmo" &&
    model.startsWith("local:") &&
    model.length > "local:".length &&
    String(message.content || "").includes("cli_model_changed")
  ) {
    return { model: model.slice("local:".length), loadedModel: "" };
  }
  return null;
}
