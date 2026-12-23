import React, { useEffect, useRef, useState } from "react";
import MediaOutputs from "./MediaOutputs";
import { buildMediaAnswers, visibleMediaQuestion } from "../lib/media-questions.mjs";

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type, data_url: String(reader.result || "") });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export default function MediaStudio({ onClose }) {
  const [kind, setKind] = useState("image");
  const [prompt, setPrompt] = useState("");
  const [videoSeconds, setVideoSeconds] = useState(10);
  const [review, setReview] = useState(null);
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [outputs, setOutputs] = useState([]);
  const [error, setError] = useState("");
  const request = useRef(null);

  useEffect(() => {
    const unsubscribe = window.gizmo?.onMediaProgress?.(({ requestId, job }) => {
      if (request.current === requestId) setProgress(job);
    });
    return () => {
      unsubscribe?.();
      if (request.current) window.gizmo?.cancelMedia?.(request.current);
    };
  }, []);

  const reviewDraft = async (event) => {
    event.preventDefault();
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError("");
    setOutputs([]);
    try {
      const result = await window.gizmo.reviewMedia({
        kind, prompt, ...(kind === "video" ? { duration_s: Number(videoSeconds) || 10 } : {}),
      });
      if (!result?.ok) throw new Error(result?.error || "Could not review media settings.");
      const allQuestions = result.questions?.questions || [];
      setValues({ prompt: result.draft.prompt || prompt, ...Object.fromEntries(allQuestions.map((q) => [q.id, q.value])) });
      setReview({ id: result.draft.id, questions: allQuestions });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!review || busy) return;
    const id = `media-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    request.current = id;
    setBusy(true);
    setError("");
    setProgress({ status: "starting" });
    setOutputs([]);
    try {
      const answers = buildMediaAnswers(review.questions, values);
      const result = await window.gizmo.runMedia({ requestId: id, draftId: review.id, answers });
      if (!result?.ok) throw new Error(result?.error || "Media generation failed.");
      setOutputs(result.job?.outputs || []);
      setReview(null);
      setProgress(result.job);
    } catch (err) {
      setError(err.message);
      setProgress(null);
      setReview(null);
    } finally {
      request.current = null;
      setBusy(false);
    }
  };

  const selectedModel = review?.questions.find((q) => q.id === "model_id");
  const modelUnavailable = selectedModel?.options?.find((option) => option.value === values.model_id)?.disabled;
  const setQuestionValue = (id, value) => setValues((current) => ({ ...current, [id]: value }));
  const addQuestionFiles = async (question, files) => {
    try {
      const readFiles = await Promise.all(Array.from(files || []).map(readAsDataUrl));
      if (question.type === "brief_sources") {
        const brief = values[question.id] || {};
        setQuestionValue(question.id, { ...brief, uploads: [...(brief.uploads || []), ...readFiles].slice(0, 5) });
      } else {
        const encoded = readFiles.map((file) => file.data_url);
        setQuestionValue(question.id, question.multiple ? encoded : encoded[0] || "");
      }
    } catch (err) {
      setError(err.message || "Could not read the selected file.");
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog"
      aria-modal="true" aria-label="Media Studio">
      <div className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border p-5 shadow-xl"
        style={{ backgroundColor: "var(--bg-secondary)", borderColor: "var(--border-subtle)", color: "var(--text-main)" }}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Media Studio</h2>
          <button type="button" disabled={busy} onClick={onClose} className="gizmo-btn rounded-lg px-3 py-1">Close</button>
        </div>
        <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
          Generate with your signed-in Gizmo server. Available models depend on your server and account.
        </p>
        {!review && !busy && (
          <form onSubmit={reviewDraft} className="space-y-3">
            <label className="block text-[13px]">Media type
              <select value={kind} onChange={(e) => setKind(e.target.value)}
                className="mt-1 block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }}>
                <option value="image">Image</option><option value="video">Video</option><option value="music">Music</option>
              </select>
            </label>
            <label className="block text-[13px]">Prompt
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} required
                placeholder="Describe what you want to create"
                className="mt-1 block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }} />
            </label>
            {kind === "video" && <label className="block text-[13px]">Video length in seconds
              <input type="number" min="1" max="120" value={videoSeconds} onChange={(e) => setVideoSeconds(e.target.value)}
                className="mt-1 block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }} />
            </label>}
            <button type="submit" disabled={!prompt.trim()} className="gizmo-btn accent-bg rounded-lg px-4 py-2 text-[13px]">
              Review settings
            </button>
          </form>
        )}
        {review && !busy && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Review generation settings</h3>
            {review.questions.filter((q) => visibleMediaQuestion(q, values)).map((q) => (
              <label key={q.id} className="block text-[13px]">
                {q.question || q.id}
                {q.type === "single" ? (
                  <>
                    <select value={String(values[q.id] ?? "")} onChange={(e) => {
                      const option = q.options?.find((item) => String(item.value) === e.target.value);
                      setValues((current) => {
                        const next = { ...current, [q.id]: option?.value ?? e.target.value };
                        if (q.id === "video_backend") {
                          const modelQuestion = review.questions.find((item) => item.id === "model_id");
                          const available = modelQuestion?.options?.filter((item) => visibleMediaQuestion(item, next)) || [];
                          if (!available.some((item) => String(item.value) === String(next.model_id) && !item.disabled)) {
                            const firstReady = available.find((item) => !item.disabled);
                            if (firstReady) next.model_id = firstReady.value;
                          }
                        }
                        return next;
                      });
                    }} className="mt-1 block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }}>
                      {(q.options || []).filter((option) => visible(option, values)).map((option) => (
                        <option key={String(option.value)} value={String(option.value)} disabled={option.disabled}>
                          {option.label}{option.disabled ? " · unavailable" : ""}
                        </option>
                      ))}
                    </select>
                    {q.allow_custom && <input aria-label={`Custom ${q.question || q.id}`} value={values[q.id] ?? ""}
                      onChange={(e) => setQuestionValue(q.id, typeof q.value === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value)}
                      placeholder="Or enter a custom value" className="mt-1 block w-full rounded-lg border bg-transparent p-2"
                      style={{ borderColor: "var(--border-subtle)" }} />}
                  </>
                ) : q.type === "bool" ? (
                  <input type="checkbox" checked={Boolean(values[q.id])}
                    onChange={(e) => setQuestionValue(q.id, e.target.checked)} className="ml-2" />
                ) : q.type === "textarea" ? (
                  <textarea rows={3} value={values[q.id] ?? ""} onChange={(e) => setQuestionValue(q.id, e.target.value)}
                    className="mt-1 block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }} />
                ) : q.type === "elements" ? (
                  <div className="mt-1 grid max-h-40 gap-1 overflow-y-auto rounded-lg border p-2" style={{ borderColor: "var(--border-subtle)" }}>
                    {(q.options || []).map((option) => {
                      const selected = Array.isArray(values[q.id]) && values[q.id].includes(option.value);
                      return <label key={option.value} className="flex items-center gap-2 text-[12px]">
                        <input type="checkbox" checked={selected} onChange={(event) => {
                          const current = new Set(Array.isArray(values[q.id]) ? values[q.id] : []);
                          if (event.target.checked) current.add(option.value); else current.delete(option.value);
                          setQuestionValue(q.id, [...current]);
                        }} />
                        <span>{option.label}{option.description ? ` · ${option.description}` : ""}</span>
                      </label>;
                    })}
                    {!q.options?.length && <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>No Elements are available.</span>}
                  </div>
                ) : q.type === "brief_sources" ? (
                  <div className="mt-1 space-y-2 rounded-lg border p-2" style={{ borderColor: "var(--border-subtle)" }}>
                    <textarea rows={3} value={values[q.id]?.text || ""} placeholder={q.placeholder || "Teaching brief"}
                      onChange={(e) => setQuestionValue(q.id, { ...(values[q.id] || {}), text: e.target.value })}
                      className="block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }} />
                    <textarea rows={2} value={values[q.id]?.notes || ""} placeholder="Optional teaching notes"
                      onChange={(e) => setQuestionValue(q.id, { ...(values[q.id] || {}), notes: e.target.value })}
                      className="block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }} />
                    <input type="file" multiple accept="image/*,application/pdf,text/plain" onChange={(e) => addQuestionFiles(q, e.target.files)} />
                    {(values[q.id]?.uploads || []).length > 0 && <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {(values[q.id].uploads || []).length} source {(values[q.id].uploads || []).length === 1 ? "file" : "files"} attached
                    </span>}
                    {q.elements?.length > 0 && <div className="grid max-h-28 gap-1 overflow-y-auto">
                      {q.elements.map((option) => <label key={option.value} className="flex items-center gap-2 text-[12px]">
                        <input type="checkbox" checked={(values[q.id]?.selected_element_ids || []).includes(option.value)} onChange={(event) => {
                          const selected = new Set(values[q.id]?.selected_element_ids || []);
                          if (event.target.checked) selected.add(option.value); else selected.delete(option.value);
                          setQuestionValue(q.id, { ...(values[q.id] || {}), selected_element_ids: [...selected] });
                        }} />{option.label}
                      </label>)}
                    </div>}
                  </div>
                ) : q.type === "file" ? (
                  <div className="mt-1 space-y-1">
                    <input type="file" accept={q.accept || "*/*"} multiple={Boolean(q.multiple)}
                      onChange={(e) => addQuestionFiles(q, e.target.files)} />
                    {(q.has_existing || q.existing_count > 0) && <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {q.existing_count ? `${q.existing_count} existing ${Number(q.existing_count) === 1 ? "file" : "files"} will be kept unless replaced.` : "An existing file is already attached."}
                    </span>}
                    {(Array.isArray(values[q.id]) ? values[q.id].length : Boolean(values[q.id])) > 0 && <span className="block text-[11px] text-emerald-400">
                      {Array.isArray(values[q.id]) && values[q.id].length > 1 ? "Files selected." : "File selected."}
                    </span>}
                  </div>
                ) : (
                  <input value={typeof values[q.id] === "string" || typeof values[q.id] === "number" ? values[q.id] : ""}
                    onChange={(e) => setQuestionValue(q.id, e.target.value)}
                    className="mt-1 block w-full rounded-lg border bg-transparent p-2" style={{ borderColor: "var(--border-subtle)" }} />
                )}
                {q.id === "model_id" && modelUnavailable && <span className="text-amber-400">Choose an available model.</span>}
                {q.note && <span className="mt-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>{q.note}</span>}
              </label>
            ))}
            <div className="flex gap-2">
              <button type="button" onClick={() => setReview(null)} className="gizmo-btn rounded-lg border px-3 py-2">Back</button>
              <button type="button" disabled={Boolean(modelUnavailable) || !String(values.prompt || "").trim()}
                onClick={run} className="gizmo-btn accent-bg rounded-lg px-4 py-2">Generate</button>
            </div>
          </div>
        )}
        {busy && progress && (
          <div role="status" className="flex items-center justify-between gap-2 text-[13px]">
            <span>{progress.status} · {progress.current_step || progress.message || "Generating"}</span>
            <button type="button" onClick={() => request.current && window.gizmo.cancelMedia(request.current)}
              className="gizmo-btn rounded-lg border px-3 py-1">Stop</button>
          </div>
        )}
        {error && <p role="alert" className="text-[13px] text-rose-400">{error}</p>}
        <MediaOutputs outputs={outputs} />
      </div>
    </div>
  );
}
