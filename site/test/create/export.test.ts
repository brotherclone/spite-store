import { createHash } from 'node:crypto';
import { readBundle } from '@spite-store/bundle';
import { describe, expect, it } from 'vitest';
import { exportDraft, type ExportDeps } from '../../src/create/export.js';
import { webDigest } from '../../src/url.js';

const bytes = (s: string) => new TextEncoder().encode(s);
const hexOf = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const own = bytes('the swapped stem');
const inherited = Array.from({ length: 9 }, (_, i) => bytes(`inherited stem ${i}`));
const all = [own, ...inherited];
const manifest = bytes(
  JSON.stringify({
    id: 'river-remix',
    clips: Object.fromEntries(all.map((b, i) => [`clip-${i}`, { hash: `sha256:${hexOf(b)}` }])),
  }),
);
const lineage = bytes('{}');

/** The site serves the inherited stems; `site` overrides what it answers, by hex. */
function setup(site: Record<string, Uint8Array | number> = {}) {
  const fetched: string[] = [];
  const progress: [number, number][] = [];
  const served = new Map<string, Uint8Array | number>(inherited.map((b) => [hexOf(b), b]));
  for (const [hex, answer] of Object.entries(site)) served.set(hex, answer);
  const deps: ExportDeps = {
    stem: async (hex) => (hex === hexOf(own) ? own : undefined),
    fetch: async (url) => {
      fetched.push(url);
      const answer = served.get(/^\/stems\/([0-9a-f]{64})\.flac$/.exec(url)?.[1] ?? '') ?? 404;
      return typeof answer === 'number'
        ? { ok: false, status: answer, arrayBuffer: async () => new ArrayBuffer(0) }
        : { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(answer).buffer };
    },
    digest: webDigest,
    onProgress: (done, total) => void progress.push([done, total]),
  };
  return { deps, fetched, progress };
}

describe('exportDraft', () => {
  it('holds the manifest, the lineage and every stem, fetching only inherited ones', async () => {
    const { deps, fetched, progress } = setup();
    const result = await exportDraft(manifest, lineage, deps);
    if (!result.ok) throw new Error(result.problems.join('\n'));
    const read = readBundle(result.bundle);
    expect(read.problems).toEqual([]);
    expect(read.manifest).toEqual(manifest);
    expect(read.lineage).toEqual(lineage);
    expect([...read.stems.values()].map(hexOf).sort()).toEqual(all.map(hexOf).sort());
    expect(fetched.sort()).toEqual(inherited.map((b) => `/stems/${hexOf(b)}.flac`).sort());
    expect(progress[0]).toEqual([0, 10]);
    expect(progress.at(-1)).toEqual([10, 10]);
  });

  it('is the same bytes every time', async () => {
    const a = await exportDraft(manifest, lineage, setup().deps);
    const b = await exportDraft(manifest, lineage, setup().deps);
    expect(a.ok).toBe(true);
    expect(b).toEqual(a);
  });

  it('names every missing or damaged stem, and makes no bundle', async () => {
    const [missing, damaged] = [hexOf(inherited[2]!), hexOf(inherited[5]!)];
    const { deps } = setup({ [missing]: 404, [damaged]: bytes('something else') });
    const result = await exportDraft(manifest, lineage, deps);
    expect(result).toEqual({
      ok: false,
      problems: [
        `clip-3  sha256:${missing}  couldn't be fetched (HTTP 404)`,
        `clip-6  sha256:${damaged}  doesn't match its hash`,
      ].sort((a, b) => (a.slice(8) < b.slice(8) ? -1 : 1)),
    });
  });
});
