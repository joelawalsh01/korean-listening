"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Play, Send, Flag, RotateCw, Copy, Check, Loader2, Upload, FolderClock } from "lucide-react";

type SourceRow = { source: string; count: number };
type Hint = { kind: "theme" | "partial" | "romanization"; text: string };
type Reveal = { hangul: string; english: string; romanization: string };

type Phase = "setup" | "listening" | "revealed" | "empty";

const CATEGORIES = ["word", "phrase", "sentence"] as const;

export default function Page() {
  const [phase, setPhase] = useState<Phase>("setup");
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [draftCount, setDraftCount] = useState(0);
  const [chosenSources, setChosenSources] = useState<Set<string>>(new Set());
  const [chosenCategories, setChosenCategories] = useState<Set<string>>(new Set(CATEGORIES));

  const [phraseId, setPhraseId] = useState<number | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [hintLevel, setHintLevel] = useState(0);
  const [hints, setHints] = useState<Hint[]>([]);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [gaveUp, setGaveUp] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    refreshSources();
    fetch("/api/drafts")
      .then((r) => r.json())
      .then((j) => setDraftCount(j.drafts?.length ?? 0))
      .catch(() => {});
  }, []);

  async function refreshSources() {
    const res = await fetch("/api/sources");
    const json = await res.json();
    setSources(json.sources);
    setTotal(json.total);
    setChosenSources(new Set(json.sources.map((s: SourceRow) => s.source)));
    if (json.total === 0) setPhase("empty");
  }

  async function startNext() {
    setHintLevel(0);
    setHints([]);
    setReveal(null);
    setGaveUp(false);
    setAnswer("");
    setAudioUrl(null);
    setPhraseId(null);

    const params = new URLSearchParams();
    if (chosenSources.size > 0 && chosenSources.size < sources.length) {
      params.set("sources", Array.from(chosenSources).join(","));
    }
    if (chosenCategories.size > 0 && chosenCategories.size < CATEGORIES.length) {
      params.set("categories", Array.from(chosenCategories).join(","));
    }
    const res = await fetch(`/api/phrases/random?${params.toString()}`);
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      alert(json.error ?? "No phrases available with those filters.");
      return;
    }
    const json = await res.json();
    setPhraseId(json.id);
    setAudioUrl(`${json.audioUrl}?t=${Date.now()}`);
    setPhase("listening");
    setTimeout(() => {
      audioRef.current?.play().catch(() => {});
      inputRef.current?.focus();
    }, 100);
  }

  async function submit() {
    if (!phraseId || !answer.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phraseId, userAnswer: answer.trim(), hintLevel }),
      });
      const json = await res.json();
      if (json.correct) {
        setReveal(json.reveal);
        setPhase("revealed");
      } else if (json.gaveUp) {
        setReveal(json.reveal);
        setGaveUp(true);
        setPhase("revealed");
      } else {
        setHintLevel(json.nextHintLevel);
        setHints((prev) => [...prev, json.hint]);
        setAnswer("");
        inputRef.current?.focus();
      }
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function giveUp() {
    if (!phraseId) return;
    const res = await fetch("/api/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phraseId, userAnswer: "(gave up)", hintLevel: 4 }),
    });
    const json = await res.json();
    setReveal(json.reveal);
    setGaveUp(true);
    setPhase("revealed");
  }

  function replay() {
    audioRef.current?.play().catch(() => {});
  }

  function toggle(set: Set<string>, key: string, setter: (s: Set<string>) => void) {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setter(next);
  }

  return (
    <main className="mx-auto max-w-3xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Korean listening</h1>
        <div className="flex items-center gap-4 text-sm">
          {draftCount > 0 && (
            <Link href="/drafts" className="inline-flex items-center gap-1 text-amber-300 hover:underline">
              <FolderClock className="h-4 w-4" />
              {draftCount} draft{draftCount === 1 ? "" : "s"}
            </Link>
          )}
          <Link href="/upload" className="inline-flex items-center gap-1 text-blue-300 hover:underline">
            <Upload className="h-4 w-4" /> Upload notes
          </Link>
        </div>
      </header>

      {phase === "empty" && (
        <div className="rounded-lg border border-gray-700 bg-gray-900/40 p-6 text-center">
          <p className="mb-3 text-gray-300">No phrases yet. Upload a PDF of class notes to get started.</p>
          <Link href="/upload" className="inline-flex items-center gap-2 rounded bg-blue-600 px-3 py-1.5 text-sm hover:bg-blue-500">
            <Upload className="h-4 w-4" /> Upload notes
          </Link>
        </div>
      )}

      {phase === "setup" && total > 0 && (
        <section className="rounded-lg border border-gray-700 bg-gray-900/40 p-5">
          <h2 className="mb-3 text-lg font-medium">Start a session</h2>
          <div className="mb-4">
            <div className="mb-1 text-xs uppercase text-gray-400">Sources ({sources.length})</div>
            <div className="flex flex-wrap gap-2">
              {sources.map((s) => (
                <label key={s.source} className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-gray-700 bg-gray-800 px-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    checked={chosenSources.has(s.source)}
                    onChange={() => toggle(chosenSources, s.source, setChosenSources)}
                  />
                  {s.source} <span className="text-gray-500">({s.count})</span>
                </label>
              ))}
            </div>
          </div>
          <div className="mb-5">
            <div className="mb-1 text-xs uppercase text-gray-400">Length</div>
            <div className="flex gap-2">
              {CATEGORIES.map((c) => (
                <label key={c} className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-gray-700 bg-gray-800 px-2 py-1 text-sm capitalize">
                  <input
                    type="checkbox"
                    checked={chosenCategories.has(c)}
                    onChange={() => toggle(chosenCategories, c, setChosenCategories)}
                  />
                  {c}
                </label>
              ))}
            </div>
          </div>
          <button
            onClick={startNext}
            disabled={chosenSources.size === 0 || chosenCategories.size === 0}
            className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium hover:bg-blue-500 disabled:bg-gray-700"
          >
            <Play className="h-4 w-4" /> Start
          </button>
          <p className="mt-3 text-xs text-gray-500">{total} phrases in pool. Missed phrases come up more often.</p>
        </section>
      )}

      {(phase === "listening" || phase === "revealed") && (
        <section className="rounded-lg border border-gray-700 bg-gray-900/40 p-5">
          {audioUrl && <audio ref={audioRef} src={audioUrl} preload="auto" className="hidden" />}

          <div className="mb-4 flex items-center gap-3">
            <button
              onClick={replay}
              className="inline-flex items-center gap-2 rounded bg-gray-800 px-3 py-2 text-sm hover:bg-gray-700"
            >
              <Play className="h-4 w-4" /> Play again
            </button>
            <span className="text-xs text-gray-500">Audio only — type what you hear, in English.</span>
          </div>

          {phase === "listening" && (
            <>
              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submit();
                  }}
                  placeholder="Type the English meaning…"
                  className="flex-1 rounded border border-gray-700 bg-gray-950 px-3 py-2 outline-none focus:border-blue-500"
                />
                <button
                  onClick={submit}
                  disabled={!answer.trim() || submitting}
                  className="inline-flex items-center gap-2 rounded bg-blue-600 px-3 py-2 text-sm hover:bg-blue-500 disabled:bg-gray-700"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Check
                </button>
              </div>

              {hints.length > 0 && (
                <div className="mt-4 space-y-2">
                  {hints.map((h, i) => (
                    <HintCard key={i} hint={h} />
                  ))}
                </div>
              )}

              {hintLevel >= 3 && (
                <button
                  onClick={giveUp}
                  className="mt-4 inline-flex items-center gap-2 rounded border border-gray-700 px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-800"
                >
                  <Flag className="h-4 w-4" /> Give up — show answer
                </button>
              )}
            </>
          )}

          {phase === "revealed" && reveal && (
            <RevealCard reveal={reveal} gaveUp={gaveUp} onNext={startNext} />
          )}
        </section>
      )}
    </main>
  );
}

