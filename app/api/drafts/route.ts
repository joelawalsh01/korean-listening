import { NextResponse } from "next/server";
import { z } from "zod";
import { db, type DraftRow } from "@/lib/db";

const Body = z.object({
  sourcePdf: z.string().min(1),
  extractedVia: z.enum(["pdftotext", "ocr"]),
  pairs: z.array(z.object({ hangul: z.string().min(1), english: z.string().min(1) })).min(1),
});

export async function GET() {
  const rows = db()
    .prepare(`SELECT id, source_pdf, extracted_via, pairs_json, created_at, updated_at FROM drafts ORDER BY updated_at DESC`)
    .all() as DraftRow[];
  const drafts = rows.map((r) => ({
    id: r.id,
    sourcePdf: r.source_pdf,
    extractedVia: r.extracted_via,
    pairCount: safeCount(r.pairs_json),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
  return NextResponse.json({ drafts });
}

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { sourcePdf, extractedVia, pairs } = parsed.data;
  const now = Date.now();
  const info = db()
    .prepare(
      `INSERT INTO drafts (source_pdf, extracted_via, pairs_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(sourcePdf, extractedVia, JSON.stringify(pairs), now, now);
  return NextResponse.json({ id: Number(info.lastInsertRowid) }, { status: 201 });
}

function safeCount(json: string): number {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.length : 0;
  } catch {
    return 0;
  }
}
