import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const rows = db()
    .prepare(
      `SELECT source_pdf as source, COUNT(*) as count
       FROM phrases
       WHERE source_pdf IS NOT NULL
       GROUP BY source_pdf
       ORDER BY source_pdf`
    )
    .all() as { source: string; count: number }[];
  const total = db().prepare(`SELECT COUNT(*) as n FROM phrases`).get() as { n: number };
  return NextResponse.json({ sources: rows, total: total.n });
}
