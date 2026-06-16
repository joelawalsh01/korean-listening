import { NextResponse } from "next/server";
import { db, type PhraseRow } from "@/lib/db";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  const row = db()
    .prepare(`SELECT hangul, english, romanization FROM phrases WHERE id = ?`)
    .get(id) as Pick<PhraseRow, "hangul" | "english" | "romanization"> | undefined;
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(row);
}
