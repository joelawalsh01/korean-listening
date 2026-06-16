import { Ollama } from "ollama";
import { z, type ZodType } from "zod";

const client = new Ollama({ host: process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434" });

export const MODELS = {
  extract: process.env.OLLAMA_EXTRACT_MODEL ?? "gemma3:27b",
  chat: process.env.OLLAMA_CHAT_MODEL ?? "aya:8b",
} as const;

type JsonOpts<T> = {
  model: string;
  system: string;
  user: string;
  schema: ZodType<T>;
  temperature?: number;
};

export async function chatJson<T>({ model, system, user, schema, temperature = 0.2 }: JsonOpts<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await client.chat({
        model,
        format: "json",
        options: { temperature },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      });
      const content = res.message.content.trim();
      const cleaned = stripCodeFence(content);
      const parsed = JSON.parse(cleaned);
      return schema.parse(parsed);
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Ollama JSON call failed after retry: ${(lastErr as Error)?.message ?? lastErr}`);
}

function stripCodeFence(s: string): string {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  return m ? m[1] : s;
}

// ---------- Schemas + helpers used by routes ----------

export const ExtractedPair = z.object({
  hangul: z.string().min(1),
  english: z.string().min(1),
});
export const ExtractedPairs = z.object({ pairs: z.array(ExtractedPair) });

export async function extractPhrases(text: string): Promise<{ hangul: string; english: string }[]> {
  const result = await chatJson({
    model: MODELS.extract,
    schema: ExtractedPairs,
    system:
      "You extract Korean vocabulary and example sentences from class notes. " +
      "Output strict JSON: {\"pairs\": [{\"hangul\": \"...\", \"english\": \"...\"}]}. " +
      "Include every Korean expression that has an English meaning given. " +
      "Skip headers, page numbers, lesson numbers, exercise instructions, and pure-English lines. " +
      "Do not invent translations. If no meaning is given for a Korean expression, omit it. " +
      "Trim whitespace. No commentary, only JSON.",
    user: text,
  });
  return result.pairs;
}

export const Evaluation = z.object({
  correct: z.boolean(),
  reason: z.string().optional(),
});

export async function evaluateAnswer(hangul: string, expectedEnglish: string, userAnswer: string): Promise<{ correct: boolean; reason?: string }> {
  return chatJson({
    model: MODELS.chat,
    schema: Evaluation,
    temperature: 0,
    system:
      "You judge whether a learner's English answer is a TRANSLATION of a Korean phrase. " +
      "Strict standard: the learner's answer must convey the literal core meaning of the Korean — the action, subject, object, polarity, and tense should all match the reference English. " +
      "Accept wording paraphrases that preserve literal meaning ('Hi' for 'Hello', 'I'd like to eat' for 'I want to eat'). " +
      "REJECT answers that share only context, culture, or function ('how are you' is NOT a translation of 'Did you eat?'; 'thank you' is NOT a translation of 'sorry'). " +
      "REJECT answers that invert meaning, change tense (past↔present), or swap subject/object. " +
      "Ignore minor typos in obviously-intended words. " +
      "Output strict JSON {\"correct\": boolean, \"reason\": string}. Be conservative — when in doubt, reject.",
    user: `Korean: ${hangul}\nReference English translation: ${expectedEnglish}\nLearner answer: ${userAnswer}\n\nIs the learner's answer a translation that conveys the same literal meaning as the reference?`,
  });
}

export const ThemeHint = z.object({ hint: z.string().min(1) });

export async function themeHint(hangul: string, english: string): Promise<string> {
  const out = await chatJson({
    model: MODELS.chat,
    schema: ThemeHint,
    temperature: 0.3,
    system:
      "Give a one-sentence topical hint (under 12 words) for a Korean phrase, in English. " +
      "Describe the theme or function (e.g., 'A common greeting', 'A request about food', 'Asking the time'). " +
      "Do NOT reveal the answer or any English content words from it. Output JSON {\"hint\": \"...\"}.",
    user: `Korean: ${hangul}\nMeaning (do not echo): ${english}`,
  });
  return out.hint;
}

export const PartialHint = z.object({ partial: z.string().min(1) });

export async function partialHint(english: string): Promise<string> {
  const out = await chatJson({
    model: MODELS.chat,
    schema: PartialHint,
    temperature: 0.2,
    system:
      "Rewrite the given English meaning, replacing the most informative content word(s) with '___'. " +
      "Keep the sentence grammatical. Replace 1-2 words for short phrases, up to 3 for longer ones. " +
      "Output JSON {\"partial\": \"...\"}.",
    user: english,
  });
  return out.partial;
}
