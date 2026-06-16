import { pdfToText, chunkText, looksEmpty } from "@/lib/pdf";
import { pdfOcrToText } from "@/lib/ocr";
import { extractPhrases } from "@/lib/ollama";
import { hasHangul } from "@/lib/romanize";
import { hashBuffer, getCachedOcr, saveCachedOcr } from "@/lib/ocr-cache";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 600;

type Pair = { hangul: string; english: string };

type StreamEvent =
  | { type: "log"; level?: "info" | "warn" | "error"; message: string }
  | { type: "phase"; phase: string; label: string; total?: number }
  | { type: "progress"; phase: string; current: number; total: number; detail?: string }
  | { type: "done"; sourcePdf: string; extractedVia: "pdftotext" | "ocr"; pairs: Pair[]; draftId: number }
  | { type: "error"; message: string };

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return new Response(JSON.stringify({ error: "Missing file" }), { status: 400 });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const fileName = file.name;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (ev: StreamEvent) => {
        if (closed) return;
        controller.enqueue(encoder.encode(JSON.stringify(ev) + "\n"));
      };
      const startedAt = Date.now();
      const sinceStart = () => ((Date.now() - startedAt) / 1000).toFixed(1);

      try {
        send({ type: "log", message: `Loaded ${fileName} (${(buf.length / 1024).toFixed(0)} KB)` });

        // --- Step 1: try the text layer ---
        send({ type: "phase", phase: "text-extract", label: "Reading text layer" });
        let { text, source } = await pdfToText(buf);

        if (looksEmpty(text)) {
          const hash = hashBuffer(buf);
          const cached = getCachedOcr(hash);
          if (cached) {
            send({
              type: "log",
              message: `OCR cache hit (sha1 ${hash.slice(0, 8)}…) — skipping ${(buf.length / 1024 / 1024).toFixed(1)}MB of OCR work.`,
            });
            text = cached;
            source = "ocr";
          } else {
            send({ type: "log", level: "warn", message: "No text layer found — falling back to vision OCR." });

            // --- Step 2: OCR ---
            send({ type: "phase", phase: "ocr-render", label: "Rendering pages to images" });
            text = await pdfOcrToText(buf, {
              onRenderDone: (total) => {
                send({ type: "log", message: `Rendered ${total} page${total === 1 ? "" : "s"}.` });
                send({ type: "phase", phase: "ocr", label: "OCR (deepseek-ocr)", total });
                send({ type: "progress", phase: "ocr", current: 0, total });
              },
              onPageStart: (page, total) => {
                send({ type: "progress", phase: "ocr", current: page - 1, total, detail: `OCR page ${page}/${total}…` });
              },
              onPageDone: (page, total, chars) => {
                send({ type: "log", message: `Page ${page}/${total} OCR'd (${chars} chars) @ ${sinceStart()}s` });
                send({ type: "progress", phase: "ocr", current: page, total });
              },
              onPageError: (page, err) => {
                send({ type: "log", level: "warn", message: `Page ${page} OCR failed: ${err.message}` });
              },
            });
            source = "ocr";

            if (looksEmpty(text)) {
              send({ type: "error", message: "OCR produced no text." });
              return;
            }
            saveCachedOcr(hash, text, fileName);
            send({ type: "log", message: `Cached OCR text (sha1 ${hash.slice(0, 8)}…) — next upload of this PDF will skip OCR.` });
          }
        } else {
          send({ type: "log", message: `Text layer: ${text.length} chars extracted.` });
        }

        // --- Step 3: chunk + extract pairs with Gemma ---
        const chunks = chunkText(text);
        send({
          type: "phase",
          phase: "extract",
          label: `Extracting phrase pairs (Gemma 3 27B, ${chunks.length} chunk${chunks.length === 1 ? "" : "s"})`,
          total: chunks.length,
        });
        send({ type: "progress", phase: "extract", current: 0, total: chunks.length });

        const seen = new Set<string>();
        const pairs: Pair[] = [];
        for (let i = 0; i < chunks.length; i++) {
          send({
            type: "progress",
            phase: "extract",
            current: i,
            total: chunks.length,
            detail: `Chunk ${i + 1}/${chunks.length}…`,
          });
          try {
            const got = await extractPhrases(chunks[i]);
            let added = 0;
            for (const p of got) {
              const h = p.hangul.trim();
              const e = p.english.trim();
              if (!hasHangul(h) || !e) continue;
              const key = h.normalize("NFC");
              if (seen.has(key)) continue;
              seen.add(key);
              pairs.push({ hangul: h, english: e });
              added++;
            }
            send({
              type: "log",
              message: `Chunk ${i + 1}/${chunks.length}: +${added} new (total ${pairs.length}) @ ${sinceStart()}s`,
            });
          } catch (err) {
            send({
              type: "log",
              level: "warn",
              message: `Chunk ${i + 1} extraction failed: ${(err as Error).message}`,
            });
          }
          send({ type: "progress", phase: "extract", current: i + 1, total: chunks.length });
        }

        const now = Date.now();
        const info = db()
          .prepare(
            `INSERT INTO drafts (source_pdf, extracted_via, pairs_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(fileName, source, JSON.stringify(pairs), now, now);
        const draftId = Number(info.lastInsertRowid);
        send({
          type: "log",
          message: `Done in ${sinceStart()}s — ${pairs.length} unique pairs. Draft #${draftId} saved.`,
        });
        send({ type: "done", sourcePdf: fileName, extractedVia: source, pairs, draftId });
      } catch (err) {
        send({ type: "error", message: (err as Error).message });
      } finally {
        closed = true;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
