import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { navFor } from '../editorial.js';
import { pieceFiles } from '../vite.config.js';
import { withEnv } from './env.js';

const site = join(import.meta.dirname, '..');
const repo = join(site, '..');
const AUDIO = /\.(wav|aif|aiff|flac|mp3|ogg|opus|m4a)$/i;

/** Every file under `dir`, as paths relative to it. */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();
}

const pieces = readdirSync(join(repo, 'pieces'), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .filter((id) => {
    try {
      readFileSync(join(repo, 'pieces', id, 'manifest.json'));
      return true;
    } catch {
      return false;
    }
  });

let out: string;
beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'spite-site-build-'));
  await build({
    root: site,
    configFile: join(site, 'vite.config.ts'),
    logLevel: 'silent',
    build: { outDir: out, emptyOutDir: true },
  });
}, 120_000);

describe('production build', () => {
  it('emits every piece manifest byte for byte', () => {
    expect(pieces).toEqual(expect.arrayContaining(['placeholder', 'the-river-forgets-to-answer']));
    for (const id of pieces) {
      const built = readFileSync(join(out, 'pieces', id, 'manifest.json'));
      const source = readFileSync(join(repo, 'pieces', id, 'manifest.json'));
      expect(Buffer.compare(built, source), id).toBe(0);
    }
  });

  it('emits nothing else from pieces/', () => {
    // Each piece's manifest, its version list if it has one, its essay page if it has an essay,
    // and a page per recorded track.
    const expected = pieces.flatMap((id) => {
      const dir = join(repo, 'pieces', id);
      const release = existsSync(join(dir, 'release.json'))
        ? (JSON.parse(readFileSync(join(dir, 'release.json'), 'utf8')) as {
            tracks?: { id: string }[];
          })
        : {};
      return [
        join(id, 'manifest.json'),
        ...(existsSync(join(dir, 'versions.json')) ? [join(id, 'versions.json')] : []),
        ...(existsSync(join(dir, 'essay.md')) ? [join(id, 'index.html')] : []),
        ...(release.tracks ?? []).map((t) => join(id, 'tracks', t.id, 'index.html')),
      ];
    });
    expect(walk(join(out, 'pieces'))).toEqual(expected.sort());
    expect(walk(out).filter((f) => AUDIO.test(f))).toEqual([]);
  });

  it('links the shared stylesheet and the font kit from the player page, and emits the stylesheet', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).toContain('<link rel="stylesheet" href="/styles/spite.css"');
    expect(html).toContain('<link rel="stylesheet" href="https://use.typekit.net/rvi4wpc.css"');
    expect(html).not.toMatch(/<style[\s>]/);
    expect(readFileSync(join(out, 'styles/spite.css'), 'utf8')).toBe(
      readFileSync(join(site, 'public/styles/spite.css'), 'utf8'),
    );
  });

  it('puts the site navigation in the player page, with Play current', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const nav = /<nav class="ss-marquee__nav"[\s\S]*?<\/nav>/.exec(html)![0];
    const hrefs = [...nav.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(navFor(join(repo, 'pages')).map((l) => l.href));
    expect(hrefs.slice(0, 2)).toEqual(['/', '/notes/']);
    expect(nav).toContain('<a href="/" aria-current="page">Play</a>');
    expect(html).not.toContain('<!-- nav -->');
  });

  it('has the creator page, in the site frame with no current link', () => {
    const html = readFileSync(join(out, 'create/index.html'), 'utf8');
    expect(html).toContain('<link rel="stylesheet" href="/styles/spite.css"');
    const nav = /<nav class="ss-marquee__nav"[\s\S]*?<\/nav>/.exec(html)![0];
    const hrefs = [...nav.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(navFor(join(repo, 'pages')).map((l) => l.href));
    expect(nav).not.toContain('aria-current');
    expect(html).toMatch(/<script type="module"[^>]* src="\/assets\/[^"]+\.js"/);
  });

  it('has a hidden fork link on the player page', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).toContain(
      '<a id="fork-link" class="ss-ticket" href="/create/" hidden>Fork this piece</a>',
    );
  });

  it('opens on The River Forgets to Answer by default', () => {
    const js = walk(out)
      .filter((f) => f.endsWith('.js'))
      .map((f) => readFileSync(join(out, f), 'utf8'))
      .join('\n');
    expect(js.includes('the-river-forgets-to-answer'), 'default piece in the built JS').toBe(true);
  });
});

