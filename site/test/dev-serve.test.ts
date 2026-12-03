import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { serveDev } from '../dev-serve.js';
import { withEnv } from './env.js';

const site = join(import.meta.dirname, '..');
const root = mkdtempSync(join(tmpdir(), 'spite-site-'));
const dirs = {
  piecesDir: join(root, 'pieces'),
  stemsDir: join(root, '.stems'),
  notesDir: join(root, 'notes'),
  pagesDir: join(root, 'pages'),
};
mkdirSync(join(dirs.piecesDir, 'p'), { recursive: true });
mkdirSync(dirs.stemsDir);
const hex = 'ab'.repeat(32);
const bytes = Buffer.from([0x66, 0x4c, 0x61, 0x43, 0, 1, 2, 255]);
writeFileSync(join(dirs.stemsDir, `${hex}.flac`), bytes);
writeFileSync(join(dirs.stemsDir, `${hex}.wav`), Buffer.from('RIFF'));
const mp3 = Buffer.from([0xff, 0xfb, 0x90, 0x64, 1, 2, 3]);
writeFileSync(join(dirs.stemsDir, `${hex}.mp3`), mp3);
writeFileSync(join(dirs.piecesDir, 'p', 'manifest.json'), '{"id":"p"}');
const frozen = Buffer.from('{\n  "id": "p"\n}\n');
writeFileSync(join(dirs.stemsDir, `${hex}.json`), frozen);
writeFileSync(join(root, 'secret.txt'), 'nope');

describe('development serving', () => {
  it('serves a stem by hash as audio/flac with its exact bytes', async () => {
    const r = await serveDev(`/stems/${hex}.flac`, dirs);
    expect(r).toMatchObject({ status: 200, type: 'audio/flac' });
    expect(Buffer.compare(r!.body as Buffer, bytes)).toBe(0);
  });

  it('answers a missing stem with 404 and the generation hint', async () => {
    const r = await serveDev(`/stems/${'cd'.repeat(32)}.flac`, dirs);
    expect(r?.status).toBe(404);
    expect(String(r!.body)).toContain('pnpm stems:placeholder');
    expect(String(r!.body)).toContain('spite pack');
  });

  it('does not serve WAV stems, even when .stems/ holds the file', async () => {
    expect((await serveDev(`/stems/${hex}.wav`, dirs))?.status).toBe(404);
    expect((await serveDev(`/stems/${'cd'.repeat(32)}.wav`, dirs))?.status).toBe(404);
  });

  it('serves a fallback recording by hash as audio/mpeg with its exact bytes', async () => {
    const r = await serveDev(`/stems/${hex}.mp3`, dirs);
    expect(r).toMatchObject({ status: 200, type: 'audio/mpeg' });
    expect(Buffer.compare(r!.body as Buffer, mp3)).toBe(0);
  });

  it('answers a missing fallback with 404 and the spite fallback hint', async () => {
    const r = await serveDev(`/stems/${'cd'.repeat(32)}.mp3`, dirs);
    expect(r?.status).toBe(404);
    expect(String(r!.body)).toContain('spite fallback');
  });

  it('serves a frozen manifest by hash as application/json with its exact bytes', async () => {
    const r = await serveDev(`/stems/${hex}.json`, dirs);
    expect(r).toMatchObject({ status: 200, type: 'application/json' });
    expect(Buffer.compare(r!.body as Buffer, frozen)).toBe(0);
  });

  it('answers a missing frozen manifest with 404 and the spite freeze hint', async () => {
    const r = await serveDev(`/stems/${'cd'.repeat(32)}.json`, dirs);
    expect(r?.status).toBe(404);
    expect(String(r!.body)).toContain('spite freeze');
  });

  it('serves pieces and rejects path traversal', async () => {
    const ok = await serveDev('/pieces/p/manifest.json', dirs);
    expect(ok).toMatchObject({ status: 200, type: 'application/json' });
    for (const path of [
      '/pieces/../secret.txt',
      '/pieces/%2e%2e/secret.txt',
      '/pieces/p/../../secret.txt',
    ]) {
      expect((await serveDev(path, dirs))?.status).toBe(403);
    }
  });

  it('ignores other paths', async () => {
    expect(await serveDev('/index.html', dirs)).toBeNull();
    expect(await serveDev('/stems/short.wav', dirs)).toBeNull();
  });
});

