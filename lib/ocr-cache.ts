import crypto from "node:crypto";
import { db } from "./db";

export function hashBuffer(buf: Buffer): string {
  return crypto.createHash("sha1").update(buf).digest("hex");
}

export function getCachedOcr(hash: string): string | null {
  const row = db().prepare(`SELECT text FROM ocr_cache WHERE hash = ?`).get(hash) as { text: string } | undefined;
  return row?.text ?? null;
}

export function saveCachedOcr(hash: string, text: string, sourcePdf: string | null) {
  db()
    .prepare(
      `INSERT INTO ocr_cache (hash, text, source_pdf, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(hash) DO UPDATE SET text = excluded.text, source_pdf = excluded.source_pdf`
    )
    .run(hash, text, sourcePdf, Date.now());
}
