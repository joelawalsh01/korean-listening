import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { romanize, classifyCategory, hasHangul } from "@/lib/romanize";
import { z } from "zod";

const Body = z.object({
  sourcePdf: z.string().optional(),
  pairs: z
    .array(
      z.object({
        hangul: z.string().min(1),
        english: z.string().min(1),
      })
    )
    .min(1),
});

export async function POST(req: Request) {
  const json = await req.json();
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { sourcePdf, pairs } = parsed.data;

  const stmt = db().prepare(
    `INSERT INTO phrases (hangul, english, romanization, category, source_pdf, created_at)
     VALUES (@hangul, @english, @romanization, @category, @source_pdf, @created_at)
     ON CONFLICT(hangul) DO UPDATE SET
       english = excluded.english,
       romanization = excluded.romanization,
       category = excluded.category,
       source_pdf = COALESCE(excluded.source_pdf, source_pdf)`
  );

  const now = Date.now();
  let inserted = 0;
  const tx = db().transaction(() => {
    for (const p of pairs) {
      const hangul = p.hangul.trim().normalize("NFC");
      const english = p.english.trim();
      if (!hasHangul(hangul) || !english) continue;
      stmt.run({
        hangul,
        english,
        romanization: romanize(hangul),
        category: classifyCategory(hangul),
        source_pdf: sourcePdf ?? null,
        created_at: now,
      });
      inserted++;
    }
  });
  tx();

  return NextResponse.json({ inserted });
}
