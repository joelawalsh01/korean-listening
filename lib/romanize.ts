import { romanize as romanizeRR } from "romaja";

export function romanize(hangul: string): string {
  return romanizeRR(hangul, { method: "RR" });
}

const HANGUL_SYLLABLE = /[가-힣]/;
export function hasHangul(s: string): boolean {
  return HANGUL_SYLLABLE.test(s);
}

const SENTENCE_END = /[.!?。！？]\s*$/;
// Common sentence-final verb endings (informal + polite forms).
const SENTENCE_VERB_END = /(다|요|까|니다|네요|어요|아요|에요|예요|군요|는데요)[\s.!?]*$/;

export function classifyCategory(hangul: string): "word" | "phrase" | "sentence" {
  const trimmed = hangul.trim();
  if (!/\s/.test(trimmed)) return "word";
  if (SENTENCE_END.test(trimmed) || SENTENCE_VERB_END.test(trimmed)) return "sentence";
  return "phrase";
}
