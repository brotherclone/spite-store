import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The front matter of an editorial Markdown file: a block that opens the file with a `---` line,
 * holds `key: value` lines, and closes with another `---` line. Values are single-line strings;
 * one pair of matching surrounding quotes is stripped. `title` is required and `summary` is
 * optional; any other key is an error. Deliberately not YAML: no types, anchors or multi-line
 * forms, so there's nothing to be confused by.
 */
export interface FrontMatter {
  title: string;
  summary?: string;
}

export type Parsed = { data: FrontMatter; body: string } | { problems: string[] };

const KEYS = new Set(['title', 'summary']);

export function parseFrontMatter(text: string): Parsed {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    return { problems: ['must start with a front matter block ("---", key: value lines, "---")'] };
  }
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  if (end === -1) return { problems: ['the front matter block has no closing "---"'] };
  const problems: string[] = [];
  const values = new Map<string, string>();
  for (let i = 1; i < end; i++) {
    const line = lines[i]!;
    if (line.trim() === '') continue;
    const m = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!m) {
      problems.push(`line ${i + 1} isn't "key: value"`);
      continue;
    }
    const key = m[1]!;
    if (!KEYS.has(key)) {
      problems.push(`unknown key "${key}": only title and summary are allowed`);
      continue;
    }
    if (values.has(key)) {
      problems.push(`"${key}" is given twice`);
      continue;
    }
    values.set(key, unquote(m[2]!.trim()));
  }
  const title = values.get('title');
  if (title === undefined || title === '') problems.push('"title" is required');
  if (problems.length > 0) return { problems };
  const summary = values.get('summary');
  return {
    data: summary ? { title: title!, summary } : { title: title! },
    body: lines.slice(end + 1).join('\n'),
  };
}

function unquote(value: string): string {
  const q = value[0];
  return value.length >= 2 && (q === '"' || q === "'") && value.endsWith(q)
    ? value.slice(1, -1)
    : value;
}

export type Essay =
  { file: string; data: FrontMatter; body: string } | { file: string; problems: string[] };

/** The piece's `essay.md`, parsed, or null when it has none. */
export function readEssay(piecesDir: string, id: string): Essay | null {
  const file = join(piecesDir, id, 'essay.md');
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  return { file, ...parseFrontMatter(text) };
}