/** An empty directory, for tests that want no notes or static pages. */
const none = mkdtempSync(join(tmpdir(), 'spite-site-none-'));

/**
 * Runs the plugin's generateBundle over the pieces in `dir` (and `notesDir` and `pagesDir`, empty
 * by default), returning the emitted files.
 */
function emitted(
  dir: string,
  origin?: string,
  more: { notesDir?: string; pagesDir?: string } = {},
): Map<string, Buffer | string> {
  const files = new Map<string, Buffer | string>();
  const plugin = pieceFiles({ piecesDir: dir, notesDir: none, pagesDir: none, ...more, origin });
  const generate = plugin.generateBundle as unknown as (this: unknown) => void;
  generate.call({
    emitFile: (f: { fileName: string; source: Buffer | string }) =>
      void files.set(f.fileName, f.source),
    error: (message: string) => {
      throw new Error(message);
    },
  });
  return files;
}

/** The emitted paths under pieces/, sorted. */
const fromPieces = (files: Map<string, unknown>) =>
  [...files.keys()].filter((f) => f.startsWith('pieces/')).sort();

describe('piece files from a frozen piece', () => {
  /** Runs the plugin's generateBundle over `dir`, returning the emitted files. */

  const dir = mkdtempSync(join(tmpdir(), 'spite-site-pieces-'));
  const manifest = Buffer.from('{ "id": "frozen" }\n');
  const versions = Buffer.from(
    `{\n  "versions": [{ "hash": "sha256:${'a'.repeat(64)}", "label": "v1" }]\n}\n`,
  );
  for (const id of ['frozen', 'unfrozen']) mkdirSync(join(dir, id));
  writeFileSync(join(dir, 'frozen', 'manifest.json'), manifest);
  writeFileSync(join(dir, 'frozen', 'versions.json'), versions);
  writeFileSync(join(dir, 'frozen', 'README.md'), '# notes');
  writeFileSync(join(dir, 'frozen', 'pack.json'), '{}');
  writeFileSync(join(dir, 'frozen', 'lineage.json'), '{}');
  writeFileSync(join(dir, 'unfrozen', 'manifest.json'), manifest);

  it('emits the version list byte for byte', () => {
    const files = emitted(dir);
    expect(Buffer.compare(files.get('pieces/frozen/versions.json') as Buffer, versions)).toBe(0);
  });

  it('emits nothing else from pieces/', () => {
    expect(fromPieces(emitted(dir))).toEqual([
      'pieces/frozen/manifest.json',
      'pieces/frozen/versions.json',
      'pieces/unfrozen/manifest.json',
    ]);
  });
});

