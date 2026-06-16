import { NextResponse } from "next/server";
import { z } from "zod";
import { db, type DraftRow } from "@/lib/db";

const PatchBody = z.object({
  pairs: z.array(z.object({ hangul: z.string(), english: z.string() })),
});

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  const row = db()
    .prepare(`SELECT id, source_pdf, extracted_via, pairs_json, created_at, updated_at FROM drafts WHERE id = ?`)
    .get(id) as DraftRow | undefined;
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({
    id: row.id,
    sourcePdf: row.source_pdf,
    extractedVia: row.extracted_via,
    pairs: JSON.parse(row.pairs_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  const parsed = PatchBody.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const info = db()
    .prepare(`UPDATE drafts SET pairs_json = ?, updated_at = ? WHERE id = ?`)
    .run(JSON.stringify(parsed.data.pairs), Date.now(), id);
  if (info.changes === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  const info = db().prepare(`DELETE FROM drafts WHERE id = ?`).run(id);
  if (info.changes === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
