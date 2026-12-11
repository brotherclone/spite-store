import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import {
  formatLineage,
  readZip,
  stemEntry,
  writeBundle,
  writeZip,
  type ZipEntry,
} from '@spite-store/bundle';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { freezeCommand } from '../src/commands/freeze.js';
import type { StemStore } from '../src/publish.js';
import { root, sha256, spite, tempDir } from './helpers.js';

const placeholder = join(root, 'pieces/placeholder/manifest.json');
const text = (s: string) => new TextEncoder().encode(s);
const hashOf = (bytes: Uint8Array) => `sha256:${sha256(bytes)}`;
const hex = (hash: string) => hash.slice('sha256:'.length);

type Data = { id: string; clips: Record<string, { hash: string }> } & Record<string, unknown>;

/** The placeholder forked as `remix`, with its stems. */
let stems: Map<string, Uint8Array>;
beforeAll(() => {
  execFileSync(process.execPath, [join(root, 'scripts/stems-placeholder.mjs')], { cwd: root });
  stems = new Map();
  const { clips } = JSON.parse(readFileSync(placeholder, 'utf8')) as Data;
  for (const { hash } of Object.values(clips)) {
    stems.set(hash, new Uint8Array(readFileSync(join(root, '.stems', `${hex(hash)}.flac`))));
  }
});

const manifestBytes = (edit: (m: Data) => void = () => {}) => {
  const m = JSON.parse(readFileSync(placeholder, 'utf8')) as Data;
  m.id = 'remix';
  delete m.fallback;
  edit(m);
  return text(JSON.stringify(m, null, 2) + '\n');
};
const lineage = (piece = 'placeholder') =>
  text(formatLineage({ forkedFrom: { piece, version: hashOf(readFileSync(placeholder)) } }));

/** A good bundle's entries, for tests to spoil. */
const entries = (manifest = manifestBytes(), from = lineage()): ZipEntry[] =>
  readZip(writeBundle(manifest, from, stems)).entries;

/** A place to import into: a bundle file and empty (not yet made) pieces and stems directories. */
function place(bundle: Uint8Array | ZipEntry[]) {
  const dir = tempDir();
  const file = join(dir, 'remix.zip');
  writeFileSync(file, Array.isArray(bundle) ? writeZip(bundle) : bundle);
  const pieces = join(dir, 'pieces');
  const stemsDir = join(dir, 'stems');
  return {
    file,
    pieces,
    stemsDir,
    run: () => spite('import', file, '--pieces', pieces, '--stems', stemsDir),
    expectNothingWritten: () => {
      expect(existsSync(pieces) ? readdirSync(pieces) : []).toEqual([]);
      expect(existsSync(stemsDir) ? readdirSync(stemsDir) : []).toEqual([]);
    },
  };
}

describe('spite import: usage', () => {
  it('prints usage and exits 2 with no bundle', async () => {
    const r = await spite('import');
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('Usage: spite');
    expect(r.stderr).toContain('import <bundle.zip>');
  });

  it('exits 2 for a missing file and one that is not a zip', async () => {
    const missing = await spite('import', join(tempDir(), 'none.zip'));
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain('no such file');
    const p = place(text('hello'));
    const r = await p.run();
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('not a zip archive');
    p.expectNothingWritten();
  });
});

