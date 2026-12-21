import React, { useState } from "react";

function MediaItem({ output, index }) {
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = async () => {
    setBusy(true);
    setNotice("");
    try {
      const result = await window.gizmo.previewMedia(output);
      if (!result?.ok) throw new Error(result?.error || "Preview failed.");
      setPreview(result.dataUrl);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setNotice("");
    try {
      const result = await window.gizmo.saveMedia(output);
      if (result?.canceled) return;
      if (!result?.ok) throw new Error(result?.error || "Save failed.");
      setNotice("Saved to " + result.path);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border p-3" style={{ borderColor: "var(--border-subtle)" }}>
      <div className="text-[12px] font-medium" style={{ color: "var(--text-main)" }}>
        {output.filename || `Generated ${output.type || "media"} ${index + 1}`}
      </div>
      {preview && (output.type === "image" ? (
        <img src={preview} alt={output.prompt || "Generated image"} className="max-h-80 max-w-full rounded-lg" />
      ) : output.type === "video" ? (
        <video src={preview} controls className="max-h-80 w-full rounded-lg" />
      ) : output.type === "audio" ? <audio src={preview} controls className="w-full" /> : null)}
      <div className="flex gap-2">
        {!preview && <button type="button" className="gizmo-btn accent-soft rounded-lg border px-3 py-1 text-[12px]"
          disabled={busy} onClick={load}>Preview</button>}
        <button type="button" className="gizmo-btn rounded-lg border px-3 py-1 text-[12px]"
          style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
          disabled={busy} onClick={save}>Save file</button>
      </div>
      {notice && <p role="status" className="text-[12px]" style={{ color: "var(--text-muted)" }}>{notice}</p>}
    </div>
  );
}

export default function MediaOutputs({ outputs = [] }) {
  return (
    <div className="space-y-2">
      {outputs.filter((item) => item?.url).map((output, index) => (
        <MediaItem key={output.url + index} output={output} index={index} />
      ))}
    </div>
  );
}
