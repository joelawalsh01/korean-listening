"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Trash2, Upload, CheckCircle2, Loader2, AlertTriangle, Info, FolderClock, Save } from "lucide-react";

type Pair = { hangul: string; english: string };

type StreamEvent =
  | { type: "log"; level?: "info" | "warn" | "error"; message: string }
  | { type: "phase"; phase: string; label: string; total?: number }
  | { type: "progress"; phase: string; current: number; total: number; detail?: string }
  | { type: "done"; sourcePdf: string; extractedVia: "pdftotext" | "ocr"; pairs: Pair[]; draftId: number }
  | { type: "error"; message: string };

type LogEntry = { level: "info" | "warn" | "error"; message: string; ts: number };

type PhaseState = { phase: string; label: string; current: number; total: number; detail?: string } | null;

type SaveState = "idle" | "saving" | "saved" | "error";

export default function UploadPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialDraftId = searchParams.get("draft");

  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [sourcePdf, setSourcePdf] = useState<string>("");
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [committed, setCommitted] = useState<number | null>(null);
  const [extractedVia, setExtractedVia] = useState<"pdftotext" | "ocr" | null>(null);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [phaseState, setPhaseState] = useState<PhaseState>(null);
  const startedAtRef = useRef<number>(0);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextSave = useRef(true); // skip autosave for the first pairs assignment after load

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [logs.length]);

  // Load a draft if ?draft=<id> is in the URL.
  useEffect(() => {
    if (!initialDraftId) return;
    const id = Number(initialDraftId);
    if (!Number.isFinite(id)) return;
    skipNextSave.current = true;
    (async () => {
      const res = await fetch(`/api/drafts/${id}`);
      if (!res.ok) {
        setError(`Draft #${id} not found.`);
        return;
      }
      const json = await res.json();
      setDraftId(json.id);
      setSourcePdf(json.sourcePdf);
      setExtractedVia(json.extractedVia);
      setPairs(json.pairs);
    })();
  }, [initialDraftId]);

  // Debounced autosave whenever pairs change for an existing draft.
  useEffect(() => {
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    if (draftId === null) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState("saving");
    const id = draftId;
    const snapshot = pairs;
    saveTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/drafts/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pairs: snapshot }),
        });
        setSaveState(res.ok ? "saved" : "error");
      } catch {
        setSaveState("error");
      }
    }, 500);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [pairs, draftId]);

  function pushLog(message: string, level: LogEntry["level"] = "info") {
    setLogs((prev) => [...prev, { level, message, ts: Date.now() }]);
  }

  function handleEvent(ev: StreamEvent) {
    switch (ev.type) {
      case "log":
        pushLog(ev.message, ev.level ?? "info");
        break;
      case "phase":
        setPhaseState({ phase: ev.phase, label: ev.label, current: 0, total: ev.total ?? 0 });
        pushLog(`▶ ${ev.label}`);
        break;
      case "progress":
        setPhaseState((cur) =>
          cur && cur.phase === ev.phase
            ? { ...cur, current: ev.current, total: ev.total, detail: ev.detail ?? cur.detail }
            : { phase: ev.phase, label: ev.phase, current: ev.current, total: ev.total, detail: ev.detail }
        );
        break;
      case "done":
        setSourcePdf(ev.sourcePdf);
        skipNextSave.current = true;
        setPairs(ev.pairs);
        setExtractedVia(ev.extractedVia);
        setDraftId(ev.draftId);
        setSaveState("saved");
        setPhaseState(null);
        router.replace(`/upload?draft=${ev.draftId}`);
        break;
      case "error":
        setError(ev.message);
        pushLog(ev.message, "error");
        setPhaseState(null);
        break;
    }
  }

  async function onExtract() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setCommitted(null);
    setPairs([]);
    setSourcePdf("");
    setExtractedVia(null);
    setLogs([]);
    setPhaseState(null);
    startedAtRef.current = Date.now();

    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/pdf/upload", { method: "POST", body: fd });
      if (!res.ok || !res.body) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffered = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffered.indexOf("\n")) >= 0) {
          const line = buffered.slice(0, nl).trim();
          buffered = buffered.slice(nl + 1);
          if (!line) continue;
          try {
            handleEvent(JSON.parse(line));
          } catch {
            console.warn("bad event line:", line);
          }
        }
      }
      const tail = buffered.trim();
      if (tail) {
        try { handleEvent(JSON.parse(tail)); } catch { /* ignore */ }
      }
    } catch (e) {
      setError((e as Error).message);
      pushLog((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function onCommit() {
    setBusy(true);
    setError(null);
    try {
      // Cancel any pending autosave so the commit isn't racing with it.
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const res = await fetch("/api/phrases/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourcePdf, pairs }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(JSON.stringify(json.error) ?? "Commit failed");
      setCommitted(json.inserted);
      if (draftId !== null) {
        await fetch(`/api/drafts/${draftId}`, { method: "DELETE" }).catch(() => {});
        router.replace("/upload");
      }
      setPairs([]);
      setDraftId(null);
      setSaveState("idle");
      setFile(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onDiscardDraft() {
    if (draftId === null) return;
    if (!confirm("Discard this draft? The extracted pairs will be lost.")) return;
    await fetch(`/api/drafts/${draftId}`, { method: "DELETE" }).catch(() => {});
    setPairs([]);
    setDraftId(null);
    setSourcePdf("");
    setExtractedVia(null);
    setSaveState("idle");
    router.replace("/upload");
  }

  function updatePair(i: number, key: keyof Pair, val: string) {
    setPairs((cur) => cur.map((p, idx) => (idx === i ? { ...p, [key]: val } : p)));
  }
  function removePair(i: number) {
    setPairs((cur) => cur.filter((_, idx) => idx !== i));
  }

  return (
    <main className="mx-auto max-w-4xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Upload class notes</h1>
        <div className="flex items-center gap-4 text-sm">
          <Link href="/drafts" className="inline-flex items-center gap-1 text-blue-300 hover:underline">
            <FolderClock className="h-4 w-4" /> Drafts
          </Link>
          <Link href="/" className="text-blue-300 hover:underline">
            ← Practice
          </Link>
        </div>
      </header>

      <section className="rounded-lg border border-gray-700 bg-gray-900/40 p-4">
        <label className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept="application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            disabled={busy}
            className="text-sm file:mr-3 file:rounded file:border-0 file:bg-gray-800 file:px-3 file:py-1.5 file:text-sm file:text-gray-100"
          />
          <button
            onClick={onExtract}
            disabled={!file || busy}
            className="inline-flex items-center gap-2 rounded bg-blue-600 px-3 py-1.5 text-sm font-medium hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-gray-700"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {busy ? "Working…" : "Extract phrases"}
          </button>
          {sourcePdf && !busy && <span className="text-sm text-gray-400">from {sourcePdf}</span>}
        </label>
        <p className="mt-2 text-xs text-gray-500">
          Text PDFs: Gemma 3 27B extracts pairs (~30s/chunk).
          Image-only PDFs (scans, jsPDF exports): auto-falls back to deepseek-ocr per page (~25s/page), then Gemma.
        </p>
        {extractedVia === "ocr" && !busy && (
          <p className="mt-2 inline-flex items-center gap-1 text-xs text-amber-300">
            <Info className="h-3 w-3" /> Used OCR fallback — check the extracted pairs carefully.
          </p>
        )}
      </section>

      {(busy || logs.length > 0) && (
        <section className="mt-4 rounded-lg border border-gray-700 bg-gray-950/60 p-4">
          {phaseState && (
            <div className="mb-3">
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="font-medium text-gray-200">{phaseState.label}</span>
                {phaseState.total > 0 && (
                  <span className="text-xs text-gray-400">
                    {phaseState.current}/{phaseState.total}
                    {phaseState.detail ? ` — ${phaseState.detail}` : ""}
                  </span>
                )}
              </div>
              {phaseState.total > 0 ? (
                <div className="h-2 w-full overflow-hidden rounded bg-gray-800">
                  <div
                    className="h-full bg-blue-500 transition-all duration-200"
                    style={{ width: `${Math.min(100, (phaseState.current / phaseState.total) * 100)}%` }}
                  />
                </div>
              ) : (
                <div className="h-2 w-full overflow-hidden rounded bg-gray-800">
                  <div className="h-full w-1/3 animate-pulse bg-blue-500/70" />
                </div>
              )}
            </div>
          )}

          <div className="max-h-64 overflow-y-auto rounded border border-gray-800 bg-black/30 p-2 font-mono text-xs leading-relaxed">
            {logs.map((l, i) => (
              <div
                key={i}
                className={
                  l.level === "error"
                    ? "text-red-300"
                    : l.level === "warn"
                    ? "text-amber-300"
                    : "text-gray-300"
                }
              >
                <span className="mr-2 text-gray-600">
                  {((l.ts - startedAtRef.current) / 1000).toFixed(1).padStart(5, " ")}s
                </span>
                {l.message}
              </div>
            ))}
            <div ref={logEndRef} />
          </div>
        </section>
      )}

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded border border-red-700 bg-red-900/30 p-3 text-sm text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {committed !== null && (
        <div className="mt-4 flex items-center gap-2 rounded border border-green-700 bg-green-900/30 p-3 text-sm text-green-200">
          <CheckCircle2 className="h-4 w-4" />
          Saved {committed} phrases. <Link href="/" className="underline">Start practicing</Link>
        </div>
      )}

      {pairs.length > 0 && (
        <section className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-medium">Review ({pairs.length}) — edit or delete before saving</h2>
              {draftId !== null && (
                <div className="mt-1 flex items-center gap-3 text-xs text-gray-400">
                  <span>Draft #{draftId} · {sourcePdf}</span>
                  <SaveStatus state={saveState} />
                  <button onClick={onDiscardDraft} className="text-red-300 hover:underline">
                    Discard draft
                  </button>
                </div>
              )}
            </div>
            <button
              onClick={onCommit}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded bg-green-600 px-3 py-1.5 text-sm font-medium hover:bg-green-500 disabled:bg-gray-700"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Save to practice pool
            </button>
          </div>
          <div className="overflow-hidden rounded-lg border border-gray-700">
            <table className="w-full text-sm">
              <thead className="bg-gray-900 text-left text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-3 py-2 w-1/3">Hangul</th>
                  <th className="px-3 py-2">English</th>
                  <th className="px-3 py-2 w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800 bg-gray-900/30">
                {pairs.map((p, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5">
                      <input
                        value={p.hangul}
                        onChange={(e) => updatePair(i, "hangul", e.target.value)}
                        className="w-full rounded bg-transparent px-1 py-1 font-korean text-lg outline-none focus:bg-gray-800"
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        value={p.english}
                        onChange={(e) => updatePair(i, "english", e.target.value)}
                        className="w-full rounded bg-transparent px-1 py-1 outline-none focus:bg-gray-800"
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <button
                        onClick={() => removePair(i)}
                        className="rounded p-1 text-gray-400 hover:bg-red-900/50 hover:text-red-300"
                        title="Remove"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}

function SaveStatus({ state }: { state: SaveState }) {
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-gray-400">
        <Loader2 className="h-3 w-3 animate-spin" /> Saving…
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="inline-flex items-center gap-1 text-green-400">
        <Save className="h-3 w-3" /> Saved
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-red-300">
        <AlertTriangle className="h-3 w-3" /> Save failed
      </span>
    );
  }
  return null;
}
