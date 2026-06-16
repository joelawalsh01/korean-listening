import { NextResponse } from "next/server";
import { db, type PhraseRow } from "@/lib/db";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sources = (url.searchParams.get("sources") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const categories = (url.searchParams.get("categories") ?? "word,phrase,sentence")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const where: string[] = [];
  const params: Record<string, unknown> = {};

  if (sources.length > 0) {
    const keys = sources.map((_, i) => `@s${i}`);
    sources.forEach((s, i) => (params[`s${i}`] = s));
    where.push(`source_pdf IN (${keys.join(",")})`);
  }
  if (categories.length > 0) {
    const keys = categories.map((_, i) => `@c${i}`);
    categories.forEach((c, i) => (params[`c${i}`] = c));
    where.push(`category IN (${keys.join(",")})`);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  // Weight toward phrases with more misses. Use (1 + misses) as weight,
  // pick with weighted random via -ln(rand)/weight ordering.
  const rows = db()
    .prepare(
      `SELECT id, hangul, times_seen, times_correct FROM phrases ${whereSql}`
    )
    .all(params) as Pick<PhraseRow, "id" | "hangul" | "times_seen" | "times_correct">[];

  if (rows.length === 0) {
    return NextResponse.json({ error: "No phrases match" }, { status: 404 });
  }

  let best: { id: number; score: number } | null = null;
  for (const r of rows) {
    const misses = Math.max(0, r.times_seen - r.times_correct);
    const weight = 1 + misses * 2;
    const score = -Math.log(Math.random() + 1e-9) / weight;
    if (!best || score < best.score) best = { id: r.id, score };
  }
  const id = best!.id;

  db()
    .prepare(`UPDATE phrases SET times_seen = times_seen + 1, last_seen_at = ? WHERE id = ?`)
    .run(Date.now(), id);

  return NextResponse.json({
    id,
    audioUrl: `/api/audio/${id}`,
  });
}
