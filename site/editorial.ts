import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import MarkdownIt from 'markdown-it';
import { parseFrontMatter, readEssay, type FrontMatter } from './front-matter.js';
import { loadRelease, pieceTitle } from './release.js';
import { escapeHtml as e } from './src/escape.js';
import { renderShell, siteNav, type NavLink } from './src/page-shell.js';
import { formatDuration, trackPath } from './src/track-page.js';

/**
 * The site's editorial pages, checked and rendered at build time and by the dev server (never in
 * the browser): notes (`notes/<YYYY-MM-DD>-<slug>.md`) with an index and an Atom feed, piece
 * essays (`pieces/<id>/essay.md`) and static pages (`pages/<slug>.md`). `editorialSite` is the one
 * entry point the build and the dev server share.
 */

export interface EditorialDirs {
  notesDir: string;
  pagesDir: string;
  piecesDir: string;
}

export interface Problem {
  file: string;
  message: string;
}

export interface EditorialSite {
  /** Output path (e.g. `notes/hello/index.html`) to content, for every file that rendered. */
  files: Map<string, string>;
  /** Empty when everything is valid. The build fails on any; the dev server answers 500. */
  problems: Problem[];
  nav: NavLink[];
}

export const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Top-level paths the site already uses, which a static page can't take. */
export const RESERVED = ['notes', 'pieces', 'stems', 'styles', 'assets', 'create'];
const NOTE_FILE = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/;
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatProblems(problems: readonly Problem[]): string {
  return `editorial files are invalid:\n${problems.map((p) => `  ${p.file}: ${p.message}`).join('\n')}`;
}

// ---- Markdown ----

const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
md.disable('image');
/**
 * Only http, https, mailto and scheme-less (site-relative or fragment) links survive. markdown-it
 * doesn't make a link of a refused one, so its source shows as text.
 */
md.validateLink = (url) => {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim());
  return scheme === null || ['http', 'https', 'mailto'].includes(scheme[1]!.toLowerCase());
};
md.core.ruler.push('spite', (state) => {
  for (const token of state.tokens) {
    // The page's title is the only h1: a Markdown h1 becomes an h2, and h2s are section titles.
    if (token.type === 'heading_open' || token.type === 'heading_close') {
      const level = Math.max(2, Number(token.tag.slice(1)));
      token.tag = `h${level}`;
      if (token.type === 'heading_open' && level === 2) token.attrSet('class', 'ss-section-title');
    }
  }
});

/** Editorial Markdown as HTML: raw HTML stays text, and unsafe links are dropped. */
export function renderMarkdown(source: string): string {
  return md.render(source).trimEnd();
}

// ---- Reading and checking ----

interface Note extends FrontMatter {
  file: string;
  slug: string;
  date: string;
  body: string;
}

interface Page extends FrontMatter {
  file: string;
  slug: string;
  body: string;
}

