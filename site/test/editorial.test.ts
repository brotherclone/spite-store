import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  editorialSite,
  formatDate,
  renderMarkdown,
  type EditorialDirs,
  type Problem,
} from '../editorial.js';
import { parseFrontMatter } from '../front-matter.js';

const V1 = 'a'.repeat(64);

/** Fresh notes, pages and pieces directories holding `files` (paths relative to the root). */
function site(files: Record<string, string>): EditorialDirs & { root: string } {
  const root = mkdtempSync(join(tmpdir(), 'spite-editorial-'));
  for (const dir of ['notes', 'pages', 'pieces']) mkdirSync(join(root, dir));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return {
    root,
    notesDir: join(root, 'notes'),
    pagesDir: join(root, 'pages'),
    piecesDir: join(root, 'pieces'),
  };
}

const doc = (front: string, body = 'Some words.') => `---\n${front}\n---\n\n${body}\n`;
const ORIGIN = 'https://example.test';
/** Builds `files` with the test origin, or with none when `origin` is null. */
const build = (files: Record<string, string>, origin: string | null = ORIGIN) => {
  const dirs = site(files);
  return { dirs, ...editorialSite(dirs, origin ?? undefined) };
};
const page = (files: Map<string, string>, path: string) => {
  const html = files.get(path);
  if (html === undefined) throw new Error(`no ${path} in ${[...files.keys()].join(', ')}`);
  return html;
};
const problemFor = (problems: Problem[], file: string) =>
  problems.filter((p) => p.file === file).map((p) => p.message);

describe('front matter', () => {
  it('reads title and summary, stripping one pair of quotes, and returns the body', () => {
    const parsed = parseFrontMatter(doc(`title: "A: b"\nsummary: 'it''s'`, '# Hi'));
    expect(parsed).toEqual({ data: { title: 'A: b', summary: "it''s" }, body: '\n# Hi\n' });
  });

  it('requires the block, its closing line and a title', () => {
    expect(parseFrontMatter('# no front matter')).toEqual({
      problems: [expect.stringContaining('must start with a front matter block')],
    });
    expect(parseFrontMatter('---\ntitle: x\n')).toEqual({
      problems: [expect.stringContaining('no closing')],
    });
    expect(parseFrontMatter(doc('summary: s'))).toEqual({ problems: ['"title" is required'] });
    expect(parseFrontMatter(doc('title: ""'))).toEqual({ problems: ['"title" is required'] });
  });

  it('refuses unknown keys, repeated keys and lines that are not key: value', () => {
    const parsed = parseFrontMatter(doc('title: x\nauthor: someone\ntitle: y\njust words'));
    expect(parsed).toEqual({
      problems: [
        'unknown key "author": only title and summary are allowed',
        '"title" is given twice',
        `line 5 isn't "key: value"`,
      ],
    });
  });
});

