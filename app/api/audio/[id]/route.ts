import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import { db, type PhraseRow } from "@/lib/db";
import { audioPathFor } from "@/lib/tts";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });

  const row = db().prepare(`SELECT hangul FROM phrases WHERE id = ?`).get(id) as Pick<PhraseRow, "hangul"> | undefined;
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const wavPath = await audioPathFor(row.hangul);
  const buf = await fs.readFile(wavPath);
  // Convert Node Buffer -> Uint8Array slice the Response constructor accepts.
  const body = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "audio/wav",
      "Cache-Control": "private, max-age=86400",
    },
  });
}
