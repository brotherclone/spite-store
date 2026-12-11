import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalTrace, realize, type Manifest } from '../src/index.js';

const river = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../../pieces/the-river-forgets-to-answer/manifest.json'),
    'utf8',
  ),
) as Manifest;

describe("swapping a clip's stem", () => {
  it.each(['ox-bow', '0', 'spite-store'])('changes no decision (seed %s)', (seed) => {
    const before = river.clips['cello-close-1']!.hash;
    const after = `sha256:${'5'.repeat(64)}`;
    const fork = structuredClone(river);
    fork.id = 'river-remix';
    fork.clips['cello-close-1']!.hash = after;
    const parentTrace = realize(river, seed, { durationBars: 64 });
    const expected = parentTrace.map((e) =>
      e.clipHash === before ? { ...e, clipHash: after } : e,
    );
    expect(canonicalTrace(realize(fork, seed, { durationBars: 64 }))).toBe(
      canonicalTrace(expected),
    );
  });

  it('is heard: at least one of those seeds plays the clip', () => {
    const hash = river.clips['cello-close-1']!.hash;
    const seeds = ['ox-bow', '0', 'spite-store'];
    expect(
      seeds.some((s) => realize(river, s, { durationBars: 64 }).some((e) => e.clipHash === hash)),
    ).toBe(true);
  });
});
