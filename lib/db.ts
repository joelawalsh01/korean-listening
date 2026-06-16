import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";

const DATA_DIR = path.join(process.cwd(), "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const dbPath = path.join(DATA_DIR, "app.db");

declare global {
  // eslint-disable-next-line no-var
  var __db: Database.Database | undefined;
}

function open(): Database.Database {
  const d = new Database(dbPath);
  d.pragma("journal_mode = WAL");
  d.pragma("foreign_keys = ON");
  d.exec(`
    CREATE TABLE IF NOT EXISTS phrases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hangul TEXT UNIQUE NOT NULL,
      english TEXT NOT NULL,
      romanization TEXT NOT NULL,
      category TEXT NOT NULL,
      source_pdf TEXT,
      created_at INTEGER NOT NULL,
      times_seen INTEGER NOT NULL DEFAULT 0,
      times_correct INTEGER NOT NULL DEFAULT 0,
      last_seen_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_phrases_source ON phrases(source_pdf);
    CREATE INDEX IF NOT EXISTS idx_phrases_category ON phrases(category);

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phrase_id INTEGER NOT NULL REFERENCES phrases(id) ON DELETE CASCADE,
      user_answer TEXT NOT NULL,
      hint_level INTEGER NOT NULL,
      correct INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_attempts_phrase ON attempts(phrase_id);

    CREATE TABLE IF NOT EXISTS drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_pdf TEXT NOT NULL,
      extracted_via TEXT NOT NULL,
      pairs_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ocr_cache (
      hash TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      source_pdf TEXT,
      created_at INTEGER NOT NULL
    );
  `);
  return d;
}

export function db(): Database.Database {
  if (!globalThis.__db) globalThis.__db = open();
  return globalThis.__db;
}

export type PhraseRow = {
  id: number;
  hangul: string;
  english: string;
  romanization: string;
  category: "word" | "phrase" | "sentence";
  source_pdf: string | null;
  created_at: number;
  times_seen: number;
  times_correct: number;
  last_seen_at: number | null;
};

export type DraftRow = {
  id: number;
  source_pdf: string;
  extracted_via: "pdftotext" | "ocr";
  pairs_json: string;
  created_at: number;
  updated_at: number;
};