describe('editorial checks', () => {
  it('fails a note with no title, naming the file', () => {
    const { dirs, problems } = build({ 'notes/2026-12-01-hi.md': doc('summary: s') });
    expect(problemFor(problems, join(dirs.notesDir, '2026-12-01-hi.md'))).toEqual([
      '"title" is required',
    ]);
  });

  it('fails a page with an unknown key, naming the file and the key', () => {
    const { dirs, problems } = build({ 'pages/about.md': doc('title: About\nauthor: someone') });
    expect(problemFor(problems, join(dirs.pagesDir, 'about.md'))).toEqual([
      expect.stringContaining('"author"'),
    ]);
  });

  it('fails a note with an invalid date in its file name', () => {
    const { dirs, problems } = build({ 'notes/2026-13-40-oops.md': doc('title: Oops') });
    expect(problemFor(problems, join(dirs.notesDir, '2026-13-40-oops.md'))).toEqual([
      'its date 2026-13-40 is invalid',
    ]);
    expect(build({ 'notes/2026-02-29-x.md': doc('title: X') }).problems).toHaveLength(1);
    expect(build({ 'notes/2028-02-29-x.md': doc('title: X') }).problems).toEqual([]);
  });

  it('fails a note named without a date, or with a bad slug', () => {
    const { dirs, problems } = build({
      'notes/hello.md': doc('title: X'),
      'notes/2026-12-01-Bad_Slug.md': doc('title: X'),
    });
    expect(problemFor(problems, join(dirs.notesDir, 'hello.md'))).toEqual([
      'a note is named YYYY-MM-DD-<slug>.md',
    ]);
    expect(problemFor(problems, join(dirs.notesDir, '2026-12-01-Bad_Slug.md'))).toEqual([
      expect.stringContaining('"Bad_Slug"'),
    ]);
  });

  it('fails two notes with the same slug, naming both files and the slug, and renders neither', () => {
    const { dirs, problems, files } = build({
      'notes/2026-12-01-hello.md': doc('title: One'),
      'notes/2026-12-05-hello.md': doc('title: Two'),
    });
    expect(problems).toHaveLength(1);
    const message = problems[0]!.message;
    expect(message).toContain('"hello"');
    expect(message).toContain(join(dirs.notesDir, '2026-12-01-hello.md'));
    expect(message).toContain(join(dirs.notesDir, '2026-12-05-hello.md'));
    expect(files.has('notes/hello/index.html')).toBe(false);
  });

  it.each(['notes', 'pieces', 'stems', 'styles', 'assets', 'create'])(
    'fails a static page with the reserved slug %s',
    (slug) => {
      const { dirs, problems } = build({ [`pages/${slug}.md`]: doc('title: X') });
      expect(problemFor(problems, join(dirs.pagesDir, `${slug}.md`))).toEqual([
        `"${slug}" is reserved: the site already uses /${slug}/`,
      ]);
    },
  );

  it('fails a static page whose slug is not lowercase letters, digits and dashes', () => {
    const { dirs, problems } = build({ 'pages/About Us.md': doc('title: X') });
    expect(problemFor(problems, join(dirs.pagesDir, 'About Us.md'))).toHaveLength(1);
  });

  it('fails an essay with bad front matter, naming the file', () => {
    const { dirs, problems } = build({
      'pieces/river/manifest.json': '{"id":"river"}',
      'pieces/river/essay.md': doc('title: X\ndate: 2026-12-01'),
    });
    expect(problemFor(problems, join(dirs.piecesDir, 'river', 'essay.md'))).toEqual([
      expect.stringContaining('"date"'),
    ]);
  });

  it('ignores files that are not Markdown, and directories that do not exist', () => {
    expect(build({ 'notes/.DS_Store': 'x', 'pages/README.txt': 'x' }).problems).toEqual([]);
    const dirs = site({});
    const missing = { ...dirs, notesDir: join(dirs.root, 'nope'), pagesDir: join(dirs.root, 'no') };
    expect(editorialSite(missing, ORIGIN).problems).toEqual([]);
  });
});

