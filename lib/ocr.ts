import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Ollama } from "ollama";

const exec = promisify(execFile);

const OCR_MODEL = process.env.OLLAMA_OCR_MODEL ?? "deepseek-ocr";
const client = new Ollama({ host: process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434" });

async function renderPages(pdfPath: string, dir: string): Promise<string[]> {
  await exec("pdftoppm", ["-png", "-scale-to-x", "1600", "-scale-to-y", "-1", pdfPath, path.join(dir, "p")]);
  const files = (await fs.readdir(dir))
    .filter((f) => f.startsWith("p-") && f.endsWith(".png"))
    .sort();
  return files.map((f) => path.join(dir, f));
}

async function ocrImage(imagePath: string): Promise<string> {
  const buf = await fs.readFile(imagePath);
  const b64 = buf.toString("base64");
  const res = await client.chat({
    model: OCR_MODEL,
    options: { temperature: 0 },
    messages: [
      { role: "user", content: "<image>\nFree OCR.", images: [b64] },
    ],
  });
  return res.message.content;
}

export type OcrEvents = {
  onRenderStart?: () => void;
  onRenderDone?: (totalPages: number) => void;
  onPageStart?: (page: number, total: number) => void;
  onPageDone?: (page: number, total: number, chars: number) => void;
  onPageError?: (page: number, error: Error) => void;
};

export async function pdfOcrToText(buffer: Buffer, events: OcrEvents = {}): Promise<string> {
  const dir = path.join(os.tmpdir(), `kl-ocr-${crypto.randomUUID()}`);
  await fs.mkdir(dir, { recursive: true });
  const pdfPath = path.join(dir, "in.pdf");
  await fs.writeFile(pdfPath, buffer);
  try {
    events.onRenderStart?.();
    const pages = await renderPages(pdfPath, dir);
    events.onRenderDone?.(pages.length);
    const out: string[] = [];
    for (let i = 0; i < pages.length; i++) {
      const pageNum = i + 1;
      events.onPageStart?.(pageNum, pages.length);
      try {
        const text = await ocrImage(pages[i]);
        out.push(`\n\n=== Page ${pageNum} ===\n${text}`);
        events.onPageDone?.(pageNum, pages.length, text.length);
      } catch (err) {
        events.onPageError?.(pageNum, err as Error);
      }
    }
    return out.join("\n");
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