describe('track pages in development', () => {
  const V1 = 'a'.repeat(64);
  const pieces = mkdtempSync(join(tmpdir(), 'spite-site-dev-tracks-'));
  const trackDirs = { ...dirs, piecesDir: pieces };
  mkdirSync(join(pieces, 'river'));
  writeFileSync(
    join(pieces, 'river', 'manifest.json'),
    JSON.stringify({ id: 'river', title: 'The River Forgets to Answer' }),
  );
  writeFileSync(
    join(pieces, 'river', 'versions.json'),
    JSON.stringify({ versions: [{ hash: `sha256:${V1}`, label: 'v1' }] }),
  );
  const release = (title: string) =>
    JSON.stringify({
      credits: [{ name: 'A. Composer', role: 'composition' }],
      tracks: [
        {
          id: 'first-light',
          title,
          version: `sha256:${V1}`,
          seed: 'ox-bow',
          bars: 40,
          audio: `sha256:${'c'.repeat(64)}`,
          frames: 6_432_000,
        },
      ],
    });
  writeFileSync(join(pieces, 'river', 'release.json'), release('First Light'));
  const url = '/pieces/river/tracks/first-light/';

  it('serves the page as HTML, and reflects an edit to release.json on the next request', async () => {
    const first = await serveDev(url, trackDirs);
    expect(first).toMatchObject({ status: 200, type: 'text/html; charset=utf-8' });
    expect(String(first!.body)).toMatch(/<h1[^>]*>First Light<\/h1>/);
    writeFileSync(join(pieces, 'river', 'release.json'), release('First Light (Dawn)'));
    const second = await serveDev(url, trackDirs);
    expect(String(second!.body)).toMatch(/<h1[^>]*>First Light \(Dawn\)<\/h1>/);
    writeFileSync(join(pieces, 'river', 'release.json'), release('First Light'));
  });

  it('answers an unknown track with 404', async () => {
    expect((await serveDev('/pieces/river/tracks/nope/', trackDirs))?.status).toBe(404);
    expect((await serveDev('/pieces/elsewhere/tracks/first-light/', trackDirs))?.status).toBe(404);
  });

  it('serves the same HTML as the production build without an origin', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'spite-site-build-'));
    await withEnv(
      {
        SPITE_PIECES_DIR: pieces,
        SPITE_NOTES_DIR: dirs.notesDir,
        SPITE_PAGES_DIR: dirs.pagesDir,
        VITE_SITE_ORIGIN: undefined,
      },
      () =>
        build({
          root: site,
          configFile: join(site, 'vite.config.ts'),
          logLevel: 'silent',
          // Development mode, so .env.production's settings don't apply: no origin either way.
          mode: 'development',
          build: { outDir, emptyOutDir: true },
        }),
    );
    const built = readFileSync(join(outDir, 'pieces/river/tracks/first-light/index.html'), 'utf8');
    const served = await serveDev(url, trackDirs);
    expect(String(served!.body)).toBe(built);
  }, 120_000);
});