describe('Markdown', () => {
  it('shows raw HTML as text, never as markup', () => {
    const html = renderMarkdown('Hello <script>alert(1)</script> and <b>bold</b>\n\n<div>x</div>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toMatch(/<script|<b>|<div/);
  });

  it('drops links that are not http, https, mailto or site-relative, keeping their text', () => {
    const html = renderMarkdown(
      [
        '[a](javascript:alert(1)) [b](JavaScript:alert(1)) [c](data:text/html,x)',
        '[d](vbscript:x) [e](file:///etc/passwd) <javascript:alert(1)>',
      ].join('\n'),
    );
    expect(html).not.toMatch(/href="(?!https?:|mailto:|\/|#)/i);
    expect(html).not.toMatch(/<a /);
    for (const text of ['a', 'b', 'c', 'd', 'e']) expect(html).toContain(text);
  });

  it('keeps http, https, mailto, site-relative and fragment links', () => {
    const html = renderMarkdown(
      '[a](https://x.test/) [b](http://x.test/) [c](mailto:a@x.test) [d](/notes/) [e](#top)',
    );
    for (const href of ['https://x.test/', 'http://x.test/', 'mailto:a@x.test', '/notes/', '#top'])
      expect(html).toContain(`href="${href}"`);
  });

  it('makes h1 and h2 section titles, keeping deeper levels', () => {
    const html = renderMarkdown('# One\n\n## Two\n\n### Three\n\n###### Six');
    expect(html).toContain('<h2 class="ss-section-title">One</h2>');
    expect(html).toContain('<h2 class="ss-section-title">Two</h2>');
    expect(html).toContain('<h3>Three</h3>');
    expect(html).toContain('<h6>Six</h6>');
    expect(html).not.toContain('<h1');
  });

  it('renders no images', () => {
    expect(renderMarkdown('![alt](https://x.test/a.png)')).not.toContain('<img');
  });
});

describe('editorial pages', () => {
  const files = {
    'notes/2026-12-01-the-river-is-out.md': doc(
      'title: The River is out\nsummary: A new piece, & free',
      '# Heard it?\n\nIt plays [live](/?piece=river).',
    ),
    'notes/2026-11-30-earlier.md': doc('title: Earlier'),
    'notes/2026-12-01-another.md': doc('title: Another on the same day'),
    'pages/about.md': doc('title: About\nsummary: What this is', 'A store run out of spite.'),
    'pages/colophon.md': doc('title: Colophon'),
    'pieces/river/manifest.json': JSON.stringify({ id: 'river', title: 'The River' }),
    'pieces/river/versions.json': JSON.stringify({
      versions: [{ hash: `sha256:${V1}`, label: 'v1' }],
    }),
    'pieces/river/release.json': JSON.stringify({
      tracks: [
        {
          id: 'first-light',
          title: 'First Light',
          version: `sha256:${V1}`,
          seed: 'ox-bow',
          bars: 40,
          audio: `sha256:${'c'.repeat(64)}`,
          frames: 6_432_000,
        },
      ],
    }),
    'pieces/river/essay.md': doc('title: How the river was built', 'It *was* built.'),
    'pieces/quiet/manifest.json': JSON.stringify({ id: 'quiet', title: 'Quiet' }),
  };
  const { files: out, problems } = build(files);

  it('builds without problems', () => {
    expect(problems).toEqual([]);
  });

  it('emits a page for every note, page and essay, the index and the feed, and nothing else', () => {
    expect([...out.keys()].sort()).toEqual([
      'about/index.html',
      'colophon/index.html',
      'notes/another/index.html',
      'notes/earlier/index.html',
      'notes/feed.xml',
      'notes/index.html',
      'notes/the-river-is-out/index.html',
      'pieces/river/index.html',
    ]);
  });

  it('renders a note with its title, date, summary and body, and Notes current', () => {
    const html = page(out, 'notes/the-river-is-out/index.html');
    expect(html).toContain('<title>The River is out · Spite Store</title>');
    expect(html).toContain('<meta name="description" content="A new piece, &amp; free" />');
    expect(html).toMatch(/<h1[^>]*>The River is out<\/h1>/);
    expect(html).toContain('<time datetime="2026-12-01">1 December 2026</time>');
    expect(html).toContain('<h2 class="ss-section-title">Heard it?</h2>');
    expect(html).toContain('<a href="/?piece=river">live</a>');
    expect(html).toContain('<a href="/notes/" aria-current="page">Notes</a>');
    expect(html).toContain('type="application/atom+xml"');
  });

  it('lists notes newest first, by date and then slug, with dates and summaries', () => {
    const html = page(out, 'notes/index.html');
    const order = [...html.matchAll(/class="ss-bill__title" href="([^"]*)"/g)].map((m) => m[1]);
    expect(order).toEqual(['/notes/another/', '/notes/the-river-is-out/', '/notes/earlier/']);
    expect(html).toContain('<time datetime="2026-11-30">30 November 2026</time>');
    expect(html).toContain('<p class="ss-bill__summary">A new piece, &amp; free</p>');
    expect(html).toContain('<title>Notes · Spite Store</title>');
  });

  it('says there are no notes yet when there are none', () => {
    const html = page(build({}).files, 'notes/index.html');
    expect(html).toContain('No notes yet.');
    expect(html).not.toContain('ss-bill__item');
  });

  it('renders a static page at its slug, current in the navigation', () => {
    const html = page(out, 'about/index.html');
    expect(html).toContain('<title>About · Spite Store</title>');
    expect(html).toMatch(/<h1[^>]*>About<\/h1>/);
    expect(html).toContain('A store run out of spite.');
    expect(html).toContain('<a href="/about/" aria-current="page">About</a>');
  });

  it('renders an essay naming its piece, listing its tracks and linking the live piece', () => {
    const html = page(out, 'pieces/river/index.html');
    expect(html).toContain('<title>How the river was built · The River · Spite Store</title>');
    expect(html).toMatch(/<h1[^>]*>How the river was built<\/h1>/);
    expect(html).toContain('The River');
    expect(html).toContain('<em>was</em>');
    expect(html).toContain('href="/pieces/river/tracks/first-light/">First Light</a>');
    expect(html).toContain('v1 · seed ox-bow · 40 bars · 2:14');
    expect(html).toContain('href="/?piece=river">Hear it live</a>');
    expect(html).not.toContain('aria-current');
  });

  it('puts the same navigation on every page', () => {
    for (const html of out.values()) {
      if (!html.startsWith('<!doctype')) continue;
      const nav = /<nav[\s\S]*?<\/nav>/.exec(html)![0];
      const hrefs = [...nav.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
      expect(hrefs).toEqual(['/', '/notes/', '/about/', '/colophon/']);
    }
  });

  it('is static: no script, a title ending · Spite Store, and the shared styles', () => {
    for (const [path, html] of out) {
      if (path.endsWith('.xml')) continue;
      expect(html, path).not.toMatch(/<script/i);
      expect(html, path).toMatch(/<title>[^<]* · Spite Store<\/title>/);
      expect(html, path).toContain('<link rel="stylesheet" href="/styles/spite.css" />');
      expect(html, path).toContain(
        '<link rel="stylesheet" href="https://use.typekit.net/rvi4wpc.css" />',
      );
      expect(html, path).not.toMatch(/<style[\s>]|style="/);
    }
  });

  it('escapes every front matter value', () => {
    const evil = '"><script>x</script>';
    const { files: bad } = build({
      'notes/2026-12-01-x.md': doc(`title: ${evil}\nsummary: ${evil}`),
      'pages/x.md': doc(`title: ${evil}`),
    });
    for (const html of bad.values()) {
      expect(html).not.toContain('<script');
      expect(html).not.toContain(evil);
    }
  });

  it('is deterministic', () => {
    const again = build(files).files;
    for (const [path, html] of out) expect(again.get(path), path).toBe(html);
  });
});

describe('Atom feed', () => {
  const { files, problems } = build({
    'notes/2026-12-01-the-river-is-out.md': doc('title: The River & more\nsummary: Out now'),
    'notes/2026-11-30-earlier.md': doc('title: Earlier'),
  });
  const feed = page(files, 'notes/feed.xml');
  const entries = [...feed.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]!);
  const field = (xml: string, tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1];

  it('is a well-formed Atom 1.0 feed', () => {
    expect(problems).toEqual([]);
    expect(feed.startsWith('<?xml version="1.0" encoding="utf-8"?>\n')).toBe(true);
    expect(feed).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(field(feed, 'id')).toBe('https://example.test/notes/');
    expect(feed).toContain(
      '<link rel="self" type="application/atom+xml" href="https://example.test/notes/feed.xml"/>',
    );
    expect(feed).toContain('<author><name>Spite Store</name></author>');
    // The feed's own updated is the newest note's.
    expect(
      /<\/author>/.test(feed) && field(feed.slice(0, feed.indexOf('<entry>')), 'updated'),
    ).toBe('2026-12-01T00:00:00Z');
  });

  it('lists every note newest first, with absolute links, URL ids, updated times and summaries', () => {
    expect(entries).toHaveLength(2);
    const [first, second] = entries as [string, string];
    expect(field(first, 'title')).toBe('The River &amp; more');
    expect(field(first, 'id')).toBe('https://example.test/notes/the-river-is-out/');
    expect(first).toContain(
      '<link rel="alternate" type="text/html" href="https://example.test/notes/the-river-is-out/"/>',
    );
    expect(field(first, 'updated')).toBe('2026-12-01T00:00:00Z');
    expect(field(first, 'summary')).toBe('Out now');
    expect(field(second, 'updated')).toBe('2026-11-30T00:00:00Z');
    expect(second).not.toContain('<summary>');
  });

  it('parses as XML: balanced elements, quoted attributes, only the five XML entities', () => {
    expect(wellFormed(feed)).toEqual({ root: 'feed', elements: expect.any(Number) });
    expect(feed.match(/<entry>/g)).toHaveLength(2);
  });

  it('fails without an origin when there are notes, saying the feed needs it', () => {
    const { files: out, problems: none } = build(
      { 'notes/2026-12-01-x.md': doc('title: X') },
      null,
    );
    expect(none.map((p) => p.message)).toEqual([
      expect.stringContaining('the notes feed needs the site origin'),
    ]);
    expect(out.has('notes/feed.xml')).toBe(false);
  });

  it('needs no origin when there are no notes', () => {
    expect(build({}, null).problems).toEqual([]);
  });
});

/**
 * A small XML well-formedness check (the test has no DOM): one root element, every element closed
 * in order, attributes quoted, and no entity but the five XML predefines.
 */
function wellFormed(xml: string): { root: string; elements: number } {
  const body = xml.replace(/^<\?xml [^?]*\?>\n/, '');
  const stack: string[] = [];
  let root = '';
  let elements = 0;
  let last = 0;
  for (const m of body.matchAll(/<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g)) {
    const text = body.slice(last, m.index);
    if (/[<>]/.test(text)) throw new Error(`stray markup before ${m[0]}: ${text}`);
    if (/&(?!(amp|lt|gt|quot|apos|#39);)/.test(text + m[3]))
      throw new Error(`bad entity near ${m[0]}`);
    last = m.index + m[0].length;
    const [, close, name, , selfClose] = m as unknown as [string, string, string, string, string];
    if (close) {
      if (stack.pop() !== name) throw new Error(`</${name}> closes the wrong element`);
      continue;
    }
    elements++;
    if (stack.length === 0) {
      if (root) throw new Error(`second root element <${name}>`);
      root = name;
    }
    if (!selfClose) stack.push(name);
  }
  if (stack.length > 0) throw new Error(`unclosed: ${stack.join(', ')}`);
  if (body.slice(last).trim() !== '') throw new Error('text after the root element');
  return { root, elements };
}

describe('dates', () => {
  it('formats in fixed English', () => {
    expect(formatDate('2026-12-01')).toBe('1 December 2026');
    expect(formatDate('2027-01-31')).toBe('31 January 2027');
  });
});
