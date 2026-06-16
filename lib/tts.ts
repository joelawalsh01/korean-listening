import { execFile } from "node:child_process";
import { promisify } from "node:util";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const exec = promisify(execFile);

const AUDIO_DIR = path.join(process.cwd(), "data", "audio");
const VOICE = "Yuna";

let voiceChecked = false;
async function ensureVoice(): Promise<void> {
  if (voiceChecked) return;
  const { stdout } = await exec("say", ["-v", "?"]);
  if (!stdout.includes(VOICE)) {
    throw new Error(`macOS voice "${VOICE}" not found. Install a Korean voice in System Settings → Accessibility → Spoken Content.`);
  }
  voiceChecked = true;
}

function hash(s: string): string {
  return crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);
}

export async function audioPathFor(hangul: string): Promise<string> {
  await fs.mkdir(AUDIO_DIR, { recursive: true });
  await ensureVoice();
  const id = hash(hangul);
  const wav = path.join(AUDIO_DIR, `${id}.wav`);
  try {
    await fs.access(wav);
    return wav;
  } catch {
    // not cached yet
  }
  const aiff = path.join(AUDIO_DIR, `${id}.aiff`);
  await exec("say", ["-v", VOICE, "-o", aiff, hangul]);
  await exec("afconvert", [aiff, wav, "-d", "LEI16@22050", "-f", "WAVE"]);
  await fs.unlink(aiff).catch(() => {});
  return wav;
}