describe('editorial pages in development', () => {
  const root = mkdtempSync(join(tmpdir(), 'spite-site-dev-editorial-'));
  const ed = {
    piecesDir: join(root, 'pieces'),
    notesDir: join(root, 'notes'),
    pagesDir: join(root, 'pages'),
    stemsDir: dirs.stemsDir,
  };
  for (const dir of [join(ed.piecesDir, 'river'), ed.notesDir, ed.pagesDir])
    mkdirSync(dir, { recursive: true });
  const doc = (title: string) => `---\ntitle: ${title}\n---\n\nWords.\n`;
  const note = join(ed.notesDir, '2026-12-01-the-river-is-out.md');
  writeFileSync(note, doc('The River is out'));
  writeFileSync(join(ed.pagesDir, 'about.md'), doc('About'));
  writeFileSync(
    join(ed.piecesDir, 'river', 'manifest.json'),
    JSON.stringify({ id: 'river', title: 'The River' }),
  );
  writeFileSync(join(ed.piecesDir, 'river', 'essay.md'), doc('How the river was built'));
  const html = 'text/html; charset=utf-8';

  it('serves every editorial page at its production URL', async () => {
    for (const [path, text] of [
      ['/notes/the-river-is-out/', 'The River is out'],
      ['/notes/the-river-is-out', 'The River is out'],
      ['/notes/', 'The River is out'],
      ['/notes', 'The River is out'],
      ['/about/', 'Words.'],
      ['/pieces/river/', 'How the river was built'],
    ]) {
      const r = await serveDev(path!, ed);
      expect(r, path).toMatchObject({ status: 200, type: html });
      expect(String(r!.body), path).toContain(text);
    }
  });

  it("serves the feed as Atom with the dev server's own origin", async () => {
    const r = await serveDev('/notes/feed.xml', ed, 'http://localhost:5173');
    expect(r).toMatchObject({ status: 200, type: 'application/atom+xml; charset=utf-8' });
    expect(String(r!.body)).toContain('<id>http://localhost:5173/notes/the-river-is-out/</id>');
  });

  it('shows an edit on the next request', async () => {
    writeFileSync(note, doc('The River is out (again)'));
    try {
      const r = await serveDev('/notes/the-river-is-out/', ed);
      expect(String(r!.body)).toMatch(/<h1[^>]*>The River is out \(again\)<\/h1>/);
    } finally {
      writeFileSync(note, doc('The River is out'));
    }
  });

  it("answers 500 with the build's message for a broken page, and still serves the rest", async () => {
    const broken = join(ed.notesDir, '2026-12-02-broken.md');
    writeFileSync(broken, '---\nauthor: someone\n---\n');
    try {
      const r = await serveDev('/notes/broken/', ed);
      expect(r?.status).toBe(500);
      expect(String(r!.body)).toContain('editorial files are invalid');
      expect(String(r!.body)).toContain(`${broken}: unknown key "author"`);
      expect((await serveDev('/notes/the-river-is-out/', ed))?.status).toBe(200);
      expect((await serveDev('/about/', ed))?.status).toBe(200);
    } finally {
      rmSync(broken);
    }
  });

  it('puts the static pages in the navigation of track pages and editorial pages', async () => {
    for (const path of ['/notes/', '/about/', '/pieces/river/']) {
      expect(String((await serveDev(path, ed))!.body), path).toContain('<a href="/about/"');
    }
  });

  it('leaves unknown paths alone', async () => {
    expect(await serveDev('/nowhere/', ed)).toBeNull();
    expect((await serveDev('/notes/nowhere/', ed))?.status).toBe(404);
    expect((await serveDev('/pieces/quiet/', ed))?.status).toBe(404);
  });

  it('serves the same pages as the production build', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'spite-site-build-'));
    await withEnv(
      {
        SPITE_PIECES_DIR: ed.piecesDir,
        SPITE_NOTES_DIR: ed.notesDir,
        SPITE_PAGES_DIR: ed.pagesDir,
        VITE_SITE_ORIGIN: 'https://example.test',
      },
      () =>
        build({
          root: site,
          configFile: join(site, 'vite.config.ts'),
          logLevel: 'silent',
          build: { outDir, emptyOutDir: true },
        }),
    );
    for (const [path, file] of [
      ['/notes/the-river-is-out/', 'notes/the-river-is-out/index.html'],
      ['/notes/', 'notes/index.html'],
      ['/about/', 'about/index.html'],
      ['/pieces/river/', 'pieces/river/index.html'],
    ]) {
      const served = await serveDev(path!, ed);
      expect(String(served!.body), path).toBe(readFileSync(join(outDir, file!), 'utf8'));
    }
  }, 120_000);
});