describe('spite import: checks', () => {
  /** Imports `bundle`, expecting exit 1, every message and nothing written. */
  async function refuses(bundle: Uint8Array | ZipEntry[], ...messages: string[]) {
    const p = place(bundle);
    const r = await p.run();
    expect(r.code, r.stderr).toBe(1);
    for (const m of messages) expect(r.stderr).toContain(m);
    p.expectNothingWritten();
  }

  it('refuses a stem that does not match its name, giving its actual hash', async () => {
    const all = entries();
    all[2] = { ...all[2]!, bytes: all[3]!.bytes };
    await refuses(all, all[2].name, hashOf(all[3]!.bytes));
  });

  it('refuses a missing stem, naming its clip and hash', async () => {
    const [id, { hash }] = Object.entries(
      (JSON.parse(readFileSync(placeholder, 'utf8')) as Data).clips,
    )[0]!;
    await refuses(
      entries().filter((e) => e.name !== stemEntry(hash)),
      id,
      hash,
    );
  });

  it('refuses a stem that is not audio', async () => {
    const junk = text('not flac');
    const [first] = stems.keys();
    const manifest = manifestBytes((m) => {
      for (const clip of Object.values(m.clips)) {
        if (clip.hash === first) clip.hash = hashOf(junk);
      }
    });
    const all = entries().filter((e) => e.name !== stemEntry(first!));
    all[0]!.bytes = manifest;
    const head = all.slice(0, 2);
    const rest = [...all.slice(2), { name: stemEntry(hashOf(junk)), bytes: junk }];
    rest.sort((a, b) => (a.name < b.name ? -1 : 1));
    await refuses([...head, ...rest], `${stemEntry(hashOf(junk))}  is not a stem`);
  });

  it('refuses a compressed entry, naming it', async () => {
    const good = entries();
    const deflated = good.map((e, i) =>
      i === 1 ? { ...e, bytes: new Uint8Array(deflateRawSync(e.bytes)) } : e,
    );
    const zip = Buffer.from(writeZip(deflated));
    // Mark lineage.json as deflated in both its headers.
    const local = zip.indexOf('lineage.json') - 30;
    const central = zip.lastIndexOf('lineage.json') - 46;
    zip.writeUInt16LE(8, local + 8);
    zip.writeUInt16LE(8, central + 10);
    await refuses(new Uint8Array(zip), 'lineage.json  is compressed', 'stored uncompressed');
  });

  it('refuses an unexpected entry', async () => {
    await refuses([...entries(), { name: 'notes.txt', bytes: text('hi') }], 'notes.txt');
  });

  it('refuses an invalid manifest, one with a fallback, and an unpinned or mismatched one', async () => {
    await refuses(entries(manifestBytes((m) => void (m.sections = []))), '/sections');
    const fallback = { hash: hashOf(text('x')), type: 'audio/mpeg', seed: 'a', bars: 1 };
    const all = entries();
    all[0]!.bytes = manifestBytes((m) => void (m.fallback = fallback));
    await refuses(all, 'has a fallback');
    await refuses(entries(manifestBytes((m) => void delete m.engine)), 'not pinned');
    await refuses(
      entries(manifestBytes((m) => void (m.engine = { trace: 99, render: 1 }))),
      'trace format 99',
    );
  });

  it('refuses an unknown lineage field, and a piece forked from itself', async () => {
    const odd = text(
      JSON.stringify({ ...JSON.parse(new TextDecoder().decode(lineage())), author: 'me' }),
    );
    await refuses(entries(undefined, odd), 'unknown field "author"');
    await refuses(entries(undefined, lineage('remix')), 'forked from itself');
  });

  it('reports every problem at once', async () => {
    const all = entries(
      manifestBytes((m) => void delete m.engine),
      lineage('remix'),
    );
    all[2] = { ...all[2]!, bytes: all[3]!.bytes };
    await refuses(
      [...all, { name: 'notes.txt', bytes: text('hi') }],
      'not pinned',
      'forked from itself',
      "doesn't hash to its name",
      'notes.txt',
      '4 problem(s)',
    );
  });

  it('never overwrites a piece', async () => {
    const p = place(entries());
    mkdirSync(join(p.pieces, 'remix'), { recursive: true });
    const r = await p.run();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`${join(p.pieces, 'remix')}  already exists`);
    expect(readdirSync(join(p.pieces, 'remix'))).toEqual([]);
    expect(existsSync(p.stemsDir)).toBe(false);
  });

  it('refuses when a stem file already there has the wrong content', async () => {
    const p = place(entries());
    const [hash] = stems.keys();
    mkdirSync(p.stemsDir);
    const stale = join(p.stemsDir, `${hex(hash!)}.flac`);
    writeFileSync(stale, 'stale');
    const r = await p.run();
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(stale);
    expect(readdirSync(p.stemsDir)).toEqual([`${hex(hash!)}.flac`]);
    expect(readFileSync(stale, 'utf8')).toBe('stale');
    expect(existsSync(p.pieces)).toBe(false);
  });
});