describe('track pages', () => {
  const V1 = 'a'.repeat(64);
  const track = (id: string, audio: string) => ({
    id,
    title: id === 'eddy' ? 'Eddy' : 'First Light',
    version: `sha256:${V1}`,
    seed: id,
    bars: 40,
    audio: `sha256:${audio}`,
    frames: 6_432_000,
  });
  /** A temp pieces dir with one frozen piece whose release.json is `release`. */
  function piecesWith(release: unknown): string {
    const dir = mkdtempSync(join(tmpdir(), 'spite-site-tracks-'));
    mkdirSync(join(dir, 'river'));
    writeFileSync(
      join(dir, 'river', 'manifest.json'),
      JSON.stringify({ id: 'river', title: 'The River Forgets to Answer' }),
    );
    writeFileSync(
      join(dir, 'river', 'versions.json'),
      JSON.stringify({ versions: [{ hash: `sha256:${V1}`, label: 'v1' }] }),
    );
    writeFileSync(join(dir, 'river', 'release.json'), JSON.stringify(release));
    return dir;
  }
  const release = {
    credits: [{ name: 'A. Composer', role: 'composition' }],
    tracks: [track('first-light', 'c'.repeat(64)), track('eddy', 'd'.repeat(64))],
  };

  it('emits a page per track and nothing else under tracks/', () => {
    const files = emitted(piecesWith(release));
    expect([...files.keys()].filter((f) => f.includes('/tracks/')).sort()).toEqual([
      'pieces/river/tracks/eddy/index.html',
      'pieces/river/tracks/first-light/index.html',
    ]);
    const page = String(files.get('pieces/river/tracks/first-light/index.html'));
    expect(page).toMatch(/<h1[^>]*>First Light<\/h1>/);
    expect(page).toContain('The River Forgets to Answer');
    expect(page).toContain('A. Composer');
  });

  it('never emits release.json', () => {
    expect(fromPieces(emitted(piecesWith(release)))).toEqual([
      'pieces/river/manifest.json',
      'pieces/river/tracks/eddy/index.html',
      'pieces/river/tracks/first-light/index.html',
      'pieces/river/versions.json',
    ]);
  });

  it('fails on a duplicate track id, naming the file and the id', () => {
    const dir = piecesWith({
      tracks: [track('first-light', 'c'.repeat(64)), track('first-light', 'd'.repeat(64))],
    });
    expect(() => emitted(dir)).toThrow(join(dir, 'river', 'release.json'));
    expect(() => emitted(dir)).toThrow('"first-light"');
  });

  it('fails on a track whose version is not recorded', () => {
    const dir = piecesWith({
      tracks: [{ ...track('eddy', 'd'.repeat(64)), version: `sha256:${'e'.repeat(64)}` }],
    });
    expect(() => emitted(dir)).toThrow("isn't a recorded version");
  });

  it("links the piece's essay from every track page when there is one", () => {
    const dir = piecesWith(release);
    const pages = (files: Map<string, Buffer | string>) =>
      [...files].filter(([f]) => f.includes('/tracks/')).map(([, html]) => String(html));
    for (const html of pages(emitted(dir))) expect(html).not.toContain('href="/pieces/river/"');
    writeFileSync(join(dir, 'river', 'essay.md'), '---\ntitle: How the river was built\n---\n');
    const withEssay = pages(emitted(dir));
    expect(withEssay).toHaveLength(2);
    for (const html of withEssay) {
      expect(html).toContain('<a href="/pieces/river/">How the river was built</a>');
    }
  });

  it('fails on a broken essay, naming the file', () => {
    const dir = piecesWith(release);
    writeFileSync(join(dir, 'river', 'essay.md'), '---\nsummary: no title\n---\n');
    expect(() => emitted(dir)).toThrow(join(dir, 'river', 'essay.md'));
  });

  it('leaves out og:url without an origin', () => {
    const page = String(emitted(piecesWith(release)).get('pieces/river/tracks/eddy/index.html'));
    expect(page).not.toContain('og:url');
  });

  it('uses VITE_SITE_ORIGIN in a production build', async () => {
    const dir = piecesWith(release);
    const outDir = mkdtempSync(join(tmpdir(), 'spite-site-build-'));
    await withEnv(
      {
        VITE_SITE_ORIGIN: 'https://example.test',
        SPITE_PIECES_DIR: dir,
        SPITE_NOTES_DIR: none,
        SPITE_PAGES_DIR: none,
      },
      () =>
        build({
          root: site,
          configFile: join(site, 'vite.config.ts'),
          logLevel: 'silent',
          build: { outDir, emptyOutDir: true },
        }),
    );
    for (const id of ['first-light', 'eddy']) {
      const page = readFileSync(join(outDir, 'pieces/river/tracks', id, 'index.html'), 'utf8');
      const url = /<meta property="og:url" content="([^"]*)"/.exec(page)?.[1];
      expect(url).toBe(`https://example.test/pieces/river/tracks/${id}/`);
    }
  }, 120_000);
});

