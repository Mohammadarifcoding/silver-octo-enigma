// Reads settings from real environment variables first, then from .env.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const file = {};
if (existsSync(join(ROOT, '.env'))) {
  for (const raw of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const at = line.indexOf('=');
    file[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^["']|["']$/g, '');
  }
}

export function config(key, fallback = '') {
  return process.env[key] ?? file[key] ?? fallback;
}

/** Resolves a configured path relative to the project folder. */
export function projectPath(value) {
  return isAbsolute(value) ? value : join(ROOT, value);
}

export const DATA_DIR = dirname(projectPath(config('SQLITE_PATH', 'data/college.sqlite')));
export const UPLOAD_DIR = join(DATA_DIR, 'uploads', 'notices');

export const TOPICS = ['Admission', 'Examination & results', 'Certificates & documents', 'Suggestion', 'Complaint'];
export const CATEGORIES = { build: 'Build & make', power: 'Power & electrical', digital: 'Digital & electronics', process: 'Process & environment' };
export const NOTICE_CATEGORIES = { general: 'General', admission: 'Admission', exam: 'Exam', academic: 'Academic', event: 'Event' };