/** The `.md` files in `dir`, sorted; none when the directory doesn't exist. */
function markdownFiles(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

function validDate(y: number, m: number, d: number): boolean {
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return m >= 1 && m <= 12 && d >= 1 && d <= days[m - 1]!;
}

/** `2026-12-01` as `1 December 2026`, the same on every machine. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function readNotes(dir: string, problems: Problem[]): Note[] {
  const notes: Note[] = [];
  for (const name of markdownFiles(dir)) {
    const file = join(dir, name);
    const m = NOTE_FILE.exec(name);
    if (!m) {
      problems.push({ file, message: 'a note is named YYYY-MM-DD-<slug>.md' });
      continue;
    }
    const [, y, mo, d, slug] = m as unknown as [string, string, string, string, string];
    let ok = true;
    if (!validDate(Number(y), Number(mo), Number(d))) {
      problems.push({ file, message: `its date ${y}-${mo}-${d} is invalid` });
      ok = false;
    }
    if (!SLUG.test(slug)) {
      problems.push({ file, message: `its slug "${slug}" isn't [a-z0-9][a-z0-9-]{0,63}` });
      ok = false;
    }
    const parsed = parseFrontMatter(readFileSync(file, 'utf8'));
    if ('problems' in parsed) {
      problems.push(...parsed.problems.map((message) => ({ file, message })));
      ok = false;
    }
    if (ok && 'data' in parsed) {
      notes.push({ file, slug, date: `${y}-${mo}-${d}`, body: parsed.body, ...parsed.data });
    }
  }
  // Two notes can't share a slug: report each clash once, naming every file, and render neither.
  const bySlug = new Map<string, Note[]>();
  for (const note of notes) bySlug.set(note.slug, [...(bySlug.get(note.slug) ?? []), note]);
  for (const [slug, group] of bySlug) {
    if (group.length > 1) {
      problems.push({
        file: group[0]!.file,
        message: `the slug "${slug}" is used by ${group.map((n) => n.file).join(' and ')}`,
      });
    }
  }
  return notes
    .filter((n) => bySlug.get(n.slug)!.length === 1)
    .sort((a, b) =>
      a.date !== b.date
        ? a.date < b.date
          ? 1
          : -1
        : a.slug < b.slug
          ? -1
          : a.slug > b.slug
            ? 1
            : 0,
    );
}

function readPages(dir: string, problems: Problem[]): Page[] {
  const pages: Page[] = [];
  for (const name of markdownFiles(dir)) {
    const file = join(dir, name);
    const slug = name.slice(0, -'.md'.length);
    let ok = true;
    if (RESERVED.includes(slug)) {
      problems.push({ file, message: `"${slug}" is reserved: the site already uses /${slug}/` });
      ok = false;
    } else if (!SLUG.test(slug)) {
      problems.push({ file, message: `its slug "${slug}" isn't [a-z0-9][a-z0-9-]{0,63}` });
      ok = false;
    }
    const parsed = parseFrontMatter(readFileSync(file, 'utf8'));
    if ('problems' in parsed) {
      problems.push(...parsed.problems.map((message) => ({ file, message })));
      ok = false;
    }
    if (ok && 'data' in parsed) pages.push({ file, slug, body: parsed.body, ...parsed.data });
  }
  return pages;
}

/** The site navigation from `pagesDir`'s valid static pages. */
export function navFor(pagesDir: string): NavLink[] {
  return siteNav(readPages(pagesDir, []));
}

// ---- Rendering ----

const FEED_LINK =
  '    <link rel="alternate" type="application/atom+xml" title="Spite Store notes" href="/notes/feed.xml" />';

const placard = (scene: string | null, title: string, lede?: string) =>
  [
    `      <section class="ss-placard ss-placard--rotting" aria-labelledby="page-title">`,
    ...(scene === null ? [] : [`        <span class="ss-placard__scene">${scene}</span>`]),
    `        <h1 class="ss-placard__title" id="page-title">${e(title)}</h1>`,
    ...(lede === undefined ? [] : [`        <p class="ss-placard__lede">${e(lede)}</p>`]),
    `      </section>`,
  ].join('\n');

const article = (body: string) =>
  `      <article class="ss-prose ss-article">\n${renderMarkdown(body)}\n      </article>`;

const time = (date: string) => `<time datetime="${date}">${formatDate(date)}</time>`;

function renderNote(note: Note, nav: NavLink[]): string {
  return renderShell({
    title: `${note.title} · Spite Store`,
    description: note.summary,
    headExtra: [FEED_LINK],
    nav,
    current: '/notes/',
    body: [
      placard(time(note.date), note.title, note.summary),
      article(note.body),
      `      <p class="ss-direction"><a href="/notes/">Every note</a></p>`,
    ].join('\n'),
  });
}

function renderNotesIndex(notes: Note[], nav: NavLink[]): string {
  const list =
    notes.length === 0
      ? `      <p class="ss-direction">No notes yet.</p>`
      : [
          `      <ul class="ss-bill ss-notes">`,
          ...notes.map((n) =>
            [
              `        <li class="ss-bill__item">`,
              `          <a class="ss-bill__title" href="/notes/${n.slug}/">${e(n.title)}</a>`,
              `          <span class="ss-bill__meta">${time(n.date)}</span>`,
              ...(n.summary === undefined
                ? []
                : [`          <p class="ss-bill__summary">${e(n.summary)}</p>`]),
              `        </li>`,
            ].join('\n'),
          ),
          `      </ul>`,
        ].join('\n');
  return renderShell({
    title: 'Notes · Spite Store',
    description: 'Notes from Spite Store: releases, workings and the rest.',
    headExtra: [FEED_LINK],
    nav,
    current: '/notes/',
    body: [
      placard(null, 'Notes'),
      list,
      `      <p class="ss-direction"><a href="/notes/feed.xml">The notes as an Atom feed</a></p>`,
    ].join('\n'),
  });
}

function renderPage(page: Page, nav: NavLink[]): string {
  return renderShell({
    title: `${page.title} · Spite Store`,
    description: page.summary,
    nav,
    current: `/${page.slug}/`,
    body: [placard(null, page.title, page.summary), article(page.body)].join('\n'),
  });
}

function renderEssay(
  id: string,
  essay: FrontMatter & { body: string },
  title: string,
  tracks: {
    id: string;
    title: string;
    label: string;
    seed: string;
    bars: number;
    frames: number;
  }[],
  nav: NavLink[],
): string {
  const recordings =
    tracks.length === 0
      ? []
      : [
          `      <section class="ss-prose" aria-labelledby="recordings">`,
          `        <h2 class="ss-section-title" id="recordings">Recordings</h2>`,
          `        <ul class="ss-bill">`,
          ...tracks.map((t) =>
            [
              `          <li class="ss-bill__item">`,
              `            <a class="ss-bill__title" href="${trackPath(id, t.id)}">${e(t.title)}</a>`,
              `            <span class="ss-bill__meta">${e(t.label)} · seed ${e(t.seed)} · ${t.bars} bars · ${formatDuration(t.frames)}</span>`,
              `          </li>`,
            ].join('\n'),
          ),
          `        </ul>`,
          `      </section>`,
        ];
  return renderShell({
    title: `${essay.title} · ${title} · Spite Store`,
    description: essay.summary,
    nav,
    body: [
      placard('An essay', essay.title, title),
      article(essay.body),
      ...recordings,
      `      <p><a class="ss-ticket ss-ticket--lit" href="/?piece=${encodeURIComponent(id)}">Hear it live</a></p>`,
    ].join('\n'),
  });
}

/** `/notes/feed.xml`: Atom 1.0, newest first, every link absolute from `origin`. */
export function renderFeed(notes: readonly Note[], origin: string): string {
  const base = origin.replace(/\/+$/, '');
  const stamp = (date: string) => `${date}T00:00:00Z`;
  const entries = notes.map((n) => {
    const url = `${base}/notes/${n.slug}/`;
    return [
      `  <entry>`,
      `    <title>${e(n.title)}</title>`,
      `    <id>${e(url)}</id>`,
      `    <link rel="alternate" type="text/html" href="${e(url)}"/>`,
      `    <updated>${stamp(n.date)}</updated>`,
      ...(n.summary === undefined ? [] : [`    <summary>${e(n.summary)}</summary>`]),
      `  </entry>`,
    ].join('\n');
  });
  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<feed xmlns="http://www.w3.org/2005/Atom">`,
    `  <title>Spite Store · Notes</title>`,
    `  <id>${e(base)}/notes/</id>`,
    `  <link rel="self" type="application/atom+xml" href="${e(base)}/notes/feed.xml"/>`,
    `  <link rel="alternate" type="text/html" href="${e(base)}/notes/"/>`,
    `  <updated>${stamp(notes[0]?.date ?? '1970-01-01')}</updated>`,
    `  <author><name>Spite Store</name></author>`,
    ...entries,
    `</feed>`,
    ``,
  ].join('\n');
}

/**
 * Reads, checks and renders every editorial file. `origin` is the site's absolute origin, for the
 * feed's links: the build's VITE_SITE_ORIGIN, or the dev server's own. Notes without an origin
 * are a problem, since the feed can't be built. Files that render are returned even when others
 * have problems, so the dev server can keep serving them.
 */
export function editorialSite(dirs: EditorialDirs, origin?: string): EditorialSite {
  const problems: Problem[] = [];
  const notes = readNotes(dirs.notesDir, problems);
  const pages = readPages(dirs.pagesDir, problems);
  const nav = siteNav(pages);
  const files = new Map<string, string>();

  for (const note of notes) files.set(`notes/${note.slug}/index.html`, renderNote(note, nav));
  files.set('notes/index.html', renderNotesIndex(notes, nav));
  if (origin) files.set('notes/feed.xml', renderFeed(notes, origin));
  else if (notes.length > 0) {
    problems.push({
      file: dirs.notesDir,
      message: 'the notes feed needs the site origin for its links: set VITE_SITE_ORIGIN',
    });
  }
  for (const page of pages) files.set(`${page.slug}/index.html`, renderPage(page, nav));

  for (const id of pieceIds(dirs.piecesDir)) {
    const essay = readEssay(dirs.piecesDir, id);
    if (essay === null) continue;
    if ('problems' in essay) {
      problems.push(...essay.problems.map((message) => ({ file: essay.file, message })));
      continue;
    }
    // A broken release.json fails the build through the track pages; the essay just lists none.
    const release = loadRelease(dirs.piecesDir, id);
    const loaded = release !== null && !('problems' in release) ? release : null;
    let title: string;
    try {
      title = pieceTitle(dirs.piecesDir, id);
    } catch {
      problems.push({
        file: essay.file,
        message: `the piece "${id}" has no readable manifest.json`,
      });
      continue;
    }
    files.set(
      `pieces/${id}/index.html`,
      renderEssay(id, { ...essay.data, body: essay.body }, title, loaded?.tracks ?? [], nav),
    );
  }
  return { files, problems, nav };
}

function pieceIds(piecesDir: string): string[] {
  try {
    return readdirSync(piecesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}
