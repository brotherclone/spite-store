import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLineage } from '@spite-store/bundle';
import { ENGINE_FORMATS } from '@spite-store/engine';
import { describe, expect, it } from 'vitest';
import { forkLineage, forkManifest, forkProblems, replaceClipHash } from '../../src/create/fork.js';
import { webDigest } from '../../src/url.js';

const RIVER = 'the-river-forgets-to-answer';
const riverBytes = new Uint8Array(
  readFileSync(join(import.meta.dirname, '../../../pieces', RIVER, 'manifest.json')),
);
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
const bytesOf = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));
const names = { id: 'river-remix', title: 'River Remix' };

describe('forkProblems', () => {
  it('accepts a good id and title', () => {
    expect(forkProblems(names, RIVER)).toEqual([]);
  });

  it.each([
    ['River Remix', 'lowercase letters'],
    ['', 'lowercase letters'],
    ['a'.repeat(65), '1 to 64'],
    [RIVER, "its parent's"],
  ])('refuses the id %j', (id, message) => {
    const problems = forkProblems({ ...names, id }, RIVER);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(message);
  });

  it('refuses an empty title, along with a bad id', () => {
    expect(forkProblems({ id: 'fork', title: '  ' }, RIVER)).toEqual(['the fork needs a title']);
    expect(forkProblems({ id: 'A', title: '' }, RIVER)).toHaveLength(2);
  });
});

describe('forkManifest', () => {
  it('drops the fallback, sets the pin and keeps everything else of the River', () => {
    const parent = json(riverBytes);
    parent.fallback ??= {
      hash: `sha256:${'0'.repeat(64)}`,
      type: 'audio/mpeg',
      seed: '0',
      bars: 1,
    };
    parent.engine = { trace: 98, render: 99 };
    const fork = json(forkManifest(bytesOf(parent), names, ENGINE_FORMATS));
    const kept = { ...parent };
    delete kept.fallback;
    expect(fork).toEqual({ ...kept, ...names, engine: { ...ENGINE_FORMATS } });
    expect(Object.keys(fork)).toEqual(Object.keys(kept));
  });

  it('inserts a missing pin after specVersion, and writes exactly this', () => {
    const parent = {
      specVersion: '0.1',
      id: 'p',
      title: 'P',
      fallback: {},
      tempo: [{ bar: 0, bpm: 63, meter: [7, 8] }],
    };
    expect(new TextDecoder().decode(forkManifest(bytesOf(parent), names, { trace: 1, render: 2 })))
      .toBe(`{
  "specVersion": "0.1",
  "engine": {
    "trace": 1,
    "render": 2
  },
  "id": "river-remix",
  "title": "River Remix",
  "tempo": [
    {
      "bar": 0,
      "bpm": 63,
      "meter": [
        7,
        8
      ]
    }
  ]
}
`);
  });
});

describe('replaceClipHash', () => {
  it('changes one clip, even when another has the same hash', () => {
    const before = bytesOf({
      clips: { a: { hash: 'x', lengthBars: 4, gain: 0.5 }, b: { hash: 'x' } },
    });
    expect(json(replaceClipHash(before, 'a', 'y'))).toEqual({
      clips: { a: { hash: 'y', lengthBars: 4, gain: 0.5 }, b: { hash: 'x' } },
    });
  });
});

describe('forkLineage', () => {
  const version = `sha256:${createHash('sha256').update(riverBytes).digest('hex')}`;
  it.each([
    ['a labelled version', 'v1', { piece: RIVER, version, label: 'v1' }],
    ['a working manifest', null, { piece: RIVER, version }],
  ])('records %s', async (_, label, forkedFrom) => {
    const bytes = await forkLineage({ piece: RIVER, bytes: riverBytes, label }, webDigest);
    expect(json(bytes)).toEqual({ forkedFrom });
    expect(parseLineage(new TextDecoder().decode(bytes))).toEqual({ lineage: { forkedFrom } });
  });
});
