import { NextResponse } from "next/server";
import { z } from "zod";
import { db, type PhraseRow } from "@/lib/db";
import { evaluateAnswer, themeHint, partialHint } from "@/lib/ollama";

const Body = z.object({
  phraseId: z.number().int().positive(),
  userAnswer: z.string().min(1),
  hintLevel: z.number().int().min(0).max(4),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { phraseId, userAnswer, hintLevel } = parsed.data;

  const row = db()
    .prepare(`SELECT id, hangul, english, romanization FROM phrases WHERE id = ?`)
    .get(phraseId) as Pick<PhraseRow, "id" | "hangul" | "english" | "romanization"> | undefined;
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const evalResult = await evaluateAnswer(row.hangul, row.english, userAnswer);

  db()
    .prepare(
      `INSERT INTO attempts (phrase_id, user_answer, hint_level, correct, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(phraseId, userAnswer, hintLevel, evalResult.correct ? 1 : 0, Date.now());

  if (evalResult.correct) {
    db().prepare(`UPDATE phrases SET times_correct = times_correct + 1 WHERE id = ?`).run(phraseId);
    return NextResponse.json({
      correct: true,
      reveal: {
        hangul: row.hangul,
        english: row.english,
        romanization: row.romanization,
      },
    });
  }

  const nextLevel = hintLevel + 1;
  let hint: { kind: string; text: string } | null = null;

  if (nextLevel === 1) {
    hint = { kind: "theme", text: await themeHint(row.hangul, row.english) };
  } else if (nextLevel === 2) {
    hint = { kind: "partial", text: await partialHint(row.english) };
  } else if (nextLevel === 3) {
    hint = { kind: "romanization", text: row.romanization };
  } else {
    // Give-up reveal
    return NextResponse.json({
      correct: false,
      gaveUp: true,
      reveal: {
        hangul: row.hangul,
        english: row.english,
        romanization: row.romanization,
      },
    });
  }

  return NextResponse.json({
    correct: false,
    nextHintLevel: nextLevel,
    hint,
  });
}