describe('editorial files', () => {
  const doc = (front: string, body = 'Words.') => `---\n${front}\n---\n\n${body}\n`;
  /** Temp pieces, notes and pages directories holding `files`, paths relative to their root. */
  function content(files: Record<string, string>) {
    const root = mkdtempSync(join(tmpdir(), 'spite-site-editorial-'));
    for (const dir of ['pieces', 'notes', 'pages']) mkdirSync(join(root, dir));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return {
      piecesDir: join(root, 'pieces'),
      notesDir: join(root, 'notes'),
      pagesDir: join(root, 'pages'),
    };
  }
  const good = {
    'pieces/river/manifest.json': JSON.stringify({ id: 'river', title: 'The River' }),
    'pieces/river/essay.md': doc('title: How the river was built'),
    'pieces/quiet/manifest.json': JSON.stringify({ id: 'quiet', title: 'Quiet' }),
    'notes/2026-12-01-the-river-is-out.md': doc('title: The River is out'),
    'pages/about.md': doc('title: About'),
  };

  it('emits every note, the index, the feed, every static page and every essay', () => {
    const { piecesDir, ...more } = content(good);
    const files = emitted(piecesDir, 'https://example.test', more);
    expect(
      [...files.keys()].filter((f) => f.endsWith('.html') || f.endsWith('.xml')).sort(),
    ).toEqual([
      'about/index.html',
      'notes/feed.xml',
      'notes/index.html',
      'notes/the-river-is-out/index.html',
      'pieces/river/index.html',
    ]);
    expect(String(files.get('notes/feed.xml'))).toContain(
      '<id>https://example.test/notes/the-river-is-out/</id>',
    );
    expect(String(files.get('pieces/river/index.html'))).toContain('How the river was built');
    expect(files.has('pieces/quiet/index.html')).toBe(false);
  });

  it('fails the build listing every problem, each with its file', () => {
    const dirs = content({
      ...good,
      'notes/2026-13-40-oops.md': doc('title: Oops'),
      'pages/stems.md': doc('title: Stems'),
      'pages/about.md': doc('title: About\nauthor: someone'),
    });
    const { piecesDir, ...more } = dirs;
    let message = '';
    try {
      emitted(piecesDir, 'https://example.test', more);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('editorial files are invalid');
    expect(message).toContain(
      `${join(dirs.notesDir, '2026-13-40-oops.md')}: its date 2026-13-40 is invalid`,
    );
    expect(message).toContain(`${join(dirs.pagesDir, 'stems.md')}: "stems" is reserved`);
    expect(message).toContain(`${join(dirs.pagesDir, 'about.md')}: unknown key "author"`);
  });

  it('fails a build with notes and no origin, saying the feed needs it', () => {
    const { piecesDir, ...more } = content(good);
    expect(() => emitted(piecesDir, undefined, more)).toThrow(
      'the notes feed needs the site origin',
    );
  });

  it('builds editorial pages in a production build, with the navigation on track pages', async () => {
    const dirs = content(good);
    const outDir = mkdtempSync(join(tmpdir(), 'spite-site-build-'));
    await withEnv(
      {
        VITE_SITE_ORIGIN: 'https://example.test',
        SPITE_PIECES_DIR: dirs.piecesDir,
        SPITE_NOTES_DIR: dirs.notesDir,
        SPITE_PAGES_DIR: dirs.pagesDir,
      },
      () =>
        build({
          root: site,
          configFile: join(site, 'vite.config.ts'),
          logLevel: 'silent',
          build: { outDir, emptyOutDir: true },
        }),
    );
    for (const path of [
      'notes/index.html',
      'notes/the-river-is-out/index.html',
      'notes/feed.xml',
      'about/index.html',
      'pieces/river/index.html',
    ]) {
      expect(existsSync(join(outDir, path)), path).toBe(true);
    }
    const player = readFileSync(join(outDir, 'index.html'), 'utf8');
    expect(player).toContain('<a href="/about/">About</a>');
  }, 120_000);
});