function HintCard({ hint }: { hint: Hint }) {
  const label = hint.kind === "theme" ? "Hint — theme" : hint.kind === "partial" ? "Hint — partial meaning" : "Hint — pronunciation";
  return (
    <div className="rounded border border-amber-700/50 bg-amber-900/20 p-3">
      <div className="mb-1 text-xs uppercase tracking-wide text-amber-300">{label}</div>
      <div className={hint.kind === "romanization" ? "font-mono text-lg" : "text-base"}>{hint.text}</div>
    </div>
  );
}

function RevealCard({ reveal, gaveUp, onNext }: { reveal: Reveal; gaveUp: boolean; onNext: () => void }) {
  return (
    <div className="mt-2 space-y-3">
      <div className={`rounded-lg border p-4 ${gaveUp ? "border-gray-700 bg-gray-900/40" : "border-green-700/50 bg-green-900/20"}`}>
        <div className="mb-1 text-xs uppercase tracking-wide text-gray-400">
          {gaveUp ? "Answer" : "Correct!"}
        </div>
        <CopyRow label="Hangul" value={reveal.hangul} large korean />
        <CopyRow label="Romanization" value={reveal.romanization} mono />
        <CopyRow label="English" value={reveal.english} />
      </div>
      <button
        onClick={onNext}
        className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium hover:bg-blue-500"
      >
        <RotateCw className="h-4 w-4" /> Next phrase
      </button>
    </div>
  );
}

function CopyRow({ label, value, large, mono, korean }: { label: string; value: string; large?: boolean; mono?: boolean; korean?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {}
  }
  return (
    <div className="flex items-center justify-between gap-3 border-b border-gray-800 py-2 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] uppercase tracking-wider text-gray-500">{label}</div>
        <div
          className={[
            "select-all break-words",
            large ? "text-2xl" : "text-base",
            mono ? "font-mono" : "",
            korean ? "font-korean" : "",
          ].join(" ")}
        >
          {value}
        </div>
      </div>
      <button
        onClick={copy}
        className="shrink-0 rounded border border-gray-700 p-2 text-gray-300 hover:bg-gray-800"
        title={`Copy ${label.toLowerCase()}`}
      >
        {copied ? <Check className="h-4 w-4 text-green-400" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  );
}
