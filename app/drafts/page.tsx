"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Pencil, Trash2, FileText, FolderClock, Loader2 } from "lucide-react";

type Draft = {
  id: number;
  sourcePdf: string;
  extractedVia: "pdftotext" | "ocr";
  pairCount: number;
  createdAt: number;
  updatedAt: number;
};

export default function DraftsPage() {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const res = await fetch("/api/drafts");
    const json = await res.json();
    setDrafts(json.drafts);
  }

  useEffect(() => {
    refresh();
  }, []);

  async function onDiscard(id: number) {
    if (!confirm("Discard this draft? The extracted pairs will be lost.")) return;
    setBusy(true);
    await fetch(`/api/drafts/${id}`, { method: "DELETE" }).catch(() => {});
    await refresh();
    setBusy(false);
  }

  return (
    <main className="mx-auto max-w-3xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="inline-flex items-center gap-2 text-2xl font-semibold">
          <FolderClock className="h-6 w-6" /> Drafts
        </h1>
        <div className="flex items-center gap-4 text-sm">
          <Link href="/upload" className="text-blue-300 hover:underline">
            New upload
          </Link>
          <Link href="/" className="text-blue-300 hover:underline">
            ← Practice
          </Link>
        </div>
      </header>

      {drafts === null && (
        <div className="flex items-center gap-2 text-sm text-gray-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      )}

      {drafts !== null && drafts.length === 0 && (
        <p className="rounded-lg border border-gray-700 bg-gray-900/40 p-6 text-center text-gray-400">
          No drafts. Extracted PDFs auto-save here until you commit or discard them.
        </p>
      )}

      {drafts && drafts.length > 0 && (
        <ul className="space-y-2">
          {drafts.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-700 bg-gray-900/40 p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <FileText className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="truncate">{d.sourcePdf}</span>
                  <span className="rounded bg-gray-800 px-1.5 py-0.5 text-[10px] uppercase text-gray-400">
                    {d.extractedVia}
                  </span>
                </div>
                <div className="mt-1 text-xs text-gray-400">
                  {d.pairCount} pair{d.pairCount === 1 ? "" : "s"} · saved {formatRelative(d.updatedAt)}
                </div>
              </div>
              <div className="flex gap-2">
                <Link
                  href={`/upload?draft=${d.id}`}
                  className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-sm hover:bg-blue-500"
                >
                  <Pencil className="h-4 w-4" /> Resume
                </Link>
                <button
                  onClick={() => onDiscard(d.id)}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded border border-gray-700 px-3 py-1.5 text-sm text-gray-300 hover:bg-red-900/50 hover:text-red-200 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" /> Discard
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  const m = Math.round(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