describe('spite import', () => {
  it('writes the exact manifest, lineage and stems, and prints the next step', async () => {
    const all = entries();
    const p = place(all);
    const r = await p.run();
    expect(r.code, r.stderr).toBe(0);
    const piece = join(p.pieces, 'remix');
    expect(readdirSync(piece).sort()).toEqual(['lineage.json', 'manifest.json']);
    expect(new Uint8Array(readFileSync(join(piece, 'manifest.json')))).toEqual(all[0]!.bytes);
    expect(new Uint8Array(readFileSync(join(piece, 'lineage.json')))).toEqual(all[1]!.bytes);
    expect(readdirSync(p.stemsDir).sort()).toEqual(all.slice(2).map((e) => e.name.slice(6)));
    for (const e of all.slice(2)) {
      expect(new Uint8Array(readFileSync(join(p.stemsDir, e.name.slice(6))))).toEqual(e.bytes);
    }
    expect(r.stdout).toContain('remix');
    expect(r.stdout).toContain(`${stems.size} stem(s) written`);
    expect(r.stdout).toContain(`spite freeze ${join(piece, 'manifest.json')}`);
  });

  it('skips stems already there', async () => {
    const p = place(entries());
    mkdirSync(p.stemsDir);
    const [missing, ...rest] = [...stems.keys()];
    for (const hash of rest) {
      const name = `${hex(hash)}.flac`;
      copyFileSync(join(root, '.stems', name), join(p.stemsDir, name));
    }
    const r = await p.run();
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toContain(`1 stem(s) written to ${p.stemsDir}, ${rest.length} already there`);
    expect(existsSync(join(p.stemsDir, `${hex(missing!)}.flac`))).toBe(true);
  });

  it('imports a piece that freezes as it is', async () => {
    const p = place(entries());
    expect((await p.run()).code).toBe(0);
    const uploaded: string[] = [];
    const store: StemStore = {
      has: async () => false,
      put: async (name) => void uploaded.push(name),
    };
    vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const code = await freezeCommand(
        [join(p.pieces, 'remix/manifest.json'), '--stems', p.stemsDir],
        { store: async () => store, env: { BLOB_READ_WRITE_TOKEN: 'test' } },
      );
      expect(code).toBe(0);
    } finally {
      vi.restoreAllMocks();
    }
    expect(uploaded).toHaveLength(stems.size + 1);
  });

  it('runs as the README shows it', async () => {
    const readme = readFileSync(join(root, 'packages/cli/README.md'), 'utf8');
    const command = /^pnpm exec spite (import \S+)$/m.exec(readme)?.[1];
    expect(command).toBe('import ~/Downloads/river-remix.zip');
    // The same command from a scratch repository, with the bundle in a scratch home directory.
    const home = tempDir();
    const repo = tempDir();
    mkdirSync(join(home, 'Downloads'));
    writeFileSync(
      join(home, 'Downloads/river-remix.zip'),
      writeZip(entries(manifestBytes((m) => void (m.id = 'river-remix')))),
    );
    execFileSync(
      'sh',
      ['-c', `"${process.execPath}" "${root}/packages/cli/bin/spite.js" ${command}`],
      {
        cwd: repo,
        env: { ...process.env, HOME: home },
      },
    );
    expect(existsSync(join(repo, 'pieces/river-remix/manifest.json'))).toBe(true);
    expect(readdirSync(join(repo, '.stems'))).toHaveLength(stems.size);
  });
});
