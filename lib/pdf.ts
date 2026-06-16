import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const exec = promisify(execFile);

const HANGUL = /[가-힣]/g;

function hangulDensity(text: string): number {
  const total = text.length || 1;
  const matches = text.match(HANGUL);
  return (matches?.length ?? 0) / total;
}

async function pdftotext(file: string, layout: boolean): Promise<string> {
  const args = layout ? ["-layout", file, "-"] : [file, "-"];
  const { stdout } = await exec("pdftotext", args, { maxBuffer: 50 * 1024 * 1024 });
  return stdout;
}

export type ExtractedText = {
  text: string;
  source: "pdftotext" | "ocr";
};

export async function pdfToText(buffer: Buffer): Promise<ExtractedText> {
  const tmp = path.join(os.tmpdir(), `kl-${crypto.randomUUID()}.pdf`);
  await fs.writeFile(tmp, buffer);
  try {
    const [a, b] = await Promise.all([pdftotext(tmp, true), pdftotext(tmp, false)]);
    const best = hangulDensity(a) >= hangulDensity(b) ? a : b;
    return { text: best, source: "pdftotext" };
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

export function looksEmpty(text: string): boolean {
  // Treat as empty if there's basically no real content — applies to image-only PDFs.
  return text.replace(/\s/g, "").length < 20;
}

export function chunkText(text: string, chunkSize = 3000, overlap = 200): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const end = Math.min(i + chunkSize, text.length);
    out.push(text.slice(i, end));
    if (end === text.length) break;
    i = end - overlap;
  }
  return out;
}
